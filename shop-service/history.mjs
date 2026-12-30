import { createHash, randomBytes, randomUUID } from 'node:crypto'

const digest = text => createHash('sha256').update(text).digest('hex')

// The caller owns the transaction for the entire transfer, including dry runs.
export function initHistory(db, { check, transaction, body, requestScoped = false }) {
  db.exec('CREATE TABLE IF NOT EXISTS migrated_buyers (' +
    'external TEXT PRIMARY KEY, buyer INTEGER UNIQUE NOT NULL REFERENCES buyers(id),' +
    'name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL, activated INTEGER DEFAULT 0 NOT NULL) STRICT;' +
    'CREATE TABLE IF NOT EXISTS migrated_orders (' +
    'external TEXT PRIMARY KEY, sale INTEGER UNIQUE NOT NULL REFERENCES orders(id),' +
    'email TEXT NOT NULL, sourceHash TEXT NOT NULL) STRICT;' +
    `CREATE TABLE IF NOT EXISTS ${requestScoped ? 'main' : 'temp'}.buyer_invites` + ' (buyer INTEGER PRIMARY KEY, hash TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL) STRICT;')

  function text(value, max = 200) {
    check(typeof value === 'string' && value.length <= max && !value.includes('\0'), 'Проверьте текстовые поля заказа или покупателя.')
    return value.trim()
  }
  function code(value) {
    check((typeof value === 'string' || Number.isSafeInteger(value)) && /^[1-9]\d{0,18}$/.test(value),
      'Нужен числовой ID из Битрикса.')
    return String(value)
  }
  function amount(value, max = 1e12) {
    check(Number.isSafeInteger(value) && value >= 0 && value <= max, 'Проверьте сумму в копейках или количество.')
    return value
  }
  const lookup = db.prepare('SELECT * FROM migrated_buyers WHERE external=?')
  const match = db.prepare('SELECT p.id,p.active FROM cml_products c JOIN products p ON c.product=p.id WHERE c.code=?')
  function customer(row, id) {
    const name = text(row.name ?? '')
    const email = text(row.email ?? '')
    const phone = text(row.phone ?? '', 80)
    const current = lookup.get(id)
    if (current) {
      check(current.name === name && current.email === email && current.phone === phone,
        'Покупатель №' + id + ' уже перенесён с другими данными. Сверьте источник.', 409)
      return false
    }
    // Reserved login contains @, unavailable in password registration. No existing
    // account is attached based on a matching email, phone or public login.
    const buyer = db.prepare('INSERT INTO buyers(login,salt,verifier) VALUES(?,?,?)')
      .run('@bx-' + id, randomBytes(16).toString('hex'), randomBytes(64)).lastInsertRowid
    db.prepare('INSERT INTO migrated_buyers(external,buyer,name,email,phone) VALUES(?,?,?,?,?)')
      .run(id, buyer, name, email, phone)
    return true
  }
  function sale(row, id) {
    const fail = (ok, msg) => check(ok, 'Заказ №' + id + '. ' + msg)
    const source = row.buyer
    const buyer = [0, '0', '', null, undefined].includes(source) ? null : lookup.get(code(source))
    fail(buyer !== undefined, 'Сначала перенесите покупателя.')
    const name = text(row.name || buyer?.name || 'Покупатель')
    const phone = text(row.phone || buyer?.phone || '', 80)
    const email = text(row.email || buyer?.email || '')
    const address = text(row.address ?? '', 1000)
    const { status, paid } = row
    fail(['new','processing','completed','cancelled'].includes(status) && typeof paid === 'boolean', 'Проверьте статус и оплату.')
    const open = status === 'new' || status === 'processing'
    const date = text(row.createdAt, 40)
    fail(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(date) &&
      Number.isFinite(Date.parse(date)), 'Нужна дата ISO с часовым поясом.')
    const createdAt = new Date(date).toISOString()
    const shipping = amount(row.delivery ?? 0)
    const total = amount(row.total)
    const method = row.method ?? (address || shipping ? 'delivery' : 'pickup')
    fail(['delivery','pickup'].includes(method), 'Проверьте способ доставки.')
    fail(Array.isArray(row.items) && row.items.length && row.items.length <= 1000, 'Проверьте состав заказа.')
    let subtotal = 0
    const lines = row.items.map(line => {
      const code = text(line?.code ?? '', 128)
      const name = text(line?.name, 500)
      const quantity = amount(line.quantity, 1e6)
      const shipped = amount(line.shipped ?? (status === 'completed' ? quantity : 0), quantity)
      const price = amount(line.price)
      fail(name && quantity, 'Укажите название и количество.')
      subtotal = amount(subtotal + price * quantity)
      return { code, name, quantity, price, shipped }
    })
    fail(total === subtotal + shipping, 'Стоимость позиций с доставкой не равна итогу. Сверьте скидки и округление.')
    const hash = digest(JSON.stringify([buyer?.external, name, phone, email, address, method, createdAt, status, paid, total, shipping, lines]))
    const prior = db.prepare('SELECT sourceHash FROM migrated_orders WHERE external=?').get(id)
    if (prior) {
      check(prior.sourceHash === hash, 'Заказ №' + id + ' уже перенесён с другими данными. Сверьте источник.', 409)
      return false
    }
    const used = new Set()
    const items = lines.map((line, i) => {
      const product = line.code ? match.get(line.code) : null
      fail(!open || product?.active, 'Сначала перенесите все товары незакрытого заказа.')
      fail(!product || !used.has(product.id), 'Объедините позиции с одинаковым кодом товара.')
      if (product) used.add(product.id)
      // Keep deleted historical items distinct and outside the live product ID space.
      return { ...line, id: product?.id ?? -(i + 1), importedClosed: status === 'completed' }
    })
    // The imported available balance already excludes open reservations. Checkout,
    // payment, loyalty and mail hooks must not run a second time.
    const sale = db.prepare('INSERT INTO orders(requestId,name,phone,method,address,items,total,createdAt,status,paid) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(randomUUID(), name, phone, method, address, JSON.stringify(items), total, createdAt, status, Number(paid)).lastInsertRowid
    db.prepare('INSERT INTO migrated_orders(external,sale,email,sourceHash) VALUES(?,?,?,?)').run(id, sale, email, hash)
    if (buyer) db.prepare('INSERT INTO purchases(sale,buyer) VALUES(?,?)').run(sale, buyer.buyer)
    const quote = { payment: 'imported', subtotal, total, shipping, discount: 0, coupon: '', tariff: 'Доставка', external: id }
    db.prepare("INSERT INTO sales(orderId,quote,coupon) VALUES(?,?,'')").run(sale, JSON.stringify(quote))
    if (open || status === 'completed') for (const line of items) {
      if (line.shipped) db.prepare('INSERT INTO shipments(sale,product,qty,tracking,created,ref) VALUES(?,?,?,?,?,?)')
        .run(sale, line.id, line.shipped, 'Отгружено до переноса', createdAt, 'migration:' + sale + ':' + line.id)
    }
    return true
  }
  function importData({ buyers = [], orders = [] }) {
    check(db.isTransaction, 'Нужна транзакция переноса.')
    const report = []
    for (const [rows, label, insert] of [[buyers,'Покупатели',customer],[orders,'Заказы',sale]]) {
      check(Array.isArray(rows) && rows.length <= 5000, 'Разделите историю на части до 5000 записей.')
      if (!rows.length) continue
      const seen = new Set()
      let added = 0
      for (const row of rows) {
        const id = code(row?.id)
        check(!seen.has(id), label + '. Повторяется ID ' + id + '.')
        seen.add(id)
        if (insert(row, id)) added++
      }
      report.push(label + ' · добавлено ' + added + ', пропущено ' + (rows.length - added))
    }
    return report
  }
  async function api(req, path) {
    if (path === '/api/history/list' && req.method === 'GET') {
      return {
        buyers: db.prepare('SELECT * FROM migrated_buyers ORDER BY buyer DESC').all(),
        orders: db.prepare('SELECT m.external,m.sale,m.email,p.buyer FROM migrated_orders m LEFT JOIN purchases p ON p.sale=m.sale ORDER BY m.sale DESC').all(),
      }
    }
    check(path === '/api/history/invite' && req.method === 'POST', 'Не найдено.', 404)
    const { buyer } = await body(req)
    return transaction(db, () => {
      check(Number.isSafeInteger(buyer) && db.prepare('SELECT 1 FROM migrated_buyers WHERE buyer=? AND activated=0').get(buyer),
        'Нет ожидающего активации кабинета.', 409)
      const token = randomBytes(24).toString('hex')
      db.prepare('INSERT OR REPLACE INTO buyer_invites VALUES(?,?,?)').run(buyer, digest(token), Date.now() + 86400000)
      return { token }
    })
  }
  return { api, importData }
}
