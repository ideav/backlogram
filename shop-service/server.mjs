import { transfer } from './transfer.mjs'
import { initTheme } from './theme.mjs'
import { initHistory } from './history.mjs'
import { migrate } from './migration.mjs'
import { extensions } from './extensions.mjs'
import { createCurrency } from './currency.mjs'
import { createSocial } from './social.mjs'
import { setup } from './setup.mjs'
import { createMetrics } from './metrics.mjs'
import { clients } from './clients.mjs'
import { createCommerce } from './commerce.mjs'
import { operations } from './operations.mjs'
import { createExchange } from './exchange.mjs'
import { initCms, publicLists, sitemapPaths, publicSites, cmsApi, publicPages, editPage, cmsPath } from './cms.mjs'
import { composite } from './composite.mjs'
import { storefront } from './storefront.mjs'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createHash, timingSafeEqual } from 'node:crypto'

const assets = new Map([
  ...['history.js','theme.js','transfer.js','migration.js','social.js','extensions.js','extensions.css','currency.js','setup.js','metrics.js','clients.js','ops.js','exchange.js','cms.js','commerce.js','commerce.css','cms.css'].map(file =>
    ['/' + file, [file, file.endsWith('.js') ? 'text/javascript' : 'text/css']]),
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
])

// Public shell and immutable process assets only. API responses are always private.
const files = new Map()
for (const [file] of assets.values()) {
  if (!files.has(file)) files.set(file,readFileSync(join(import.meta.dirname,'public',file)))
}
function publicResponse(req,res,content) {
  const tag = '"' + createHash('sha256').update(content).digest('base64url') + '"'
  res.setHeader('ETag',tag)
  res.setHeader('Cache-Control','public, no-cache')
  if (req.headers['if-none-match'] === tag) {
    res.writeHead(304)
    return res.end()
  }
  return res.end(content)
}

export function serveAsset(req,res){
  if(req.method!=='GET')return false
  const asset=assets.get(req.url.split('?',1)[0])
  if(!asset||asset[1]==='text/html')return false
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('Content-Type',asset[1]+'; charset=utf-8')
  publicResponse(req,res,files.get(asset[0]))
  return true
}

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

