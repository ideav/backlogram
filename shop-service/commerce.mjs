import { randomUUID } from 'node:crypto'

const defaults = {
  version: 1, cash: true, card: true, invoice: false, online: true,
  tariffs: [{ name: 'Доставка', fee: 0, freeFrom: 0 }], discounts: [],
}
const amount = cents => ({ currency: 'RUB', value: (cents / 100).toFixed(2) })
const secure = value => typeof value === 'string' && /^https:\/\//i.test(value) && URL.canParse(value)
const endpoints = { pay: 'payments', refund: 'refunds', settle: 'receipts' }

// Preserve one kopeck per unit, including the gift in a bundle.
function allocate(lines, target, discount, gift) {
  const byProduct = {}
  const relevant = target ? lines.filter(line => line.id === target) : lines
  let base = relevant.reduce((n, line) => n + (line.price - 1) * line.quantity, 0)
  for (const { id, quantity, price } of relevant) {
    const weight = (price - 1) * quantity
    const share = base ? Number(BigInt(discount) * BigInt(weight) / BigInt(base)) : 0
    discount -= share
    base -= weight
    byProduct[id] = share
  }
  if (gift) {
    const line = lines.find(i => (i.price - 1) * i.quantity > (byProduct[i.id] || 0))
    byProduct[line.id] = (byProduct[line.id] || 0) + 1
    byProduct[gift.id] = gift.price - 1
  }
  return byProduct
}

// Split a line only when a rounding remainder cannot be shared.
function receiptItems(lines, q, mode) {
  const items = []
  const byProduct = q.byProduct || allocate(lines, 0, q.discount)
  function add(name, price, quantity, subject = 'commodity') {
    if (quantity) items.push({
      description: name, quantity: String(quantity), amount: amount(price),
      payment_subject: subject, payment_mode: mode, vat_code: q.vat,
    })
  }
  for (const { id, name, quantity, price } of lines) {
    const share = byProduct[id] || 0
    const unit = price - Math.floor(share / quantity)
    const extra = share % quantity
    add(name, unit, quantity - extra)
    add(name, unit - 1, extra)
  }
  if (q.shipping) add(q.tariff, q.shipping, 1, 'service')
  return items
}

