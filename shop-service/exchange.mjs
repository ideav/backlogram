import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

const declaration = '<?xml version="1.0" encoding="UTF-8"?>\n'
const limit = 1024 * 1024
const cookie = 'SHOP1C'
const digest = value => createHash('sha256').update(value).digest('hex')
const money = cents => (cents / 100).toFixed(2)

function xml(value) {
  return String(value).toWellFormed().replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

function yml(db, name, origin) {
  const products = db.prepare(`SELECT id, name, category, price, description, stock, photo IS NOT NULL AS image
    FROM products WHERE active=1 ORDER BY id`).all()
  const categories = new Map()
  const offers = products.map(p => {
    const category = p.category || 'Товары'
    if (!categories.has(category)) categories.set(category, categories.size + 1)
    return `<offer id="${p.id}" available="${p.stock > 0}">
<name>${xml(p.name)}</name><url>${origin}/product/${p.id}</url>
<price>${money(p.price)}</price><currencyId>RUB</currencyId><categoryId>${categories.get(category)}</categoryId>
${p.image ? `<picture>${origin}/photo/${p.id}.jpg</picture>` : ''}
<description>${xml(p.description)}</description></offer>`
  })
  return declaration + `<yml_catalog date="${new Date().toISOString().slice(0, 19)}+00:00"><shop>
<name>${xml(name)}</name><company>${xml(name)}</company><url>${origin}</url>
<currencies><currency id="RUB" rate="1"/></currencies>
<categories>${Array.from(categories, ([label, id]) => `<category id="${id}">${xml(label)}</category>`).join('')}</categories>
<offers>${offers.join('\n')}</offers></shop></yml_catalog>`
}

function property(key, value) {
  return `<ЗначениеРеквизита><Наименование>${key}</Наименование><Значение>${xml(value)}</Значение></ЗначениеРеквизита>`
}

function documentXml(o, external) {
  const lines = [...o.items]
  if (o.delivery) lines.push({ name: 'Доставка заказа', price: o.delivery, quantity: 1 })
  return `<Документ>
<Ид>${o.id}</Ид><Номер>${o.id}</Номер><Дата>${o.createdAt.slice(0, 10)}</Дата>
<ХозОперация>Заказ товара</ХозОперация><Роль>Продавец</Роль><Валюта>RUB</Валюта><Курс>1</Курс>
<Сумма>${money(o.total)}</Сумма>
<Контрагенты><Контрагент><Ид>buyer-${o.id}</Ид><Наименование>${xml(o.name)}</Наименование><Роль>Покупатель</Роль>
<ПолноеНаименование>${xml(o.name)}</ПолноеНаименование>
${o.address ? `<АдресРегистрации><Представление>${xml(o.address)}</Представление></АдресРегистрации>` : ''}
<Контакты><Контакт><Тип>Телефон рабочий</Тип><Значение>${xml(o.phone)}</Значение></Контакт></Контакты>
</Контрагент></Контрагенты><Время>${o.createdAt.slice(11, 19)}</Время>
${o.discount ? `<Скидки><Скидка><Наименование>Скидка</Наименование><Сумма>${money(o.discount)}</Сумма><УчтеноВСумме>true</УчтеноВСумме></Скидка></Скидки>` : ''}
<Товары>${lines.map(line => {
    const type = line.id ? 'Товар' : 'Услуга'
    const id = line.id ? external.get(line.id)?.code ?? 'shop-' + line.id : 'ORDER_DELIVERY'
    return `<Товар><Ид>${xml(id)}</Ид><Наименование>${xml(line.name)}</Наименование>
<БазоваяЕдиница Код="796" НаименованиеПолное="Штука" МеждународноеСокращение="PCE">шт</БазоваяЕдиница>
<ЦенаЗаЕдиницу>${money(line.price)}</ЦенаЗаЕдиницу><Количество>${line.quantity}</Количество>
<Сумма>${money(line.price * line.quantity)}</Сумма>
<ЗначенияРеквизитов>${property('ВидНоменклатуры', type)}${property('ТипНоменклатуры', type)}</ЗначенияРеквизитов></Товар>`
  }).join('')}</Товары>
<ЗначенияРеквизитов>${property('Статус заказа', o.status)}${property('Заказ оплачен', o.paid)}
${property('Отменен', o.status === 'cancelled')}${property('Способ доставки', o.method)}</ЗначенияРеквизитов>
</Документ>`
}

// Acknowledge only the exact snapshots sent by this session, even if an order changed in flight.
function orders(db, session, crm, commerce) {
  const migrated = session && db.prepare('SELECT 1 FROM migrated_orders WHERE sale=?')
  const external = db.prepare('SELECT code FROM cml_products WHERE product=?')
  const snapshots = new Map()
  const data = []
  for (const row of db.prepare(`SELECT o.id, name, phone, address, method, items, total, createdAt, status, paid,
    a.hash FROM orders o LEFT JOIN cml_ack a ON a.id=o.id ORDER BY o.id`).iterate()) {
    const { hash, ...order } = row
    if (migrated && migrated.get(order.id)) continue
    order.items = JSON.parse(row.items)
    const detail = commerce?.detail(order.id)
    order.delivery = detail?.shipping ?? 0
    order.discount = detail?.discount ?? 0
    order.paid = Boolean(row.paid)
    if (crm) {
      data.push(order)
      continue
    }
    const document = documentXml(order, external)
    const signature = digest(document)
    if (session && hash === signature) continue
    data.push(document)
    snapshots.set(row.id, signature)
  }
  if (crm) return JSON.stringify({ currency: 'RUB', amounts: 'kopecks', orders: data })
  if (session) session.pending = snapshots
  return declaration + `<КоммерческаяИнформация ВерсияСхемы="2.03" ДатаФормирования="${new Date().toISOString().slice(0, 19)}">
${data.join('\n')}</КоммерческаяИнформация>`
}

class ExchangeError extends Error {}
function ensure(valid, message = 'Проверьте формат CommerceML.') {
  if (!valid) throw new ExchangeError(message)
}

// Keep XML names out of object keys. Reject DTDs, unbounded depth and ambiguous scalar fields.
function parseXml(SaxesParser, bytes) {
  const parser = new SaxesParser({ xmlns: true })
  const stack = []
  let root
  let nodes = 0
  parser.on('doctype', () => ensure(false))
  parser.on('opentag', tag => {
    ensure(++nodes <= 100000 && stack.length < 40)
    const node = { key: tag.local, text: '', children: [], status: tag.attributes.Статус?.value }
    if (stack.length) stack.at(-1).children.push(node)
    else root = node
    stack.push(node)
  })
  function addText(text) {
    if (stack.length) stack.at(-1).text += text
  }
  parser.on('text', addText)
  parser.on('cdata', addText)
  parser.on('closetag', () => stack.pop())
  parser.write(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).close()
  ensure(root?.key === 'КоммерческаяИнформация')
  return root
}

const list = (node, key) => node?.children.filter(n => n.key === key) ?? []
function one(node, key) {
  const matches = list(node, key)
  ensure(matches.length <= 1)
  return matches[0]
}
function field(node, key, max = 128, required = true) {
  const element = one(node, key)
  const value = element?.text.trim() ?? ''
  ensure(!element?.children.length && value.length <= max && (value || !required), 'Проверьте поле «' + key + '».')
  return value
}

function number(value, scale, max) {
  ensure(/^\d{1,10}(?:[.,]\d{1,8})?$/.test(value))
  const [whole, fraction = ''] = value.split(/[.,]/)
  ensure(!/[1-9]/.test(fraction.slice(scale)), 'Недопустимая точность цены или остатка.')
  const amount = Number(whole + fraction.padEnd(scale, '0').slice(0, scale))
  ensure(amount <= max)
  return amount
}

function catalog(db, root) {
  const groups = new Map()
  function readGroups(node) {
    for (const group of list(one(node, 'Группы'), 'Группа')) {
      groups.set(field(group, 'Ид'), field(group, 'Наименование', 80))
      readGroups(group)
    }
  }
  readGroups(one(root, 'Классификатор'))
  const products = list(one(one(root, 'Каталог'), 'Товары'), 'Товар')
  const offers = list(one(one(root, 'ПакетПредложений'), 'Предложения'), 'Предложение')
  ensure(products.length || offers.length, 'В файле нет товаров и предложений.')
  const save = db.prepare(`INSERT INTO cml_products(code, name, description, category) VALUES(?,?,?,?)
    ON CONFLICT(code) DO UPDATE SET name=excluded.name, description=excluded.description, category=excluded.category`)
  const lookup = db.prepare('SELECT * FROM cml_products WHERE code=?')
  const seen = new Set()
  for (const row of products) {
    const code = field(row, 'Ид')
    ensure(!seen.has(code))
    seen.add(code)
    if (row.status === 'Удален' || field(row, 'ПометкаУдаления', 10, false) === 'true') {
      db.prepare('UPDATE products SET active=0, version=version+1 WHERE id=?').run(lookup.get(code)?.product ?? null)
      db.prepare('UPDATE cml_products SET removed=1 WHERE code=?').run(code)
      continue
    }
    const group = field(one(row, 'Группы'), 'Ид', 128, false)
    const name = field(row, 'Наименование', 120)
    const description = field(row, 'Описание', 4000, false)
    const category = groups.get(group) ?? lookup.get(code)?.category ?? ''
    save.run(code, name, description, category)
    db.prepare('UPDATE cml_products SET removed=2 WHERE code=? AND removed=1').run(code)
    db.prepare(`UPDATE products SET name=?, description=?, category=?, version=version+1
      WHERE id=? AND (name<>? OR description<>? OR category<>?)`)
      .run(name, description, category, lookup.get(code).product, name, description, category)
  }
  seen.clear()
  for (const offer of offers) {
    const code = field(offer, 'Ид')
    ensure(!seen.has(code))
    seen.add(code)
    const item = lookup.get(code)
    ensure(item && item.removed !== 1, 'Сначала загрузите каталог с теми же идентификаторами товаров.')
    const rate = one(one(offer, 'Цены'), 'Цена')
    const count = field(offer, 'Количество', 24, false)
    ensure(rate || count)
    if (rate) ensure(['RUB', 'RUR', 'руб', 'руб.', '643'].includes(field(rate, 'Валюта')), 'Цена должна быть в рублях.')
    const price = rate ? number(field(rate, 'ЦенаЗаЕдиницу'), 2, 1_000_000_000) : null
    const stock = count ? number(count, 0, 1_000_000) : null
    ensure(price !== 0, 'Укажите положительную цену.')
    if (item.product) {
      // An unchanged ERP balance must not undo a sale or cancellation since the previous snapshot.
      const nextStock = stock === item.lastStock ? null : stock
      const nextPrice = price === item.lastPrice ? null : price
      if (nextStock === null && nextPrice === null && item.removed !== 2) continue
      db.prepare(`UPDATE products SET price=COALESCE(?, price), stock=COALESCE(?, stock),
        version=version+1, active=CASE WHEN ? THEN 1 ELSE active END WHERE id=?`)
        .run(nextPrice, nextStock, Number(item.removed === 2), item.product)
    } else {
      ensure(price, 'Для нового товара нужна цена.')
      const result = db.prepare('INSERT INTO products(name, description, category, price, stock) VALUES (?,?,?,?,?)')
        .run(item.name, item.description, item.category, price, stock ?? 0)
      db.prepare('UPDATE cml_products SET product=? WHERE code=?').run(result.lastInsertRowid, code)
    }
    db.prepare(`UPDATE cml_products SET removed=0, lastStock=COALESCE(?,lastStock),
      lastPrice=COALESCE(?,lastPrice) WHERE code=?`).run(stock, price, code)
  }
}

function statuses(db, root, updateOrder) {
  const documents = list(root, 'Документ')
  ensure(documents.length)
  for (const doc of documents) {
    const id = field(doc, 'Ид')
    ensure(/^[1-9]\d{0,14}$/.test(id))
    ensure(!db.prepare('SELECT 1 FROM migrated_orders WHERE sale=?').get(Number(id)),
      'Статусы перенесённых заказов ведите в магазине.')
    const props = new Map()
    for (const fieldNode of list(one(doc, 'ЗначенияРеквизитов'), 'ЗначениеРеквизита')) {
      const key = field(fieldNode, 'Наименование')
      ensure(!props.has(key))
      props.set(key, field(fieldNode, 'Значение', 500, false))
    }
    const patch = {}
    if (props.has('Статус заказа')) patch.status = props.get('Статус заказа')
    if (props.has('Заказ оплачен')) {
      ensure(['true', 'false'].includes(props.get('Заказ оплачен')))
      patch.paid = props.get('Заказ оплачен') === 'true'
    }
    if (props.get('Дата оплаты') || props.get('Номер оплаты')) patch.paid = true
    if (props.get('Дата отгрузки') || props.get('Номер отгрузки')) patch.status = 'completed'
    if (props.get('Отменен') === 'true' || field(doc, 'ПометкаУдаления', 10, false) === 'true') patch.status = 'cancelled'
    ensure(Object.keys(patch).length, 'Не распознаны реквизиты заказа.')
    updateOrder(db, Number(id), patch)
  }
}

function authorized(req, expected) {
  const actual = Buffer.from(req.headers.authorization ?? '')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

const stages = { new: 'NEW', processing: 'PREPARATION', completed: 'WON', cancelled: 'LOSE' }
const safeLabel = value => value.replace(/[<>\[\]\x00-\x1f]/g, ' ').trim()

function bitrixRows(order, detail) {
  const rows = []
  let remaining = detail?.discount ?? 0
  function add(name, cents, quantity) {
    if (quantity) rows.push({ productName: safeLabel(name), price: cents / 100, quantity, sort: (rows.length + 1) * 10 })
  }
  for (const line of JSON.parse(order.items)) {
    const { name, price, quantity } = line
    const discount = detail?.byProduct ? detail.byProduct[line.id] ?? 0 : Math.min(remaining, price * quantity)
    remaining -= discount
    const unit = price - Math.floor(discount / quantity)
    const remainder = discount % quantity
    add(name, unit, quantity - remainder)
    add(name, unit - 1, remainder)
  }
  if (detail?.shipping) add(detail.tariff || 'Доставка', detail.shipping, 1)
  ensure(!remaining && rows.reduce((sum, r) => sum + Math.round(r.price * 100) * r.quantity, 0) === order.total,
    'Сумма позиций отличается от суммы заказа.')
  return rows
}

function bitrix(db, commerce, transaction, updateOrder) {
  const { SHOP_BITRIX24_WEBHOOK: hook, SHOP_BITRIX24_SOURCE: source } = process.env
  if (!hook) return null
  if (!/^https:\/\/[a-z0-9-]+\.bitrix24\.(?:ru|com|kz|by|eu)\/rest\/[1-9]\d*\/[A-Za-z0-9_-]{8,128}\/$/.test(hook) ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(source ?? '')) throw new Error('Проверьте SHOP_BITRIX24_WEBHOOK и SHOP_BITRIX24_SOURCE.')
  const portal = new URL(hook).hostname
  const scope = portal + '/' + source
  const pending = new Set()
  db.exec(`CREATE TABLE IF NOT EXISTS bitrix_links (
    scope TEXT NOT NULL, kind INTEGER NOT NULL, external TEXT NOT NULL, remote INTEGER,
    PRIMARY KEY(scope,kind,external)
  ) STRICT`)

  async function rest(method, data) {
    const response = await fetch(hook + 'crm.item.' + method + '.json', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      redirect: 'error', signal: AbortSignal.timeout(12000),
    })
    const body = await response.json()
    if (!response.ok || body.error || !body.result) {
      const error = new ExchangeError('Битрикс24 отклонил запрос. Проверьте права и обязательные поля CRM.')
      error.rejected = Boolean(body.error && response.status < 500)
      throw error
    }
    return body.result
  }

  // Reserve before adding. If the connection drops, recover by external ID, never blindly retry an add.
  async function entity(entityTypeId, originId, fields) {
    const args = [scope, entityTypeId, originId]
    const link = db.prepare('SELECT remote FROM bitrix_links WHERE scope=? AND kind=? AND external=?').get(...args)
    const select = ['id', 'originId', 'originatorId']
    if (entityTypeId === 2) select.push('stageId', 'title', 'categoryId', 'comments')
    const { items } = await rest('list', {
      entityTypeId, select, filter: { '=originId': originId, '=originatorId': source },
    })
    ensure(Array.isArray(items) && items.length <= 1, 'Найдено несколько записей CRM с одним внешним кодом.')
    let item = items[0]
    if (item) {
      ensure(item.originId === originId && item.originatorId === source &&
        (!link?.remote || link.remote === Number(item.id)), 'Проверьте внешние коды в CRM.')
    } else {
      ensure(fields && !link, 'Связанная запись CRM не найдена. Сверьте внешний код и права на чтение.')
      db.prepare('INSERT INTO bitrix_links(scope,kind,external) VALUES(?,?,?)').run(...args)
      try {
        const result = await rest('add', { entityTypeId, fields: { ...fields, originatorId: source, originId } })
        item = result.item
      } catch (error) {
        if (error.rejected) {
          db.prepare('DELETE FROM bitrix_links WHERE scope=? AND kind=? AND external=? AND remote IS NULL').run(...args)
        }
        throw error
      }
    }
    const id = Number(item?.id)
    ensure(Number.isSafeInteger(id) && id > 0, 'Не получен номер записи CRM.')
    db.prepare('INSERT OR REPLACE INTO bitrix_links(scope,kind,external,remote) VALUES(?,?,?,?)').run(...args, id)
    return { ...item, id, created: !items.length }
  }

  async function sync(id, action) {
    ensure(!pending.has(id), 'Обмен по этому заказу уже выполняется.')
    pending.add(id)
    try {
      const read = db.prepare('SELECT id,name,phone,address,method,total,status,paid,items FROM orders WHERE id=?')
      const order = read.get(id)
      ensure(order, 'Заказ не найден.')
      const external = 'order-' + id
      if (action === 'pull') {
        const deal = await entity(2, external)
        const status = Object.keys(stages).find(key => stages[key] === deal.stageId)
        ensure(status && Number(deal.categoryId) === 0, 'Стадия сделки не соответствует статусам магазина.')
        transaction(db, () => {
          const current = read.get(id)
          ensure(current.status === order.status && current.paid === order.paid, 'Заказ изменился. Повторите обмен.')
          updateOrder(db, id, { status })
        })
        return { deal: deal.id, status }
      }
      const productRows = bitrixRows(order, commerce.detail(id))
      const name = safeLabel(order.name)
      const phone = order.phone.replace(/\D/g, '')
      const contact = await entity(3, 'buyer-' + digest(phone + ':' + name.toLowerCase()).slice(0, 32), {
        name, fm: [{ typeId: 'PHONE', valueType: 'WORK', value: order.phone }],
      })
      const title = 'Заказ №' + id + (order.paid ? ' · оплачен' : ' · без оплаты')
      const stageId = stages[order.status]
      const comments = order.method === 'pickup' ? 'Самовывоз' : 'Доставка ' + safeLabel(order.address)
      const deal = await entity(2, external, {
        title, contactId: contact.id, categoryId: 0, stageId, opportunity: order.total / 100, currencyId: 'RUB', comments,
      })
      ensure(deal.created || Number(deal.categoryId) === 0, 'Сделку перенесли в другую воронку.')
      const owner = { ownerType: 'D', ownerId: deal.id }
      const existing = await rest('productrow.list', { filter: { '=ownerType': 'D', '=ownerId': deal.id } })
      ensure(Array.isArray(existing.productRows), 'Не удалось прочитать позиции сделки.')
      if (!existing.productRows.length) {
        const saved = await rest('productrow.set', { ...owner, productRows })
        ensure(saved.productRows?.length === productRows.length, 'Проверьте товарные позиции сделки.')
      }
      if (!deal.created && (deal.stageId !== stageId || deal.title !== title)) {
        await rest('update', { entityTypeId: 2, id: deal.id, fields: { title, stageId } })
      }
      const current = read.get(id)
      const warning = current.address !== order.address || (!deal.created && deal.comments !== comments)
        ? 'Сверьте адрес в магазине и комментарий сделки. Комментарий в CRM сохранён.' : undefined
      return { deal: deal.id, status: order.status, warning }
    } finally {
      pending.delete(id)
    }
  }
  return { portal, sync }
}

export function createExchange({ db, name, token, transaction, updateOrder, exchangeToken, baseUrl, commerce,
  crmToken = process.env.SHOP_CRM_TOKEN }) {
  const owner = Buffer.from('Bearer ' + token)
  const origin = URL.parse(baseUrl)
  if (baseUrl && (!origin || origin.protocol !== 'https:' || origin.username || origin.password ||
    origin.pathname !== '/' || origin.search || origin.hash)) throw new Error('SHOP_URL должен содержать HTTPS-адрес магазина без пути.')
  if (exchangeToken && (!/^[!-~]{24,256}$/.test(exchangeToken) || token === exchangeToken)) {
    throw new Error('Задайте отдельный SHOP_1C_TOKEN длиной 24–256 символов.')
  }
  if (crmToken && (!/^[!-~]{24,256}$/.test(crmToken) || [token, exchangeToken].includes(crmToken))) {
    throw new Error('Задайте отдельный SHOP_CRM_TOKEN длиной 24–256 символов.')
  }
  const crmReader = crmToken && Buffer.from('Bearer ' + crmToken)
  const basic = Buffer.from('Basic ' + Buffer.from('1c:' + exchangeToken).toString('base64'))
  db.exec(`
    CREATE TABLE IF NOT EXISTS cml_products (
      code TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL,
      product INTEGER UNIQUE REFERENCES products(id), removed INTEGER NOT NULL DEFAULT 0,
      lastStock INTEGER, lastPrice INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cml_ack (id INTEGER PRIMARY KEY REFERENCES orders(id), hash TEXT NOT NULL) STRICT;
  `)
  const sessions = new Map()
  const b24 = bitrix(db, commerce, transaction, updateOrder)

  async function protocol(req, res, params) {
    const type = params.get('type')
    const mode = params.get('mode')
    ensure(type === 'catalog' || type === 'sale')
    ensure(req.method === (mode === 'file' ? 'POST' : 'GET'), 'Неверный метод.')
    for (const [id, entry] of sessions) if (Date.now() >= entry.until) sessions.delete(id)
    const id = req.headers.cookie?.match(/(?:^|;\s*)SHOP1C=([a-f0-9]{64})(?:;|$)/)?.[1]
    const session = sessions.get(id)
    if (mode === 'checkauth' ? !authorized(req, basic) : !session || session.type !== type) {
      res.statusCode = 401
      res.setHeader('WWW-Authenticate', 'Basic realm="1C"')
      return 'failure\nНужна авторизация.'
    }
    if (mode === 'checkauth') {
      const sid = randomBytes(32).toString('hex')
      if (sessions.size >= 4) sessions.delete(sessions.keys().next().value)
      sessions.set(sid, { type, until: Date.now() + 900000, files: new Map(), size: 0 })
      return 'success\n' + cookie + '\n' + sid + '\n'
    }
    ensure(!session.busy, 'Дождитесь завершения предыдущего запроса.')
    session.busy = true
    try {
      if (mode === 'init') {
        session.files.clear()
        session.size = 0
        return 'zip=no\nfile_limit=' + limit + '\n'
      }
      if (mode === 'query' && type === 'sale') {
        res.setHeader('Content-Type', 'application/xml; charset=utf-8')
        return orders(db, session, false, commerce)
      }
      if (mode === 'success' && type === 'sale') {
        ensure(session.pending)
        const ack = db.prepare('INSERT OR REPLACE INTO cml_ack (id, hash) VALUES (?,?)')
        transaction(db, () => {
          for (const [order, hash] of session.pending) ack.run(order, hash)
        })
        session.pending = undefined
        return 'success'
      }
      const filename = params.get('filename') ?? ''
      ensure(/^[\p{L}\d_-][\p{L}\d_.-]{0,120}\.xml$/iu.test(filename), 'Ожидается имя XML-файла.')
      const file = session.files.get(filename) ?? { chunks: [] }
      if (mode === 'file') {
        ensure(session.files.size < 40 || session.files.has(filename))
        let length = 0
        const parts = []
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          length += chunk.length
          ensure(length <= limit && session.size + length <= 8 * limit, 'Превышен размер файла.')
          parts.push(chunk)
        }
        ensure(length && file.chunks.length < 1024)
        file.chunks.push(Buffer.concat(parts))
        session.size += length
        session.files.set(filename, file)
        if (type === 'catalog') return 'success'
      } else ensure(mode === 'import' && type === 'catalog' && file.chunks.length)

      const bytes = Buffer.concat(file.chunks)
      // The sale protocol has no import call. A split document is complete at the root closing tag.
      if (type === 'sale' && !/<\/(?:[\w.-]+:)?КоммерческаяИнформация\s*>/.test(bytes.toString())) {
        ensure(file.chunks.at(-1).length === limit, 'Незавершённый XML.')
        return 'success'
      }
      session.files.delete(filename)
      session.size -= bytes.length
      const { SaxesParser } = await import('saxes')
      const root = parseXml(SaxesParser, bytes)
      ensure(sessions.get(id) === session && session.until > Date.now())
      transaction(db, () => {
        if (type === 'sale') return statuses(db, root, updateOrder)
        catalog(db, root)
      })
      return 'success'
    } finally {
      session.busy = false
    }
  }

  return async (req, res, { pathname, searchParams }) => {
    const match = /^\/api\/bitrix24(?:\/(push|pull)\/([1-9]\d{0,14}))?$/.exec(pathname)
    if (match) {
      if (!authorized(req, owner)) {
        res.statusCode = 401
        res.end(JSON.stringify({ error: 'Нужен ключ владельца.' }))
      } else if (!match[1] && req.method === 'GET') {
        res.end(JSON.stringify({ portal: b24?.portal ?? null }))
      } else if (match[1] && req.method === 'POST' && b24) {
        try {
          res.end(JSON.stringify(await b24.sync(Number(match[2]), match[1])))
        } catch (error) {
          res.statusCode = 409
          const message = error instanceof ExchangeError || error.name === 'RequestError'
            ? error.message : 'Обмен не завершён. Сверьте сделку и статус заказа.'
          res.end(JSON.stringify({ error: message }))
        }
      } else {
        res.statusCode = b24 ? 405 : 404
        res.end(JSON.stringify({ error: 'Обмен недоступен.' }))
      }
    } else if (pathname === '/1c_exchange.php' && exchangeToken) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      try {
        res.end(await protocol(req, res, searchParams))
      } catch (error) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        const reason = error instanceof ExchangeError ? error.message : error.code === 'ERR_MODULE_NOT_FOUND'
          ? 'Установите зависимости сервиса.' : 'Ошибка обработки файла или данных заказа.'
        res.end('failure\n' + reason)
      }
    } else if (pathname === '/market.yml' && origin && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8')
      res.end(yml(db, name, xml(origin.origin)))
    } else if (['/api/orders.xml', '/api/crm.json'].includes(pathname) && req.method === 'GET') {
      const crm = pathname.endsWith('.json')
      if (!authorized(req, owner) && !(crm && crmReader && authorized(req, crmReader))) {
        res.statusCode = 401
        res.end(JSON.stringify({ error: 'Нужен ключ владельца.' }))
      } else {
        res.setHeader('Content-Type', (crm ? 'application/json' : 'application/xml') + '; charset=utf-8')
        res.setHeader('Content-Disposition', 'attachment; filename="' + pathname.slice(5) + '"')
        res.end(orders(db, null, crm, commerce))
      }
    } else return false
    return true
  }
}