function checkout(db, data, buyer, ops, commerce, contacts, metrics) {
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
    ops.verify(prior.id, buyer)
    commerce.retry(prior, data)
    const lines = JSON.parse(prior.items).filter(item => !item.gift)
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
  const quote = commerce.quote(data, lines)
  commerce.reserveGift(quote, lines)
  total = quote.total
  const result = db.prepare(`INSERT INTO orders (requestId, name, phone, method, address, items, total, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(requestId, name, phone, method, address, JSON.stringify(lines), total, new Date().toISOString())
  commerce.record(result.lastInsertRowid, quote)
  ops.link(result.lastInsertRowid, buyer, lines)
  contacts.notify(result.lastInsertRowid, data.email)
  metrics.convert(data.exposure)
  return { id: result.lastInsertRowid, total }
}

function updateOrder(db, id, data, ops, commerce, contacts) {
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(id)
  check(order, 'Заказ не найден.', 404)
  const { status = order.status, paid = Boolean(order.paid) } = data
  check(['new', 'processing', 'completed', 'cancelled'].includes(status) && typeof paid === 'boolean',
    'Проверьте статус и оплату.')
  ops.guard(order, status)
  commerce.guard(order, status, paid)
  if (status !== order.status) {
    check(!['completed', 'cancelled'].includes(order.status), 'Заказ уже закрыт.', 409)
    if (status === 'cancelled') {
      const restore = db.prepare('UPDATE products SET stock=stock+?, version=version+1 WHERE id=?')
      for (const item of JSON.parse(order.items)) {
        restore.run(item.quantity, item.id)
        ops.mark(item.id, 'Отмена', String(id))
      }
    }
  }
  const finalPaid = contacts.guard(order, status, paid)
  db.prepare('UPDATE orders SET status=?, paid=? WHERE id=?').run(status, Number(finalPaid), id)
  if (order.status !== status || Boolean(order.paid) !== finalPaid) contacts.notify(id)
}

function editCatalog(db, type, id, data) {
  if (type === 'pages') return editPage(db, id, data, check)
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

export function createShop({ requestScoped=false, env=process.env, demoLimit=false, cacheEnabled = env.SHOP_COMPOSITE !== '0', token, staff = {}, name = 'Магазин', database = ':memory:' }) {
  if (!/^[!-~]{24,256}$/.test(token ?? '')) throw new Error('Задайте SHOP_TOKEN (24–256 печатных ASCII-символов без пробелов).')
  const rates = JSON.parse(env.SHOP_RATES || '{}')
  if (!rates || Array.isArray(rates) || typeof rates !== 'object' ||
      Object.entries(rates).some(([code,value]) => !/^[A-Z]{3}$/.test(code) || code === 'RUB' ||
        !Number.isFinite(value) || value <= 0 || value > 1000000)) throw new Error('Проверьте курсы SHOP_RATES.')
  const roles = { owner: token, ...Object.fromEntries(['manager','editor','warehouse'].map(role => [role,staff[role]]).filter(([,key]) => key)) }
  if (new Set(Object.values(roles)).size !== Object.keys(roles).length ||
      Object.values(roles).some(k => !/^[!-~]{24,256}$/.test(k))) throw new Error('Нужны разные ключи сотрудников длиной 24–256 символов.')
  for (const key of [env.SHOP_1C_TOKEN, env.SHOP_CRM_TOKEN]) {
    if (key && Object.values(roles).includes(key)) throw new Error('Ключи интеграций и сотрудников должны различаться.')
  }
  if (database !== ':memory:') mkdirSync(dirname(database), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(database)
  try {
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

  if (demoLimit) db.exec('PRAGMA max_page_count=1024')
  const settings = setup(db,{body,check,requestScoped})
  const metrics = createMetrics(db,{check,body,transaction,requestScoped})
  initCms(db, name)
  const commerce = createCommerce(db, { check, body, transaction, env })
  const changeOrder = (conn, id, data) => updateOrder(conn, id, data, ops, commerce, contacts)
  const ops = operations(db, { check, body, transaction, requestScoped, updateOrder: changeOrder })
  const social = createSocial({ db, transaction, env, requestScoped })
  const contacts = clients(db, { check, body, commerce, transaction, env, session: ops.session })
  const exchange = createExchange({ db, name, env, requestScoped, cwd:requestScoped ? dirname(database) : process.cwd(), token, transaction, updateOrder: changeOrder, commerce,
    exchangeToken: env.SHOP_1C_TOKEN, baseUrl: env.SHOP_URL })

  const currency = createCurrency(db,{rates,check,transaction})
  const theme = initTheme(db, { check, transaction, body })
  const history = initHistory(db, { check, transaction, body, requestScoped })
  const modules = extensions(db,{body,check,transaction,env})
  const cache = composite(db,{enabled:cacheEnabled})

  async function api(req, { pathname, searchParams }) {
    const method = req.method
    if (pathname === '/api/exposure') return metrics.exposure(req)
    if (pathname.startsWith('/api/client/')) return contacts.api(req, pathname.slice(12))
    if (pathname.startsWith('/api/account/')) {
      const result = await ops.account(req, pathname.slice(13))
      if (Array.isArray(result)) for (const row of result) {
        const sale = commerce.detail(row.id)
        row.payable = ['cash','card'].includes(sale?.payment)
        row.tracking = sale?.tracking
      }
      return result
    }
    if (pathname.startsWith('/api/commerce/')) return commerce.api(req, pathname, false)
    if ((method === 'GET' && pathname === '/api/content') || (method === 'POST' && ['/api/comments','/api/votes','/api/submissions'].includes(pathname)))
      return cmsApi(db, req, { pathname, searchParams }, { body, check, transaction })
    if (method === 'GET' && pathname === '/api/shop') {
      const query = string(searchParams.get('q') ?? '', 200, false).toLowerCase()
      const pages = publicPages(db)
      const products = db.prepare('SELECT id, name, description, price, stock, version, category, photo IS NOT NULL AS hasPhoto FROM products WHERE active=1 ORDER BY id').all()
        .filter(p => (p.name + ' ' + p.description).toLowerCase().includes(query))
      const config = settings.config()
      return { name: config.heading || name, config, theme: theme.current(), rates, pages, sites: publicSites(db),
        lists: publicLists(db), extensions: modules.active(), widgets: modules.widgets(),
        products: currency.catalog(commerce.catalog(ops.enrich(products))), mail: contacts.mail, commerce: commerce.options() }
    }
    if (method === 'POST' && pathname === '/api/receipt') {
      const { requestId } = await body(req)
      const id = string(requestId, 36)
      return db.prepare('SELECT id, total FROM orders WHERE requestId=?').get(id) ?? null
    }
    if (method === 'POST' && pathname === '/api/orders') {
      const data = await body(req)
      return transaction(db, () => checkout(db, data, ops.session(req), ops, commerce, contacts, metrics))
    }
    const provided = Buffer.from(req.headers.authorization ?? '')
    const role = Object.keys(roles).find(r => {
      const auth = Buffer.from('Bearer ' + roles[r])
      return auth.length === provided.length && timingSafeEqual(auth, provided)
    })
    check(role, 'Нужен ключ сотрудника.', 401)
    if (method === 'GET' && pathname === '/api/role') return { role }
    const allowed = {
      manager: /^\/api\/(orders(?:\/[0-9]+)?|warehouse|changes|manage-commerce\/(check|settle|shipment))$/,
      editor: /^\/api\/(cms(?:\/.*)?|pages(?:\/[0-9]+)?)$/,
      warehouse: /^\/api\/(products(?:\/[0-9]+)?|warehouse)$/,
    }
    check(role === 'owner' || allowed[role].test(pathname), 'Доступ ограничен ролью.', 403)
    if (pathname === '/api/theme') return theme.api(req, pathname)
    if (pathname.startsWith('/api/history/')) return history.api(req, pathname)
    if (method === 'POST' && pathname === '/api/transfer') {
      const data = await body(req, 20_000_000)
      return transfer(db, data, { check, transaction, editCatalog, ops, history, theme })
    }
    if (method === 'POST' && pathname === '/api/migration') {
      const data = await body(req, 5_000_000)
      return migrate(db, data, { check, transaction, editCatalog })
    }
    if (pathname === '/api/cache') {
      check(['GET','POST'].includes(method),'Метод недоступен.',405)
      if (method === 'POST') cache.clear()
      return cache.stats()
    }
    if (pathname === '/api/extensions/catalog' && method === 'GET') return {managed:modules.managed}
    if (pathname === '/api/extensions') return modules.api(req)
    if (pathname === '/api/setup') return settings.save(req)
    if (pathname === '/api/metrics') return metrics.admin(req)
    if (pathname === '/api/changes') return settings.poll(req,searchParams.get('since'))
    if (pathname.startsWith('/api/clients/')) return contacts.api(req, pathname.slice(13), true)
    if (pathname === '/api/warehouse') return ops.warehouse(req)
    if (pathname.startsWith('/api/manage-commerce/')) return commerce.api(req, pathname, true)
    if (pathname === '/api/cms' || pathname.startsWith('/api/cms/'))
      return cmsApi(db, req, { pathname, searchParams }, { body, check, transaction, role })
    if (method === 'GET' && pathname === '/api/orders') {
      return db.prepare('SELECT * FROM orders ORDER BY id DESC').all()
        .map(({ requestId, ...row }) => ({ ...row, internal: Boolean(contacts.internal(row.id)), shipments: ops.shipments(row.id), commerce: commerce.detail(row.id), paid: Boolean(row.paid), items: JSON.parse(row.items) }))
    }
    const route = /^\/api\/(orders|products|pages)(?:\/([1-9]\d*))?$/.exec(pathname)
    check(route, 'Не найдено.', 404)
    const type = route[1]
    const id = route[2] ? integer(Number(route[2]), 1) : 0
    if (type === 'orders') {
      check(id && method === 'PATCH', 'Метод недоступен.', 405)
      const data = await body(req)
      transaction(db, () => changeOrder(db, id, data))
    } else {
      check(id ? ['PUT', 'DELETE'].includes(method) : method === 'POST', 'Метод недоступен.', 405)
      const data = method === 'DELETE' ? null : await body(req, type === 'products' ? 8500000 : 128 * 1024)
      transaction(db, () => {
        const source = type === 'products' && data ? currency.prepare(data) : null
        const change = editCatalog(db, type, id, data)
        if (type === 'products' && data) {
          const product = id || change.lastInsertRowid
          ops.details(product,data)
          currency.save(product,source)
        }
      })
    }
    return { ok: true }
  }

  const origin = env.SHOP_URL && new URL(env.SHOP_URL).origin
  const handle = async (req, res) => {
    metrics.observe(req,res)
    settings.observe(res)
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    try {
      const url = URL.parse(req.url, 'http://localhost')
      check(url, 'Некорректный адрес.')
      if (await social(req,res,url)) return
      if (url.pathname === '/sitemap.xml' && req.method === 'GET' && origin) {
        return cache.visit(req,url,res,() => {
          const items = sitemapPaths(db).map(path => '<url><loc>' + origin + path + '</loc></url>')
          return '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + items.join('') + '</urlset>'
        },'application/xml')
      }
      if (await exchange(req, res, url)) return
      if (theme.asset(req, res, url)) return
      const gallery = /^\/gallery\/([1-9]\d{0,15})\.jpg$/.exec(url.pathname)
      if (gallery && req.method === 'GET') {
        const row = db.prepare('SELECT jpeg FROM photos JOIN products p ON product=p.id WHERE photos.id=? AND active=1').get(gallery[1])
        check(row, 'Фото не найдено.', 404)
        res.setHeader('Content-Type','image/jpeg')
        return res.end(row.jpeg)
      }
      const image = /^\/photo\/([1-9]\d{0,15})\.jpg$/.exec(url.pathname)
      if (image && req.method === 'GET') {
        const row = db.prepare('SELECT photo FROM products WHERE id=? AND active=1').get(image[1])
        check(row?.photo, 'Фото не найдено.', 404)
        res.setHeader('Content-Type', 'image/jpeg')
        return res.end(row.photo)
      }
      const detail = /^\/(?:page\/[a-z0-9-]{1,80}|product\/[1-9]\d{0,15})$/.test(url.pathname)
      const asset = assets.get(detail || cmsPath(url.pathname) ? '/' : url.pathname)
      if (asset && req.method === 'GET') {
        const file = files.get(asset[0])
        if (asset[1] === 'text/html') {
          return cache.visit(req,url,res,() => {
            const html = storefront(db, settings.config().heading || name, url.pathname, file.toString(), url.searchParams)
            check(html, 'Страница не найдена.', 404)
            return html
          })
        }
        res.setHeader('Content-Type', asset[1] + '; charset=utf-8')
        return publicResponse(req,res,file)
      }
      check(url.pathname.startsWith('/api/'), 'Не найдено.', 404)
      res.end(JSON.stringify(await api(req, url)))
    } catch (error) {
      const known = error instanceof RequestError
      res.statusCode = known ? error.status : 500
      if (!known) console.error('Shop request failed', error.code ?? error.name)
      res.end(JSON.stringify({ error: known ? error.message : 'Ошибка сервера.' }))
    }
  }
  const dispose = () => { settings.close(); db.close() }
  if(requestScoped) return {handle,dispose}
  const server=createServer(handle)
  server.once('close',dispose)
  return server
  } catch(error) {
    db.close()
    throw error
  }
}

if (import.meta.main) {
  const { SHOP_TOKEN: token, SHOP_NAME: name, SHOP_DB: database = join(import.meta.dirname, 'data', 'shop.sqlite'),
    PORT = '3000', HOST = '127.0.0.1' } = process.env
  const staff = { manager: process.env.SHOP_MANAGER_TOKEN, editor: process.env.SHOP_EDITOR_TOKEN, warehouse: process.env.SHOP_WAREHOUSE_TOKEN }
  createShop({ token, name, database, staff }).listen(Number(PORT), HOST)
}