export function createCommerce(db, { check, body, transaction, env = process.env, send = fetch }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS commerce_settings(id INTEGER PRIMARY KEY, config TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS sales(
      orderId INTEGER PRIMARY KEY REFERENCES orders(id), quote TEXT NOT NULL, coupon TEXT NOT NULL,
      tracking TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT ''
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sales_coupon ON sales(coupon);
    CREATE TABLE IF NOT EXISTS gateway(
      orderId INTEGER REFERENCES orders(id), kind TEXT, nonce TEXT NOT NULL UNIQUE,
      started INTEGER NOT NULL, payload TEXT NOT NULL, reference TEXT UNIQUE,
      state TEXT NOT NULL, fiscal TEXT, PRIMARY KEY(orderId,kind)
    ) STRICT;
  `)
  const { YOOKASSA_SHOP_ID: store, YOOKASSA_SECRET_KEY: secret, SHOP_URL: origin } = env
  const vat = Number(env.YOOKASSA_VAT_CODE || 0)
  const testMode = env.YOOKASSA_TEST === '1'
  const enabled = !!(store && secret && secure(origin) && Number.isInteger(vat) && vat >= 0 && vat <= 12)
  const settings = () => JSON.parse(db.prepare('SELECT config FROM commerce_settings WHERE id=1').get()?.config ?? 'null') || defaults
  const sale = id => db.prepare('SELECT * FROM sales WHERE orderId=?').get(id)
  const operation = (id, kind) => db.prepare('SELECT * FROM gateway WHERE orderId=? AND kind=?').get(id, kind)
  const number = (x, max = 1e12) => {
    check(Number.isSafeInteger(x) && x >= 0 && x <= max, 'Проверьте число.')
    return x
  }
  const text = (x, limit) => {
    check(typeof x === 'string' && x.length <= limit, 'Проверьте поля заказа.')
    return x.trim()
  }
  function options(config = settings()) {
    const { cash, card, invoice, online, tariffs, version } = config
    return { cash, card, invoice, online: enabled && online, tariffs, version, fiscal: enabled && !!vat, testMode }
  }
  function save(data) {
    const { version, cash, card, invoice, online, tariffs, discounts } = data
    check(version === settings().version, 'Настройки изменились. Обновите страницу.', 409)
    check([cash, card, invoice, online].every(x => typeof x === 'boolean') &&
      (cash || card || invoice || (online && enabled)), 'Выберите доступный способ оплаты.')
    check(Array.isArray(tariffs) && tariffs.length <= 30 && Array.isArray(discounts) && discounts.length <= 200,
      'Допускается до 30 тарифов и 200 скидок.')
    const instructions = text(data.instructions ?? '', 1500)
    check(!invoice || instructions, 'Укажите реквизиты для оплаты по счёту.')
    const codes = new Set()
    const config = {
      version: version + 1, cash, card, invoice, online, instructions,
      tariffs: tariffs.map(row => {
        const name = text(row?.name, 100)
        check(name, 'Укажите название тарифа.')
        return { name, fee: number(row.fee), freeFrom: number(row.freeFrom) }
      }),
      discounts: discounts.map(row => {
        const code = text(row?.code, 40).toUpperCase()
        check(!code || !codes.has(code), 'Промокоды должны отличаться.')
        codes.add(code)
        const until = text(row.until, 10)
        check(!until || (/^\d{4}-\d{2}-\d{2}$/.test(until) && Number.isFinite(Date.parse(until)) &&
          new Date(until).toISOString().startsWith(until)), 'Проверьте срок скидки.')
        const percent = number(row.percent, 100)
        const fixed = number(row.fixed)
        const limit = number(row.limit)
        const product = number(row.product ?? 0)
        const gift = number(row.gift ?? 0)
        for (const id of [product, gift]) {
          check(!id || db.prepare('SELECT id FROM products WHERE id=? AND active=1').get(id), 'Проверьте товары в акции.')
        }
        check(!gift || gift !== product, 'Выберите другой товар в подарок.')
        check((percent || fixed || gift) && !(percent && fixed) && (code || !limit),
          'Выберите скидку в процентах, рублях или подарок. Лимит доступен для промокодов.')
        return { code, until, percent, fixed, limit, minimum: number(row.minimum), product, gift, quantity: number(row.quantity ?? 0, 100000) }
      }),
    }
    db.prepare('INSERT OR REPLACE INTO commerce_settings VALUES (1,?)').run(JSON.stringify(config))
    return { ok: true }
  }

  function selection(data) {
    const payment = text(data.payment ?? 'cash', 12)
    const coupon = text(data.coupon ?? '', 40).toUpperCase()
    const tariffIndex = data.method === 'delivery' ? number(Number(data.tariffIndex ?? 0), 29) : -1
    const receiptEmail = payment === 'online' ? text(data.receiptEmail ?? '', 200) : ''
    const payer = text(data.payer ?? 'person', 10)
    check(['person','company'].includes(payer) && (payer === 'person' || payment === 'invoice'), 'Выберите тип плательщика и оплату.')
    const company = payer === 'company' ? text(data.company ?? '', 180) : ''
    const inn = payer === 'company' ? text(data.inn ?? '', 12) : ''
    return { payment, coupon, tariffIndex, receiptEmail, payer, company, inn }
  }
  function promotion(lines, subtotal, units, coupon, rules) {
    const date = new Date().toISOString().slice(0, 10)
    let best
    for (const d of rules) {
      if (d.code !== coupon || subtotal < d.minimum || (d.until && d.until < date)) continue
      const item = d.product ? lines.find(line => line.id === d.product) : null
      const quantity = item?.quantity ?? units
      if ((d.product && !item) || quantity < d.quantity) continue
      if (d.limit && db.prepare(`SELECT COUNT(*) AS n FROM sales JOIN orders ON orders.id=sales.orderId
        WHERE coupon=? AND status<>'cancelled'`).get(coupon).n >= d.limit) continue
      const eligible = item ? item.price * quantity : subtotal
      const proportional = item
        ? Math.round(item.price * d.percent / 100) * quantity
        : Number((BigInt(eligible) * BigInt(d.percent) + 50n) / 100n)
      const discount = Math.min(eligible - quantity, d.fixed || proportional)
      let gift
      if (d.gift) {
        if (lines.length >= 100 || lines.some(i => i.id === d.gift) || subtotal - discount <= units) continue
        const product = db.prepare('SELECT id,name,price FROM products WHERE id=? AND active=1 AND stock>0').get(d.gift)
        if (!product) continue
        gift = { ...product, gift: true, quantity: 1 }
      }
      if (!best || discount > best.discount || (discount === best.discount && gift && !best.gift)) {
        best = { discount, gift, target: d.product }
      }
    }
    check(!coupon || best, 'Промокод недействителен или условия скидки не выполнены.', 409)
    return best || { discount: 0 }
  }
  function catalog(products) {
    const rules = settings().discounts.filter(d => d.product && !d.code && !d.gift && !d.fixed)
    if (!rules.length) return products
    return products.map(p => {
      const { discount } = promotion([{ id: p.id, price: p.price, quantity: 1 }], p.price, 1, '', rules)
      return discount ? { ...p, promoPrice: p.price - discount } : p
    })
  }
  function reserveGift(q, lines) {
    if (!q.gift) return
    const changed = db.prepare('UPDATE products SET stock=stock-1,version=version+1 WHERE id=? AND stock>0 AND active=1').run(q.gift.id)
    check(changed.changes === 1, 'Подарок закончился. Обновите корзину.', 409)
    lines.push(q.gift)
  }
  function quote(data, lines, preview = false) {
    const config = settings()
    const selected = selection(data)
    const { payment, coupon, tariffIndex, receiptEmail } = selected
    check(['pickup', 'delivery'].includes(data.method), 'Выберите способ получения.')
    check(['cash', 'card', 'invoice', 'online'].includes(payment) && options(config)[payment], 'Выберите доступный способ оплаты.')
    const tariff = config.tariffs[tariffIndex]
    check(tariffIndex < 0 || tariff, 'Выберите тариф доставки.')
    const subtotal = lines.reduce((sum, line) => sum + line.price * line.quantity, 0)
    const units = lines.reduce((sum, line) => sum + line.quantity, 0)
    const { discount, gift, target } = promotion(lines, subtotal, units, coupon, config.discounts)
    const shipping = !tariff || (tariff.freeFrom && subtotal - discount >= tariff.freeFrom) ? 0 : tariff.fee
    const total = subtotal - discount + shipping
    const q = { ...selected, subtotal: subtotal + (gift?.price || 0), discount: discount + (gift?.price || 0),
      byProduct: allocate(lines, target, discount, gift), gift, shipping, total, tariff: tariff?.name || '' }
    if (!preview && selected.payer === 'company') {
      check(selected.company && /^(?:\d{10}|\d{12})$/.test(selected.inn), 'Укажите название и ИНН организации или ИП.')
    }
    if (payment === 'invoice') q.instructions = config.instructions
    if (payment === 'online') {
      Object.assign(q, { vat, store, testMode, returnUrl: new URL('/#receipt', origin).href })
      check(total >= 100, 'Для онлайн-оплаты сумма должна быть не меньше рубля.')
      if (vat && !preview) {
        check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(receiptEmail), 'Введите электронную почту для чека.')
        check(receiptItems(gift ? [...lines, gift] : lines, q, 'full_prepayment').length <= 100, 'Разделите заказ, в чеке больше 100 позиций.')
      }
    }
    if (!preview) check(Number(data.expectedGift ?? 0) === (gift?.id ?? 0), 'Состав подарков изменился. Проверьте корзину.', 409)
    if (!preview && (data.expectedTotal !== undefined || shipping || discount || gift || payment === 'online')) {
      check(Number(data.expectedTotal) === total && Number(data.commerceVersion) === config.version,
        'Условия заказа изменились. Проверьте итоговую сумму.', 409)
    }
    return q
  }
  function retry(order, data) {
    const q = { ...selection(order), ...JSON.parse(sale(order.id)?.quote || 'null') }
    check(Object.entries(selection(data)).every(([k, v]) => q[k] === v) && Number(data.expectedGift ?? 0) === (q.gift?.id ?? 0),
      'Этот заказ оформлен с другими условиями.', 409)
  }
  function record(id, q) {
    db.prepare('INSERT INTO sales(orderId,quote,coupon) VALUES (?,?,?)').run(id, JSON.stringify(q), q.coupon)
  }
  function detail(id) {
    const row = sale(id)
    if (!row) return null
    const { store, returnUrl, receiptEmail, ...details } = JSON.parse(row.quote)
    const result = { ...details, tracking: row.tracking, link: row.link }
    for (const entry of db.prepare('SELECT kind,state,fiscal FROM gateway WHERE orderId=?').all(id)) {
      result[entry.kind] = entry.state
      result[entry.kind + 'Receipt'] = entry.fiscal
    }
    return result
  }
  function guard(order, status, paid) {
    const q = detail(order.id)
    if (q?.payment !== 'online') return
    check(Boolean(order.paid) === paid, 'Онлайн-оплату подтверждает ЮKassa.', 409)
    if (status === 'cancelled') {
      check(!q.pay || q.pay === 'canceled' || q.refund === 'succeeded', 'Проверьте платёж или оформите возврат перед отменой.', 409)
    }
    if (status === 'completed' && order.status !== status) {
      check(paid && (!q.refund || q.refund === 'canceled') && (!q.vat || q.settle === 'succeeded'),
        'Подтвердите оплату и при необходимости отправьте чек зачёта предоплаты.', 409)
    }
  }

  // Commit the operation before any network I/O. An interrupted POST can only be
  // replayed with its original payload and key within YooKassa's 24-hour window.
  function begin(id, kind) {
    const order = db.prepare('SELECT * FROM orders WHERE id=?').get(id)
    const q = JSON.parse(sale(id)?.quote || 'null')
    check(order && q?.payment === 'online' && order.status !== 'cancelled', 'Заказ недоступен для оплаты.', 409)
    check(enabled && q.store === store && q.testMode === testMode, 'Проверьте настройки ЮKassa.', 409)
    const existing = operation(id, kind)
    if (existing) return existing
    const payment = operation(id, 'pay')
    const settlement = operation(id, 'settle')
    if (kind !== 'pay') {
      check(payment?.state === 'succeeded' && order.paid && !operation(id, 'refund'), 'Нет доступного платежа.', 409)
      if (kind === 'settle') check(q.vat, 'Чеки не подключены.')
      if (kind === 'refund') check(!settlement || ['succeeded', 'canceled'].includes(settlement.state), 'Дождитесь чека.', 409)
    }
    const total = amount(order.total)
    const receipt = q.vat ? {
      customer: { email: q.receiptEmail },
      items: receiptItems(JSON.parse(order.items), q, kind === 'settle' || settlement?.state === 'succeeded' ? 'full_payment' : 'full_prepayment'),
    } : undefined
    const payload = kind === 'pay' ? {
      amount: total, capture: true, confirmation: { type: 'redirect', return_url: q.returnUrl },
      description: 'Заказ №' + id, metadata: { order_id: String(id) }, receipt,
    } : kind === 'refund' ? {
      payment_id: payment.reference, amount: total, receipt,
    } : {
      type: 'payment', payment_id: payment.reference, send: true, ...receipt,
      settlements: [{ type: 'prepayment', amount: total }],
    }
    db.prepare(`INSERT INTO gateway(orderId,kind,nonce,started,payload,state) VALUES (?,?,?,?,?,'creating')`)
      .run(id, kind, randomUUID(), Date.now(), JSON.stringify(payload))
    return operation(id, kind)
  }

  async function synchronize(id, kind) {
    const op = transaction(db, () => begin(id, kind))
    const creating = !op.reference
    check(!creating || Date.now() - op.started < 23 * 3600000,
      'Истёк срок безопасного повтора. Сверьте операцию в ЮKassa.', 409)
    const url = 'https://api.yookassa.ru/v3/' + endpoints[kind] + (creating ? '' : '/' + op.reference)
    const headers = { Authorization: 'Basic ' + Buffer.from(store + ':' + secret).toString('base64') }
    if (creating) Object.assign(headers, { 'Content-Type': 'application/json', 'Idempotence-Key': op.nonce })
    let result
    try {
      const response = await send(url, {
        method: creating ? 'POST' : 'GET', headers, body: creating ? op.payload : undefined,
        signal: AbortSignal.timeout(35000), redirect: 'error',
      })
      if (response.ok) result = await response.json()
    } catch { /* The result may be unknown. Preserve the original key. */ }
    check(result, 'Нет подтверждения ЮKassa. Повторите проверку.', 502)
    const expected = JSON.parse(op.payload)
    const valid = typeof result.id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(result.id) &&
      (creating || result.id === op.reference) && ['pending', 'succeeded', 'canceled'].includes(result.status) &&
      (kind === 'settle' || (result.amount?.currency === 'RUB' && result.amount.value === expected.amount.value)) &&
      (kind === 'pay'
        ? result.metadata?.order_id === String(id) && result.test === testMode &&
          (result.status !== 'succeeded' || result.paid === true)
        : result.payment_id === expected.payment_id)
    check(valid, 'Ответ ЮKassa не совпадает с заказом.', 502)
    return transaction(db, () => {
      const current = operation(id, kind)
      check(current.nonce === op.nonce && (!current.reference || current.reference === result.id), 'Операция изменилась.', 409)
      if (['succeeded', 'canceled'].includes(current.state) && current.state !== result.status) return
      db.prepare('UPDATE gateway SET state=?,reference=?,fiscal=? WHERE nonce=?')
        .run(result.status, result.id, result.receipt_registration || null, op.nonce)
      if (kind !== 'settle' && result.status === 'succeeded') {
        const paid = operation(id, 'refund')?.state !== 'succeeded'
        db.prepare('UPDATE orders SET paid=? WHERE id=?').run(Number(paid), id)
      }
      if (kind === 'pay' && result.status === 'pending' && secure(result.confirmation?.confirmation_url)) {
        return result.confirmation.confirmation_url
      }
    })
  }

  function preview(data) {
    check(Array.isArray(data.items) && data.items.length && data.items.length <= 100, 'Проверьте корзину.')
    const seen = new Set()
    const lines = data.items.map(item => {
      const id = number(item?.id)
      const quantity = number(item.quantity, 1000)
      check(quantity && !seen.has(id), 'Проверьте количество.')
      seen.add(id)
      const p = db.prepare('SELECT price,stock FROM products WHERE active=1 AND id=?').get(id)
      check(p && p.price === item.price && p.stock >= quantity, 'Обновите корзину.', 409)
      return { id, price: p.price, quantity }
    })
    const { subtotal, shipping, discount, total, gift } = quote(data, lines, true)
    return { subtotal, shipping, discount, total, ...(gift && { gift }), version: settings().version }
  }
  async function api(req, path, admin) {
    const prefix = admin ? '/api/manage-commerce/' : '/api/commerce/'
    check(path.startsWith(prefix), 'Не найдено.', 404)
    const action = path.slice(prefix.length)
    if (admin && action === 'settings') {
      if (req.method === 'GET') return { ...settings(), enabled }
      check(req.method === 'PUT', 'Метод недоступен.', 405)
      const data = await body(req)
      return transaction(db, () => save(data))
    }
    check(req.method === 'POST', 'Метод недоступен.', 405)
    const data = await body(req)
    if (!admin && action === 'quote') return preview(data)
    check((admin ? ['check', 'settle', 'refund', 'shipment'] : ['check', 'pay', 'status']).includes(action), 'Не найдено.', 404)
    const order = admin ? db.prepare('SELECT id,status,method FROM orders WHERE id=?').get(number(data.id))
      : db.prepare('SELECT id,status,method FROM orders WHERE requestId=?').get(text(data.requestId, 36))
    check(order, 'Заказ не найден.', 404)
    const { id, status } = order
    if (action === 'shipment') {
      check(order.method === 'delivery' && status !== 'cancelled' && sale(id), 'Заказ недоступен для доставки.', 409)
      const link = text(data.link, 500)
      check(!link || secure(link), 'Укажите HTTPS-ссылку.')
      db.prepare('UPDATE sales SET tracking=?,link=? WHERE orderId=?').run(text(data.tracking, 100), link, id)
    }
    let redirect
    if (action === 'check' && status !== 'cancelled') {
      for (const kind of ['pay', 'settle', 'refund']) {
        const op = operation(id, kind)
        if (op && (admin || op.reference)) await synchronize(id, kind)
      }
    } else if (['pay', 'settle', 'refund'].includes(action)) {
      redirect = await synchronize(id, action)
    }
    const commerce = detail(id)
    if (commerce?.payment === 'invoice') {
      const invoice = db.prepare('SELECT id,name,createdAt,items,total FROM orders WHERE id=?').get(id)
      commerce.invoice = { ...invoice, items: JSON.parse(invoice.items) }
    }
    return { status, commerce, redirect }
  }
  return { options, quote, retry, record, detail, guard, api, catalog, reserveGift }
}
