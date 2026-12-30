import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
const digest = value => createHash('sha256').update(value).digest('hex')
const stamp = () => new Date().toISOString()

export function operations(db, { check, body, transaction, updateOrder, requestScoped = false }) {
  const backfill = !requestScoped || !db.prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name='stock_added'").get()
  const storage = requestScoped ? 'main' : 'temp'
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${storage}.login_attempts(
      source TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS ${storage}.login_expiry ON login_attempts(expires);
    CREATE TABLE IF NOT EXISTS ${storage}.login_slots(
      token TEXT PRIMARY KEY, expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS buyers(
      id INTEGER PRIMARY KEY, login TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, verifier BLOB NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions(
      digest TEXT PRIMARY KEY, buyer INTEGER NOT NULL REFERENCES buyers(id), expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS purchases(
      sale INTEGER PRIMARY KEY REFERENCES orders(id), buyer INTEGER NOT NULL REFERENCES buyers(id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS shipments(
      id INTEGER PRIMARY KEY, sale INTEGER NOT NULL REFERENCES orders(id), product INTEGER NOT NULL,
      qty INTEGER NOT NULL, tracking TEXT NOT NULL, created TEXT NOT NULL, ref TEXT UNIQUE NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS movements(
      id INTEGER PRIMARY KEY, product INTEGER NOT NULL, delta INTEGER NOT NULL, balance INTEGER NOT NULL,
      created TEXT NOT NULL, kind TEXT NOT NULL, partner TEXT, note TEXT, ref TEXT UNIQUE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS attributes(
      product INTEGER PRIMARY KEY REFERENCES products(id), model TEXT NOT NULL, specs TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS photos(
      id INTEGER PRIMARY KEY AUTOINCREMENT, product INTEGER NOT NULL REFERENCES products(id), jpeg BLOB NOT NULL
    ) STRICT;
    ${backfill ? `INSERT INTO movements(product,delta,balance,created,kind)
      SELECT id,stock,stock,datetime('now'),'Начальный остаток' FROM products p
      WHERE NOT EXISTS (SELECT 1 FROM movements WHERE product=p.id);` : ""}
    CREATE TRIGGER IF NOT EXISTS stock_added AFTER INSERT ON products BEGIN
      INSERT INTO movements(product,delta,balance,created,kind)
      VALUES (new.id,new.stock,new.stock,datetime('now'),'Начальный остаток');
    END;
    CREATE TRIGGER IF NOT EXISTS stock_changed AFTER UPDATE OF stock ON products WHEN old.stock<>new.stock BEGIN
      INSERT INTO movements(product,delta,balance,created,kind)
      VALUES (new.id,new.stock-old.stock,new.stock,datetime('now'),'Изменение остатка');
    END;
    CREATE INDEX IF NOT EXISTS moves_product ON movements(product,id);
    CREATE INDEX IF NOT EXISTS shipment_sale ON shipments(sale);
    CREATE INDEX IF NOT EXISTS purchase_buyer ON purchases(buyer);
  `)
  const owner = sale => db.prepare('SELECT buyer FROM purchases WHERE sale=?').get(sale)?.buyer
  const shipments = id => db.prepare('SELECT id,product,qty,tracking,created FROM shipments WHERE sale=? ORDER BY id').all(id)
  const session = req => {
    const key = req.headers['x-buyer']
    if (!key) return
    const user = db.prepare('SELECT buyer FROM sessions WHERE digest=? AND expires>?').get(digest(key), Date.now())
    check(user, 'Войдите в кабинет покупателя заново.', 403)
    return user.buyer
  }
  const text = (v, limit = 160) => {
    check(typeof v === 'string' && v.length <= limit, 'Проверьте текстовые поля.')
    return v.trim()
  }
  const positive = n => {
    check(Number.isSafeInteger(n) && n > 0, 'Укажите целое положительное число.')
    return n
  }
  function mark(product, kind, note, partner = '', ref = null) {
    db.prepare('UPDATE movements SET kind=?,note=?,partner=?,ref=? WHERE id=(SELECT max(id) FROM movements WHERE product=?)')
      .run(kind, note, partner, ref, product)
  }
  function link(sale, buyer, items) {
    if (buyer) db.prepare('INSERT INTO purchases VALUES(?,?)').run(sale, buyer)
    for (const item of items) mark(item.id, 'Заказ', String(sale))
  }
  function verify(sale, buyer) {
    check(owner(sale) === buyer, 'Заказ оформлен в другом сеансе.', 409)
  }
  function guard(order, status) {
    if (order.status === status) return
    const sent = shipments(order.id)
    if (sent.length && status === 'cancelled') {
      check(JSON.parse(order.items).every(line => sent.filter(s => s.product === line.id).reduce((a,s) => a+s.qty,0) === 0),
        'Сначала оформите возврат отгруженных товаров.', 409)
    }
    if (sent.length && status === 'completed') {
      check(JSON.parse(order.items).every(line => sent.filter(s => s.product === line.id).reduce((a,s) => a+s.qty,0) === line.quantity),
        'Отгрузите оставшиеся позиции.', 409)
    }
  }

  // Reserve before awaiting scrypt. Expiry frees slots left by interrupted workers.
  function reserveLogin(source, now) {
    const message = 'Попробуйте войти через минуту.'
    const token = randomBytes(16).toString('hex')
    transaction(db, () => {
      db.prepare('DELETE FROM login_slots WHERE expires<=?').run(now)
      db.prepare('DELETE FROM login_attempts WHERE expires<=?').run(now)
      check(db.prepare('SELECT count(*) n FROM login_slots').get().n < 4, message, 429)
      const entry = db.prepare('SELECT attempts FROM login_attempts WHERE source=?').get(source)
      if (entry) {
        check(entry.attempts < 30, message, 429)
        db.prepare('UPDATE login_attempts SET attempts=attempts+1 WHERE source=?').run(source)
      } else {
        check(db.prepare('SELECT count(*) n FROM login_attempts').get().n < 20000, message, 429)
        db.prepare('INSERT INTO login_attempts VALUES (?,1,?)').run(source, now + 60000)
      }
      db.prepare('INSERT INTO login_slots VALUES (?,?)').run(token, now + 60000)
    })
    return token
  }
  async function authenticate(req, data, register) {
    const login = text(data.login, 64).toLowerCase()
    check(/^[a-zа-яё0-9._-]{3,64}$/u.test(login) && typeof data.password === 'string' &&
      data.password.length >= 12 && data.password.length <= 128, 'Логин от 3 букв или цифр, пароль от 12 символов.')
    const now = Date.now()
    const row = db.prepare('SELECT * FROM buyers WHERE login=?').get(login)
    const salt = row?.salt ?? randomBytes(16).toString('hex')
    const slot = reserveLogin(digest(req.socket.remoteAddress ?? ''), now)
    let key
    try {
      key = await derive(data.password, salt, 64)
    } finally {
      db.prepare('DELETE FROM login_slots WHERE token=?').run(slot)
    }
    return transaction(db, () => {
      let buyer = row?.id
      if (register) {
        check(!db.prepare('SELECT id FROM buyers WHERE login=?').get(login), 'Логин занят.', 409)
        if (data.activation) {
          const invite = db.prepare('SELECT buyer FROM buyer_invites WHERE hash=? AND expires>?')
            .get(digest(text(data.activation, 48)), Date.now())
          check(invite && db.prepare('UPDATE migrated_buyers SET activated=1 WHERE buyer=? AND activated=0')
            .run(invite.buyer).changes, 'Код переноса недействителен или истёк.', 403)
          buyer = invite.buyer
          db.prepare('DELETE FROM buyer_invites WHERE buyer=?').run(buyer)
          db.prepare('UPDATE buyers SET login=?,salt=?,verifier=? WHERE id=?').run(login, salt, key, buyer)
        } else buyer = db.prepare('INSERT INTO buyers(login,salt,verifier) VALUES(?,?,?)').run(login, salt, key).lastInsertRowid
      } else check(row && timingSafeEqual(key, row.verifier), 'Проверьте логин и пароль.', 403)
      const token = randomBytes(32).toString('hex')
      db.prepare('DELETE FROM sessions WHERE expires<=?').run(now)
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), buyer, now + 86400000)
      return { token }
    })
  }

  async function account(req, path) {
    const data = req.method === 'POST' ? await body(req) : null
    if (data && ['register','login'].includes(path)) return authenticate(req, data, path === 'register')
    const buyer = session(req)
    check(buyer, 'Требуется вход.', 403)
    if (path === 'orders' && req.method === 'GET') {
      return db.prepare(`SELECT id,createdAt,items,total,status,paid,method,address,name,phone
        FROM orders JOIN purchases ON id=sale WHERE buyer=? ORDER BY id DESC`).all(buyer)
        .map(row => ({ ...row, items: JSON.parse(row.items), shipments: shipments(row.id) }))
    }
    if (data && path === 'logout') {
      db.prepare('DELETE FROM sessions WHERE digest=?').run(digest(req.headers['x-buyer']))
      return { ok: true }
    }
    check(data && ['cancel','address'].includes(path), 'Не найдено.', 404)
    return transaction(db, () => {
      const id = positive(data.id)
      check(owner(id) === buyer, 'Заказ не найден.', 404)
      const row = db.prepare('SELECT * FROM orders WHERE id=?').get(id)
      check(row.status === 'new' && !row.paid && !shipments(id).length, 'Обратитесь к продавцу.', 409)
      if (path === 'cancel') updateOrder(db, id, { status: 'cancelled' })
      else {
        const address = text(data.address, 500)
        check(address && row.method === 'delivery', 'Проверьте адрес доставки.')
        db.prepare('UPDATE orders SET address=? WHERE id=?').run(address, id)
      }
      return { ok: true }
    })
  }

  async function warehouse(req) {
    if (req.method === 'GET') return db.prepare(`SELECT m.*,p.name FROM movements m
      JOIN products p ON m.product=p.id ORDER BY m.id DESC LIMIT 500`).all()
    check(req.method === 'POST', 'Метод недоступен.', 405)
    const data = await body(req)
    return transaction(db, () => {
      const { product, qty, kind, ref } = data
      positive(product)
      check(typeof ref === 'string' && /^[a-f0-9-]{36}$/.test(ref), 'Нужен номер операции.')
      check(Number.isSafeInteger(qty) && qty >= 0 && qty <= 1000000, 'Проверьте количество.')
      if (kind === 'ship' || kind === 'return') {
        const order = db.prepare('SELECT * FROM orders WHERE id=?').get(positive(data.sale))
        const completed = order?.status === 'completed'
        check(order && (['new','processing'].includes(order.status) || (completed && kind === 'return')), 'Заказ закрыт или отсутствует.', 409)
        const line = JSON.parse(order.items).find(i => i.id === product)
        // Legacy completion without shipment documents means the whole order was handed over.
        if (completed && !line?.importedClosed && !shipments(order.id).length) {
          for (const item of JSON.parse(order.items)) {
            db.prepare('INSERT INTO shipments(sale,product,qty,tracking,created,ref) VALUES(?,?,?,?,?,?)')
              .run(order.id,item.id,item.quantity,'Выдача при завершении',stamp(),'complete:'+order.id+':'+item.id)
          }
        }
        const sent = shipments(order.id).filter(s => s.product === product).reduce((a,s) => a+s.qty,0)
        const delta = kind === 'return' ? -positive(qty) : positive(qty)
        check(line && sent + delta >= 0 && sent + delta <= line.quantity, 'Количество не соответствует заказу.', 409)
        check(!db.prepare('SELECT id FROM shipments WHERE ref=?').get(ref), 'Документ уже проведён.', 409)
        db.prepare('INSERT INTO shipments(sale,product,qty,tracking,created,ref) VALUES (?,?,?,?,?,?)')
          .run(order.id, product, delta, text(data.note), stamp(), ref)
        if (completed) {
          db.prepare('UPDATE products SET stock=stock+?,version=version+1 WHERE id=?').run(qty,product)
          mark(product, 'Возврат после выдачи', String(order.id))
        } else db.prepare("UPDATE orders SET status='processing' WHERE id=?").run(order.id)
      } else {
        const names = { receive: 'Приход', writeoff: 'Списание', count: 'Инвентаризация' }
        check(Object.hasOwn(names, kind), 'Неизвестный документ.')
        const current = db.prepare('SELECT version,stock FROM products WHERE active=1 AND id=?').get(product)
        check(current && current.version === data.version, 'Обновите остатки.', 409)
        const stock = kind === 'count' ? qty : current.stock + (kind === 'receive' ? 1 : -1) * positive(qty)
        check(stock >= 0 && stock <= 1000000, 'Недопустимый остаток.', 409)
        check(!db.prepare('SELECT id FROM movements WHERE ref=?').get(ref), 'Документ уже проведён.', 409)
        db.prepare('UPDATE products SET stock=?,version=version+1 WHERE id=?').run(stock, product)
        if (stock === current.stock) db.prepare("INSERT INTO movements(product,delta,balance,created,kind) VALUES(?,0,?,datetime('now'),'Сверка')").run(product, stock)
        mark(product, names[kind], text(data.note), text(data.partner), ref)
      }
      return { ok: true }
    })
  }
  function details(id, data) {
    if (!data) return
    if (data.model !== undefined || data.specs !== undefined) {
      db.prepare('INSERT OR REPLACE INTO attributes VALUES(?,?,?)').run(id, text(data.model ?? '',80), text(data.specs ?? '',1000))
    }
    if (data.clearImages) db.prepare('DELETE FROM photos WHERE product=?').run(id)
    if (data.images !== undefined) {
      check(Array.isArray(data.images) && data.images.length + db.prepare('SELECT count(*) n FROM photos WHERE product=?').get(id).n <= 5,
        'Допустимо до пяти дополнительных фото.')
      for (const image of data.images) {
        const jpeg = Buffer.from(text(image,1400000),'base64')
        check(jpeg.length <= 1048576 && jpeg.subarray(0,3).toString('hex') === 'ffd8ff' && jpeg.subarray(-2).toString('hex') === 'ffd9',
          'Проверьте формат JPEG.')
        db.prepare('INSERT INTO photos(product,jpeg) VALUES(?,?)').run(id,jpeg)
      }
    }
  }
  function enrich(products) {
    const attrs = new Map(db.prepare('SELECT * FROM attributes').all().map(r => [r.product,r]))
    const photos = new Map()
    for (const { id,product } of db.prepare('SELECT id,product FROM photos ORDER BY id').all()) {
      if (!photos.has(product)) photos.set(product, [])
      photos.get(product).push(id)
    }
    return products.map(p => {
      const a = attrs.get(p.id)
      if (a?.model || a?.specs) Object.assign(p, {model:a.model,specs:a.specs})
      if (photos.has(p.id)) p.images = photos.get(p.id)
      return p
    })
  }
  return { guard, link, verify, account, session, warehouse, shipments, mark, details, enrich }
}
