import { resolve } from 'node:path'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { ensure, ExchangeError, limit, filename, jpeg, unpack, completeZip } from './cml-zip.mjs'
import { validator, dimensions31 } from './xsd-host.mjs'
import { decodeXml, parseXml, initializeCatalog, catalog, statuses } from './cml.mjs'

const declaration = '<?xml version="1.0" encoding="UTF-8"?>\n'
const cookie = 'SHOP1C'
const digest = value => createHash('sha256').update(value).digest('hex')
const money = cents => (cents / 100).toFixed(2)

function xml(value) {
  return String(value).toWellFormed().replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

function yml(db, name, origin) {
  const media = db.prepare('SELECT id FROM photos WHERE product=? ORDER BY id')
  const attributes = db.prepare(`SELECT d.parent, a.specs,
      COALESCE(d.article, base.article) AS vendorCode
    FROM cml_products c LEFT JOIN cml_details d USING(code)
    LEFT JOIN cml_details base ON base.code=d.parent
    LEFT JOIN attributes a ON a.product=c.product WHERE c.product=?`)
  const groups = new Map()
  const products = db.prepare(`SELECT id, name, category, price, description, stock, photo IS NOT NULL AS image
    FROM products WHERE active=1 ORDER BY id`).all()
  const categories = new Map()
  const offers = products.map(p => {
    const category = p.category || 'Товары'
    if (!categories.has(category)) categories.set(category, categories.size + 1)
    const meta = attributes.get(p.id)
    if (meta?.parent && !groups.has(meta.parent)) groups.set(meta.parent, p.id)
    const group = meta?.parent ? ' group_id="' + groups.get(meta.parent) + '"' : ''
    const params = (meta?.specs || '').split('\n').map(line => {
      const index = line.indexOf(': ')
      if (index < 1 || line.startsWith('Артикул: ')) return ''
      return `<param name="${xml(line.slice(0,index))}">${xml(line.slice(index + 2))}</param>`
    })
    return `<offer id="${p.id}"${group} available="${p.stock > 0}">
<name>${xml(p.name)}</name><url>${origin}/product/${p.id}</url>
<price>${money(p.price)}</price><currencyId>RUB</currencyId><categoryId>${categories.get(category)}</categoryId>
${p.image ? `<picture>${origin}/photo/${p.id}.jpg</picture>` : ''}
${media.all(p.id).map(photo => `<picture>${origin}/gallery/${photo.id}.jpg</picture>`).join('')}
${meta?.vendorCode ? `<vendorCode>${xml(meta.vendorCode)}</vendorCode>` : ''}
${params.join('')}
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

// The 1C exchange plan's XSD is stricter than the historical XML feed.
// Контрагент is a single xs:choice, so contacts go into document properties.
function planDocument(o, external, dimensions) {
  const date = o.createdAt.slice(0,10)
  const lines = [...o.items]
  if (o.delivery) lines.push({ name:'Доставка заказа', price:o.delivery, quantity:1 })
  return `<Документ>
<Ид>${o.id}</Ид><Номер>${o.id}</Номер><Номер1С/><Дата>${date}</Дата><Дата1С>${date}</Дата1С>
<Время>${o.createdAt.slice(11,19)}</Время><ХозОперация>Заказ товара</ХозОперация>
<Контрагенты><Контрагент><Наименование>${xml(o.name)}</Наименование></Контрагент></Контрагенты>
<Валюта>RUB</Валюта><Курс>1</Курс><Сумма>${money(o.total)}</Сумма><Основание/><Роль>Продавец</Роль>
${o.discount ? `<Скидки><Скидка><Наименование>Скидка</Наименование><Сумма>${money(o.discount)}</Сумма><УчтеноВСумме>true</УчтеноВСумме></Скидка></Скидки>` : ''}
<ЗначенияРеквизитов>${property('Статус заказа',o.status)}${property('Заказ оплачен',o.paid)}
${property('Отменен',o.status==='cancelled')}${property('Способ доставки',o.method)}
${property('Телефон',o.phone)}${o.address ? property('Адрес доставки',o.address) : ''}</ЗначенияРеквизитов>
<Товары>${lines.map(line=>{
    const type = line.id ? 'Товар' : 'Услуга'
    const item = line.id && external.get(line.id)
    const [group,width,length,height] = item?.measures ? JSON.parse(item.measures) : ['',0,0,0]
    const code = line.id ? item?.code ?? 'shop-'+line.id : 'ORDER_DELIVERY'
    return `<Товар><Ид>${xml(code)}</Ид>${item?.article ? '<Артикул>'+xml(item.article)+'</Артикул>' : ''}
<Наименование>${xml(line.name)}</Наименование><БазоваяЕдиница>796</БазоваяЕдиница>
<ЗначенияРеквизитов>${property('ВидНоменклатуры',type)}${property('ТипНоменклатуры',type)}</ЗначенияРеквизитов>
${dimensions ? `<КодГруппыТоваров>${xml(group)}</КодГруппыТоваров><Ширина>${xml(width)}</Ширина><Длина>${xml(length)}</Длина><Высота>${xml(height)}</Высота>` : ''}
<Количество>${line.quantity}</Количество><Цена>${money(line.price)}</Цена><Сумма>${money(line.price*line.quantity)}</Сумма></Товар>`
  }).join('')}</Товары></Документ>`
}

function documentXml(o, external, version) {
  const v3 = version === '3.1'
  const standard = version === '2.10'
  const customer = '<Роль>Покупатель</Роль>'
  const lines = [...o.items]
  if (o.delivery) lines.push({ name: 'Доставка заказа', price: o.delivery, quantity: 1 })
  return `<Документ>
<Ид>${o.id}</Ид>${v3 ? '<ИдСайта>' + o.id + '</ИдСайта>' : ''}<Номер>${o.id}</Номер><Дата>${o.createdAt.slice(0, 10)}</Дата>
<ХозОперация>Заказ товара</ХозОперация><Роль>Продавец</Роль><Валюта>RUB</Валюта><Курс>1</Курс>
<Сумма>${money(o.total)}</Сумма>
<Контрагенты><Контрагент><Ид>buyer-${o.id}</Ид><Наименование>${xml(o.name)}</Наименование>${standard ? '' : customer}
<ПолноеНаименование>${xml(o.name)}</ПолноеНаименование>
${o.address ? `<АдресРегистрации><Представление>${xml(o.address)}</Представление></АдресРегистрации>` : ''}
<Контакты><Контакт><Тип>Телефон рабочий</Тип><Значение>${xml(o.phone)}</Значение></Контакт></Контакты>
${standard ? customer : ''}</Контрагент></Контрагенты><Время>${o.createdAt.slice(11, 19)}</Время>
${o.discount ? `<Скидки><Скидка><Наименование>Скидка</Наименование><Сумма>${money(o.discount)}</Сумма><УчтеноВСумме>true</УчтеноВСумме></Скидка></Скидки>` : ''}
<Товары>${lines.map(line => {
    const type = line.id ? 'Товар' : 'Услуга'
    const item = line.id && external.get(line.id)
    const id = line.id ? item?.code ?? 'shop-' + line.id : 'ORDER_DELIVERY'
    const fields = `<ЗначенияРеквизитов>${property('ВидНоменклатуры', type)}${property('ТипНоменклатуры', type)}</ЗначенияРеквизитов>`
    return `<Товар><Ид>${xml(id)}</Ид>${item?.article ? '<Артикул>' + xml(item.article) + '</Артикул>' : ''}<Наименование>${xml(line.name)}</Наименование>
<БазоваяЕдиница Код="796" НаименованиеПолное="Штука" МеждународноеСокращение="PCE">шт</БазоваяЕдиница>${standard ? fields : ''}
<ЦенаЗаЕдиницу>${money(line.price)}</ЦенаЗаЕдиницу><Количество>${line.quantity}</Количество>
<Сумма>${money(line.price * line.quantity)}</Сумма>
${standard ? '' : fields}</Товар>`
  }).join('')}</Товары>
<ЗначенияРеквизитов>${property('Статус заказа', o.status)}${property('Заказ оплачен', o.paid)}
${property('Отменен', o.status === 'cancelled')}${property('Способ доставки', o.method)}</ЗначенияРеквизитов>
</Документ>`
}

// Acknowledge only the exact snapshots sent by this session, even if an order changed in flight.
async function orders(db, session, crm, commerce, version, validate, directory) {
  if (session) session.pending = undefined
  ensure(crm || ['2.03','2.10','3.1'].includes(version), 'Выберите версию 2.03, 2.10 или 3.1.')
  const v3 = version === '3.1'
  const strict = !crm && v3 && directory != null
  const dimensions = strict && dimensions31(directory)
  const external = db.prepare(`SELECT c.code, d.parent, COALESCE(d.article,base.article) AS article, a.specs
    ${dimensions ? ',COALESCE(variantSize.values_json,modelSize.values_json) AS measures' : ''}
    FROM cml_products c LEFT JOIN cml_details d USING(code) LEFT JOIN cml_details base ON base.code=d.parent
    ${dimensions ? 'LEFT JOIN cml_dimensions variantSize ON variantSize.code=c.code LEFT JOIN cml_dimensions modelSize ON modelSize.code=d.parent' : ''}
    LEFT JOIN attributes a ON a.product=c.product WHERE c.product=?`)
  const migrated = session && db.prepare('SELECT 1 FROM migrated_orders WHERE sale=?')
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
      order.items = order.items.map(line => ({
        ...line, ...external.get(line.id), amount: line.price * line.quantity, discount: detail?.byProduct?.[line.id] ?? 0,
      }))
      data.push(order)
      continue
    }
    const body = strict ? planDocument(order,external,dimensions) : documentXml(order, external, version)
    const document = v3 ? '<Контейнер>' + body + '</Контейнер>' : body
    const signature = digest(document)
    if (session && hash === signature) continue
    data.push(document)
    snapshots.set(row.id, signature)
  }
  if (crm) return JSON.stringify({ currency: 'RUB', amounts: 'kopecks', orders: data })
  const ns = version === '2.03' ? '' : ' xmlns="urn:1C.ru:commerceml_' + version[0] + '"'
  const dataXml = declaration + `<КоммерческаяИнформация${ns} ВерсияСхемы="${version}" ДатаФормирования="${new Date().toISOString().slice(0, 19)}">
${data.join('\n')}</КоммерческаяИнформация>`
  await validate([{data:dataXml}])
  if (session) session.pending = JSON.stringify([...snapshots])
  return dataXml
}

function authorized(req, expected) {
  const actual = Buffer.from(req.headers.authorization ?? '')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

const stages = { new: 'NEW', processing: 'PREPARATION', completed: 'WON', cancelled: 'LOSE' }
const safeLabel = value => value.replace(/[<>\[\]\x00-\x1f]/g, ' ').trim()

function bitrixRows(db, order, detail) {
  const rows = []
  let remaining = detail?.discount ?? 0
  function add(name, cents, quantity) {
    if (quantity) rows.push({ productName: safeLabel(name), price: cents / 100, quantity, sort: (rows.length + 1) * 10 })
  }
  const sku = db.prepare('SELECT code FROM cml_products WHERE product=?')
  for (const line of JSON.parse(order.items)) {
    const { price, quantity } = line
    const code = sku.get(line.id)?.code
    const name = code ? line.name + ' · ' + code : line.name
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

function bitrix(db, commerce, transaction, updateOrder, env, table) {
  const { SHOP_BITRIX24_WEBHOOK: hook, SHOP_BITRIX24_SOURCE: source } = env
  if (!hook) return null
  if (!/^https:\/\/[a-z0-9-]+\.bitrix24\.(?:ru|com|kz|by|eu)\/rest\/[1-9]\d*\/[A-Za-z0-9_-]{8,128}\/$/.test(hook) ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(source ?? '')) throw new Error('Проверьте SHOP_BITRIX24_WEBHOOK и SHOP_BITRIX24_SOURCE.')
  const portal = new URL(hook).hostname
  const scope = portal + '/' + source
  db.exec(`CREATE ${table} IF NOT EXISTS bitrix_pending (
    scope TEXT NOT NULL, id INTEGER NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(scope,id)
  ) STRICT`)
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
    const expires = Date.now() + 300000
    transaction(db, () => {
      db.prepare('DELETE FROM bitrix_pending WHERE expires<=?').run(Date.now())
      ensure(db.prepare('INSERT OR IGNORE INTO bitrix_pending VALUES(?,?,?)').run(scope, id, expires).changes,
        'Обмен по этому заказу уже выполняется.')
    })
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
      const productRows = bitrixRows(db, order, commerce.detail(id))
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
      db.prepare('DELETE FROM bitrix_pending WHERE scope=? AND id=? AND expires=?').run(scope, id, expires)
    }
  }
  return { portal, sync }
}

export function createExchange({ db, name, token, transaction, updateOrder, exchangeToken, baseUrl, commerce,
  env = process.env, requestScoped = false, cwd = process.cwd(), crmToken = env.SHOP_CRM_TOKEN }) {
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
  initializeCatalog(db)
  const priceType = env.SHOP_1C_PRICE_TYPE
  const warehouse = env.SHOP_1C_WAREHOUSE
  const directory = env.SHOP_1C_XSD?.trim() ? resolve(cwd, env.SHOP_1C_XSD) : env.SHOP_1C_XSD
  const validate = validator(directory)
  const version = env.SHOP_1C_VERSION ?? (directory != null ? '2.10' : '2.03')
  const table = requestScoped ? 'TABLE' : 'TEMP TABLE'
  const b24 = bitrix(db, commerce, transaction, updateOrder, env, table)
  if (exchangeToken) db.exec(`
    CREATE ${table} IF NOT EXISTS cml_sessions (
      id TEXT PRIMARY KEY, type TEXT NOT NULL, expires INTEGER NOT NULL, busy INTEGER DEFAULT 0, pending TEXT
    ) STRICT;
    CREATE ${table} IF NOT EXISTS cml_chunks (
      session TEXT NOT NULL REFERENCES cml_sessions(id) ON DELETE CASCADE, name TEXT NOT NULL,
      part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(session,name,part)
    ) STRICT;
  `)
  const sessionId = sid => digest(exchangeToken + ':' + sid)

  async function protocol(req, res, params) {
    const type = params.get('type')
    const mode = params.get('mode')
    ensure(type === 'catalog' || type === 'sale')
    ensure(req.method === (mode === 'file' ? 'POST' : 'GET'), 'Неверный метод.')
    const value = req.headers.cookie?.match(/(?:^|;\s*)SHOP1C=([a-f0-9]{64})(?:;|$)/)?.[1]
    const id = value && sessionId(value)
    const session = id && mode !== 'checkauth' && transaction(db, () => {
      const current = db.prepare('SELECT pending,busy FROM cml_sessions WHERE id=? AND type=? AND expires>?')
        .get(id, type, Date.now())
      if (!current) return
      ensure(!current.busy, 'Дождитесь завершения предыдущего запроса.')
      db.prepare('UPDATE cml_sessions SET busy=1 WHERE id=?').run(id)
      return current
    })
    if (mode === 'checkauth' ? !authorized(req, basic) : !session) {
      res.statusCode = 401
      res.setHeader('WWW-Authenticate', 'Basic realm="1C"')
      return 'failure\nНужна авторизация.'
    }
    if (mode === 'checkauth') {
      const sid = randomBytes(32).toString('hex')
      transaction(db, () => {
        const now = Date.now()
        db.prepare('DELETE FROM cml_sessions WHERE expires<=?').run(now)
        db.exec('DELETE FROM cml_sessions WHERE rowid IN (SELECT rowid FROM cml_sessions ORDER BY rowid DESC LIMIT -1 OFFSET 3)')
        db.prepare('INSERT INTO cml_sessions(id,type,expires) VALUES(?,?,?)').run(sessionId(sid), type, now + 900000)
      })
      return 'success\n' + cookie + '\n' + sid + '\n'
    }
    try {
      if (mode === 'init') {
        db.prepare('DELETE FROM cml_chunks WHERE session=?').run(id)
        session.pending = undefined
        return 'zip=yes\nfile_limit=' + limit + '\n'
      }
      if (mode === 'query' && type === 'sale') {
        res.setHeader('Content-Type', 'application/xml; charset=utf-8')
        return await orders(db, session, false, commerce, params.get('version') ?? version, validate, directory)
      }
      if (mode === 'success' && type === 'sale') {
        ensure(session.pending)
        const ack = db.prepare('INSERT OR REPLACE INTO cml_ack (id, hash) VALUES (?,?)')
        transaction(db, () => {
          for (const [order, hash] of JSON.parse(session.pending)) ack.run(order, hash)
        })
        session.pending = undefined
        return 'success'
      }
      if (type === 'catalog' && ['complete', 'success'].includes(mode)) {
        // Missing products are not tombstones. Only an explicit deletion hides an item.
        db.prepare('DELETE FROM cml_chunks WHERE session=?').run(id)
        return 'success'
      }
      const name = filename(params.get('filename') ?? '')
      ensure((type === 'catalog' ? /\.(xml|zip|jpe?g)$/i : /\.(xml|zip)$/i).test(name))
      const files = new Map(db.prepare(`SELECT name, count(*) parts, sum(length(data)) bytes
        FROM cml_chunks WHERE session=? GROUP BY name`).all(id).map(file => [file.name, file]))
      if (mode === 'file') {
        const size = [...files.values()].reduce((sum, file) => sum + file.bytes, 0)
        ensure(files.size < 256 || files.has(name))
        let length = 0
        const parts = []
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          length += chunk.length
          ensure(length <= limit && size + length <= 8 * limit, 'Превышен размер файла.')
          parts.push(chunk)
        }
        const part = files.get(name)?.parts ?? 0
        ensure(length && part < 1024)
        db.prepare('INSERT INTO cml_chunks VALUES(?,?,?,?)').run(id, name, part, Buffer.concat(parts))
        files.set(name, { parts: part + 1 })
        if (type === 'catalog') return 'success'
      } else ensure(mode === 'import' && type === 'catalog')

      // 1С can ask to import the ZIP itself or one of its XML members.
      const selected = files.has(name) ? name : name.replace(/\.xml$/i, '.zip')
      ensure(files.has(selected), 'Передайте файл перед импортом.')
      const read = db.prepare('SELECT data FROM cml_chunks WHERE session=? AND name=? ORDER BY part')
      const chunks = path => read.all(id, path).map(row => row.data)
      const parts = chunks(selected)
      const bytes = Buffer.concat(parts)
      const compressed = /\.zip$/i.test(selected) || bytes.subarray(0, 4).toString('hex') === '504b0304'
      if (type === 'sale' && parts.at(-1).length === limit) {
        const complete = compressed ? completeZip(bytes)
          : /<\/(?:[\w.-]+:)?КоммерческаяИнформация\s*>\s*$/u.test(decodeXml(bytes, true))
        if (!complete) return 'success'
      }
      db.prepare('DELETE FROM cml_chunks WHERE session=? AND name=?').run(id, selected)
      const entries = compressed ? unpack(bytes, 16 * limit) : new Map([[selected, bytes]])
      const images = new Map()
      for (const path of files.keys()) if (/\.jpe?g$/i.test(path)) images.set(path, Buffer.concat(chunks(path)))
      const docs = []
      for (const [path, data] of entries) {
        if (/\.xml$/i.test(path)) {
          ensure(docs.length < 64)
          docs.push({ path, data })
        } else {
          ensure(type === 'catalog' && !images.has(path))
          images.set(path, jpeg(data))
        }
      }
      ensure(docs.length)
      // A ZIP may list prices or balances before the catalog.
      const priority = path => ['import','offers','prices','rests'].findIndex(key => path.split('/').at(-1).toLowerCase().startsWith(key))
      if (type === 'catalog') docs.sort((a, b) => priority(a.path) - priority(b.path))
      await validate(docs)
      const { SaxesParser } = await import('saxes')
      const settings = { priceType, warehouse, uploaded: new Set(), bytesLeft: 64 * limit }
      transaction(db, () => {
        ensure(db.prepare('SELECT 1 FROM cml_sessions WHERE id=? AND expires>?').get(id, Date.now()))
        for (const { path, data } of docs) {
          const root = parseXml(SaxesParser, decodeXml(data))
          if (type === 'sale') statuses(db, root, updateOrder)
          else catalog(db, root, images, path.slice(0, path.lastIndexOf('/') + 1), settings)
        }
      })
      return 'success'
    } finally {
      db.prepare('UPDATE cml_sessions SET busy=0, pending=? WHERE id=?').run(session.pending ?? null, id)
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
        let content
        try {
          content = await orders(db, null, crm, commerce, searchParams.get('version') ?? version, validate, directory)
        } catch (error) {
          if (!(error instanceof ExchangeError)) throw error
          res.statusCode = 422
          res.end(JSON.stringify({error:error.message}))
          return true
        }
        res.setHeader('Content-Type', (crm ? 'application/json' : 'application/xml') + '; charset=utf-8')
        res.setHeader('Content-Disposition', 'attachment; filename="' + pathname.slice(5) + '"')
        res.end(content)
      }
    } else return false
    return true
  }
}
