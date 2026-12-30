import { storefront } from './storefront.mjs'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { timingSafeEqual } from 'node:crypto'

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
])

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function check(valid, message, status = 400) {
  if (!valid) throw new RequestError(status, message)
}

function string(value, limit, required = true) {
  check(typeof value === 'string' && value.length <= limit && (!required || value.trim()),
    'Проверьте заполнение и длину полей.')
  return value.trim()
}

function integer(value, min, max = Number.MAX_SAFE_INTEGER) {
  check(Number.isSafeInteger(value) && value >= min && value <= max, 'Недопустимое число.')
  return value
}

async function body(req, limit = 128 * 1024) {
  check(/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? ''), 'Ожидается JSON.', 415)
  let size = 0
  const chunks = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    check(size <= limit, 'Слишком большой запрос.', 413)
    chunks.push(chunk)
  }
  let data
  try {
    data = JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    throw new RequestError(400, 'Ошибка формата JSON.')
  }
  check(data && typeof data === 'object' && !Array.isArray(data), 'Ожидается объект.')
  return data
}

function transaction(db, write) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = write()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function checkout(db, data) {
  const requestId = string(data.requestId, 36).toLowerCase()
  check(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId),
    'Некорректный идентификатор заказа.')
  const name = string(data.name, 120)
  const phone = string(data.phone, 40)
  check(/^[+() 0-9-]+$/.test(phone) && /^\d{7,15}$/.test(phone.replace(/\D/g, '')), 'Проверьте телефон.')
  const { method, items } = data
  check(['pickup', 'delivery'].includes(method), 'Выберите способ получения.')
  const address = method === 'delivery' ? string(data.address, 500) : ''
  check(Array.isArray(items) && items.length > 0 && items.length <= 100, 'Проверьте корзину.')
  // Match the original receipt before looking at stock or prices, which may have changed.
  const prior = db.prepare('SELECT * FROM orders WHERE requestId=?').get(requestId)
  if (prior) {
    const lines = JSON.parse(prior.items)
    check(prior.name === name && prior.phone === phone && prior.method === method && prior.address === address &&
      items.length === lines.length && lines.every((line, i) => line.id === items[i]?.id &&
        line.quantity === items[i].quantity && line.price === items[i].price),
    'С этим идентификатором уже оформлен другой заказ.', 409)
    return { id: prior.id, total: prior.total }
  }
  const seen = new Set()
  let total = 0
  const lookup = db.prepare('SELECT id, name, price, stock FROM products WHERE id=? AND active=1')
  const reserve = db.prepare('UPDATE products SET stock=stock-?, version=version+1 WHERE id=?')
  const lines = items.map(item => {
    const id = integer(item?.id, 1)
    const quantity = integer(item.quantity, 1, 1000)
    check(!seen.has(id), 'Товар повторяется.')
    seen.add(id)
    const product = lookup.get(id)
    check(product && product.stock >= quantity, 'Товара недостаточно. Обновите корзину.', 409)
    check(product.price === item.price, 'Цена изменилась. Обновите корзину.', 409)
    reserve.run(quantity, id)
    total += product.price * quantity
    return { id, quantity, name: product.name, price: product.price }
  })
  const result = db.prepare(`INSERT INTO orders (requestId, name, phone, method, address, items, total, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(requestId, name, phone, method, address, JSON.stringify(lines), total, new Date().toISOString())
  return { id: result.lastInsertRowid, total }
}

function updateOrder(db, id, data) {
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(id)
  check(order, 'Заказ не найден.', 404)
  const { status = order.status, paid = Boolean(order.paid) } = data
  check(['new', 'processing', 'completed', 'cancelled'].includes(status) && typeof paid === 'boolean',
    'Проверьте статус и оплату.')
  if (status !== order.status) {
    check(!['completed', 'cancelled'].includes(order.status), 'Заказ уже закрыт.', 409)
    if (status === 'cancelled') {
      const restore = db.prepare('UPDATE products SET stock=stock+?, version=version+1 WHERE id=?')
      for (const item of JSON.parse(order.items)) restore.run(item.quantity, item.id)
    }
  }
  db.prepare('UPDATE orders SET status=?, paid=? WHERE id=?').run(status, Number(paid), id)
}

function editCatalog(db, type, id, data) {
  if (type === 'pages') {
    if (id) check(db.prepare('SELECT id FROM pages WHERE id=?').get(id), 'Страница не найдена.', 404)
    if (!data) return db.prepare('DELETE FROM pages WHERE id=?').run(id)
    const title = string(data.title, 120)
    const text = string(data.text, 20000)
    const slug = string(data.slug, 80)
    check(/^[a-z0-9-]+$/.test(slug), 'Для адреса используйте латинские строчные буквы, цифры и дефис.')
    check(!db.prepare('SELECT id FROM pages WHERE slug=? AND id<>?').get(slug, id), 'Адрес уже занят.', 409)
    if (id) return db.prepare('UPDATE pages SET title=?, slug=?, text=? WHERE id=?').run(title, slug, text, id)
    return db.prepare('INSERT INTO pages (title, slug, text) VALUES (?, ?, ?)').run(title, slug, text)
  }
  const current = db.prepare('SELECT stock, version FROM products WHERE id=? AND active=1').get(id)
  if (id) check(current, 'Товар не найден.', 404)
  // Keep the original row so outstanding orders can still be cancelled.
  if (!data) return db.prepare('UPDATE products SET active=0 WHERE id=?').run(id)
  const name = string(data.name, 120)
  const category = string(data.category ?? '', 80, false)
  let photo
  if (data.photo) {
    const encoded = string(data.photo, 1_400_000)
    photo = Buffer.from(encoded, 'base64')
    check(photo.length <= 1_048_576 && photo.toString('base64') === encoded &&
      photo.subarray(0, 3).toString('hex') === 'ffd8ff' && photo.subarray(-2).toString('hex') === 'ffd9',
      'Нужна фотография JPEG до 1 МБ.')
  }
  const description = string(data.description ?? '', 4000, false)
  const price = integer(data.price, 1, 1_000_000_000)
  const stock = integer(data.stock, 0, Math.max(1_000_000, current?.stock ?? 0))
  if (id) {
    check(current.version === data.expectedVersion, 'Товар изменился. Обновите каталог.', 409)
    return db.prepare('UPDATE products SET name=?, description=?, price=?, stock=?, category=?, photo=CASE WHEN ? THEN ? ELSE photo END, version=version+1 WHERE id=?')
      .run(name, description, price, stock, category, Number(Object.hasOwn(data, "photo")), photo ?? null, id)
  }
  return db.prepare('INSERT INTO products (name, description, price, stock, category, photo) VALUES (?, ?, ?, ?, ?, ?)')
    .run(name, description, price, stock, category, photo ?? null)
}

export function createShop({ token, name = 'Магазин', database = ':memory:' }) {
  if (!/^[!-~]{24,256}$/.test(token ?? '')) throw new Error('Задайте SHOP_TOKEN (24–256 печатных ASCII-символов без пробелов).')
  const auth = Buffer.from('Bearer ' + token)
  if (database !== ':memory:') mkdirSync(dirname(database), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(database)
  db.exec(`
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, text TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL,
      price INTEGER NOT NULL CHECK(price>0), stock INTEGER NOT NULL CHECK(stock>=0),
      category TEXT NOT NULL, photo BLOB, active INTEGER NOT NULL DEFAULT 1, version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, method TEXT NOT NULL,
      address TEXT NOT NULL, items TEXT NOT NULL, total INTEGER NOT NULL, createdAt TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new', paid INTEGER NOT NULL DEFAULT 0, requestId TEXT NOT NULL UNIQUE
    ) STRICT;
  `)

  async function api(req, { pathname, searchParams }) {
    const method = req.method
    if (method === 'GET' && pathname === '/api/shop') {
      const query = string(searchParams.get('q') ?? '', 200, false).toLowerCase()
      const pages = db.prepare('SELECT * FROM pages ORDER BY id').all()
      const products = db.prepare('SELECT id, name, description, price, stock, version, category, photo IS NOT NULL AS hasPhoto FROM products WHERE active=1 ORDER BY id').all()
        .filter(p => (p.name + ' ' + p.description).toLowerCase().includes(query))
      return { name, pages, products }
    }
    if (method === 'POST' && pathname === '/api/receipt') {
      const { requestId } = await body(req)
      const id = string(requestId, 36)
      return db.prepare('SELECT id, total FROM orders WHERE requestId=?').get(id) ?? null
    }
    if (method === 'POST' && pathname === '/api/orders') {
      const data = await body(req)
      return transaction(db, () => checkout(db, data))
    }
    const provided = Buffer.from(req.headers.authorization ?? '')
    check(auth.length === provided.length && timingSafeEqual(auth, provided), 'Нужен ключ владельца.', 401)
    if (method === 'GET' && pathname === '/api/orders') {
      return db.prepare('SELECT * FROM orders ORDER BY id DESC').all()
        .map(row => ({ ...row, paid: Boolean(row.paid), items: JSON.parse(row.items) }))
    }
    const route = /^\/api\/(orders|products|pages)(?:\/([1-9]\d*))?$/.exec(pathname)
    check(route, 'Не найдено.', 404)
    const type = route[1]
    const id = route[2] ? integer(Number(route[2]), 1) : 0
    if (type === 'orders') {
      check(id && method === 'PATCH', 'Метод недоступен.', 405)
      const data = await body(req)
      transaction(db, () => updateOrder(db, id, data))
    } else {
      check(id ? ['PUT', 'DELETE'].includes(method) : method === 'POST', 'Метод недоступен.', 405)
      const data = method === 'DELETE' ? null : await body(req, type === 'products' ? 1500000 : 128 * 1024)
      transaction(db, () => editCatalog(db, type, id, data))
    }
    return { ok: true }
  }

  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    try {
      const url = URL.parse(req.url, 'http://localhost')
      check(url, 'Некорректный адрес.')
      const image = /^\/photo\/([1-9]\d{0,15})\.jpg$/.exec(url.pathname)
      if (image && req.method === 'GET') {
        const row = db.prepare('SELECT photo FROM products WHERE id=? AND active=1').get(image[1])
        check(row?.photo, 'Фото не найдено.', 404)
        res.setHeader('Content-Type', 'image/jpeg')
        return res.end(row.photo)
      }
      const detail = /^\/(?:page\/[a-z0-9-]{1,80}|product\/[1-9]\d{0,15})$/.test(url.pathname)
      const asset = assets.get(detail ? '/' : url.pathname)
      if (asset && req.method === 'GET') {
        const file = readFileSync(join(import.meta.dirname, 'public', asset[0]))
        if (asset[1] === 'text/html') {
          const html = storefront(db, name, url.pathname, file.toString())
          check(html, 'Страница не найдена.', 404)
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          return res.end(html)
        }
        res.setHeader('Content-Type', asset[1] + '; charset=utf-8')
        return res.end(file)
      }
      check(url.pathname.startsWith('/api/'), 'Не найдено.', 404)
      res.end(JSON.stringify(await api(req, url)))
    } catch (error) {
      const known = error instanceof RequestError
      res.statusCode = known ? error.status : 500
      if (!known) console.error('Shop request failed', error.code ?? error.name)
      res.end(JSON.stringify({ error: known ? error.message : 'Ошибка сервера.' }))
    }
  })
  server.once('close', () => db.close())
  return server
}

if (import.meta.main) {
  const { SHOP_TOKEN: token, SHOP_NAME: name, SHOP_DB: database = join(import.meta.dirname, 'data', 'shop.sqlite'),
    PORT = '3000', HOST = '127.0.0.1' } = process.env
  createShop({ token, name, database }).listen(Number(PORT), HOST)
}
