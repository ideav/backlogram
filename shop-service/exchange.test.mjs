import { Readable } from 'node:stream'
import { DatabaseSync } from 'node:sqlite'
import { crc32, deflateRawSync } from 'node:zlib'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { SaxesParser } from 'saxes'
import { fork } from 'node:child_process'
import { attachXsd } from './xsd-host.mjs'
import { createShop } from './server.mjs'

const token = 'owner-synthetic-test-key-1278'
const key = 'exchange-synthetic-test-key-1278'
const basic = 'Basic ' + Buffer.from('1c:' + key).toString('base64')
const owner = { Authorization: 'Bearer ' + token }
const reader = 'read-only-crm-test-key-1278'
const hook = 'https://example-test.bitrix24.ru/rest/1/synthetic_token/'
const xml = content => '<КоммерческаяИнформация ВерсияСхемы="2.03">' + content + '</КоммерческаяИнформация>'
const catalog = xml(`<Классификатор><Группы><Группа><Ид>9</Ид><Наименование>Дом</Наименование></Группа></Группы></Классификатор>
<Каталог><Товары><Товар><Ид>code-a</Ид><Наименование>Чай &amp; мёд</Наименование>
<Группы><Ид>9</Ид></Группы><Описание><![CDATA[<вкусный>]]></Описание></Товар></Товары></Каталог>`)
const offer = `<Предложение><Ид>code-a</Ид><Цены><Цена><ЦенаЗаЕдиницу>15.90</ЦенаЗаЕдиницу>
<Валюта>RUB</Валюта></Цена></Цены><Количество>5.000</Количество></Предложение>`
const priceList = xml('<ПакетПредложений><Предложения>' + offer + '</Предложения></ПакетПредложений>')
const status = (id, value) => `<Документ><Ид>${id}</Ид><ЗначенияРеквизитов><ЗначениеРеквизита>
<Наименование>Статус заказа</Наименование><Значение>${value}</Значение></ЗначениеРеквизита></ЗначенияРеквизитов></Документ>`

test('#1278 — SQLite между запросами 1С сохраняет части, подтверждения и не более четырёх сессий', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'shop-exchange-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const database = join(dir, 'shop.sqlite')
  const env = { SHOP_1C_TOKEN: key, SHOP_1C_VERSION: '2.10' }
  let cookie
  async function call(mode, body, type = 'catalog') {
    const shop = createShop({ requestScoped: true, database, env, token })
    const req = Readable.from(body ? [Buffer.from(body)] : [])
    req.headers = { cookie, authorization: basic }
    req.method = body ? 'POST' : 'GET'
    req.url = '/1c_exchange.php?filename=import.xml&type=' + type + '&mode=' + mode
    const res = { once() {}, setHeader() {}, end(text) { this.body = text } }
    try {
      await shop.handle(req, res)
      if (mode === 'checkauth') cookie = 'SHOP1C=' + res.body.split('\n')[2]
      return res.body
    } finally {
      shop.dispose()
    }
  }
  assert.match(await call('checkauth'), /^success/)
  const first = cookie
  assert.equal(await call('file', catalog.slice(0, 50)), 'success')
  assert.equal(await call('file', catalog.slice(50)), 'success')
  assert.equal(await call('import'), 'success')
  assert.equal(await call('file', priceList), 'success')
  assert.match(await call('checkauth', null, 'sale'), /^success/)
  assert.match(await call('query', null, 'sale'), /ВерсияСхемы="2.10"/)
  assert.equal(await call('success', null, 'sale'), 'success')
  assert.match(await call('success', null, 'sale'), /^failure/)
  for (let i = 0; i < 3; i++) await call('checkauth')
  cookie = first
  assert.match(await call('init'), /^failure/)
  const db = new DatabaseSync(database)
  try {
    assert.equal(db.prepare('SELECT count(*) n FROM cml_sessions').get().n, 4)
    assert.equal(db.prepare('SELECT count(*) n FROM cml_chunks').get().n, 0)
  } finally {
    db.close()
  }
})

async function fixture(t, extra = {}) {
  const previous = { ...process.env }
  Object.assign(process.env, extra)
  process.env.SHOP_URL = 'https://example.org'
  process.env.SHOP_1C_TOKEN = key
  process.env.SHOP_CRM_TOKEN = reader
  process.env.SHOP_BITRIX24_WEBHOOK = hook
  process.env.SHOP_BITRIX24_SOURCE = 'store-test'
  const server = createShop({ name: 'Тест & Co', token })
  for (const variable of [...Object.keys(extra), 'SHOP_URL', 'SHOP_1C_TOKEN', 'SHOP_CRM_TOKEN', 'SHOP_BITRIX24_WEBHOOK', 'SHOP_BITRIX24_SOURCE']) {
    if (previous[variable] === undefined) delete process.env[variable]
    else process.env[variable] = previous[variable]
  }
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const request = (path, options) => fetch('http://127.0.0.1:' + server.address().port + path, options)
  const products = async () => (await (await request('/api/shop')).json()).products
  async function session(type) {
    const endpoint = '/1c_exchange.php?type=' + type + '&mode='
    const auth = await request(endpoint + 'checkauth', { headers: { Authorization: basic } })
    const [result, cookie, id] = (await auth.text()).split('\n')
    assert.equal(result, 'success')
    const headers = { Cookie: cookie + '=' + id }
    const call = async (mode, body) => {
      const response = await request(endpoint + mode, { headers, method: body ? 'POST' : 'GET', body })
      return response.text()
    }
    assert.match(await call('init'), /^zip=yes\nfile_limit=1048576/)
    return call
  }
  const send = await session('catalog')
  const load = async (filename, bytes) => {
    const file = '&filename=' + filename
    assert.equal(await send('file' + file, bytes), 'success')
    return send('import' + file)
  }
  return { request, products, session, send, load }
}

test('Обмен #1278 — разделение полномочий и сеансов, защита XML', async t => {
  const { request, load, send } = await fixture(t)
  for (const path of ['/api/orders.xml', '/api/crm.json']) {
    assert.equal((await request(path)).status, 401)
    assert.equal((await request(path, { headers: { Authorization: basic } })).status, 401)
  }
  const endpoint = '/1c_exchange.php?type=sale&mode='
  const headers = { Authorization: 'Bearer ' + reader }
  assert.equal((await request('/api/crm.json', { headers })).status, 200)
  for (const path of ['/api/orders.xml', '/api/orders', endpoint + 'checkauth']) {
    assert.equal((await request(path, { headers })).status, 401)
  }
  assert.equal((await request(endpoint + 'checkauth', { headers: owner })).status, 401)
  assert.equal((await request(endpoint + 'query', { headers: { Authorization: basic } })).status, 401)
  assert.match(await send('query'), /^failure/)
  assert.match(await send('file&filename=../a.xml', catalog), /^failure/)
  assert.match(await send('file&filename=a.xml', 'A'.repeat(1048577)), /^failure/)
  assert.match(await load('a.xml', '<!DOCTYPE r>' + catalog), /^failure/)
  assert.match(await load('a.xml', catalog.slice(0, -4)), /^failure/)
  assert.match(await load('a.xml', catalog.replace('<Ид>code-a', '<Ид>extra</Ид><Ид>code-a')), /^failure/)
})

test('Обмен #1278 — части файла, откат, копейки, публичный YML', async t => {
  const { request, products, send, load } = await fixture(t)
  const bytes = Buffer.from(catalog)
  const boundary = bytes.indexOf('Чай') + 1
  for (const chunk of [bytes.subarray(0, boundary), bytes.subarray(boundary)]) {
    assert.equal(await send('file&filename=import.xml', chunk), 'success')
  }
  assert.equal(await send('import&filename=import.xml'), 'success')
  assert.deepEqual(await products(), [])
  assert.match(await load('offers.xml', priceList.replace(offer, offer + offer.replace('code-a', 'unknown'))), /^failure/)
  assert.deepEqual(await products(), [])
  assert.equal(await load('offers.xml', priceList), 'success')
  const [product] = await products()
  assert.equal(product.price, 1590)
  assert.equal(product.category, 'Дом')
  assert.equal(product.stock, 5)
  for (const invalid of ['0.001', '-1', '10000001', 'NaN']) {
    assert.match(await load('offers.xml', priceList.replace('15.90', invalid)), /^failure/)
  }
  assert.deepEqual(await products(), [product])
  const feed = await (await request('/market.yml')).text()
  new SaxesParser().write(feed).close()
  assert.match(feed, /Чай &amp; мёд/)
  assert.match(feed, /&lt;вкусный&gt;/)
  assert.match(feed, /https:\/\/example\.org\/product\/1/)
  assert.match(feed, /<price>15\.90<\/price>/)
  assert.equal(await load('import.xml', catalog.replace('<Товар>', '<Товар Статус="Удален">')), 'success')
  assert.doesNotMatch(await (await request('/market.yml')).text(), /<offer /)
  assert.equal(await load('import.xml', catalog), 'success')
  assert.equal(await load('offers.xml', priceList), 'success')
  assert.equal((await products())[0].id, product.id)
})

test('Обмен #1278 — повтор, подтверждение снимка, статусы и отмена заказа', async t => {
  const { request, products, session, load } = await fixture(t)
  assert.equal(await load('import.xml', catalog), 'success')
  assert.equal(await load('offers.xml', priceList), 'success')
  const requestId = randomUUID()
  const order = { requestId, name: 'Тест <А>', phone: '70000000000', method: 'pickup', items: [{ id: 1, price: 1590, quantity: 2 }] }
  const result = await request('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(order) })
  assert.equal(result.status, 200, await result.text())
  assert.equal(await load('offers.xml', priceList), 'success')
  assert.equal(await load('import.xml', catalog.replace('code-a', 'code-b')), 'success')
  const second = offer.replace('code-a', 'code-b')
  const mixed = priceList.replace(offer, offer + second)
  assert.equal(await load('offers.xml', mixed), 'success')
  const changedOther = mixed.replace(second, second.replace('5.000', '7.000'))
  assert.equal(await load('offers.xml', changedOther), 'success')
  assert.deepEqual((await products()).map(p => p.stock), [3, 7])
  assert.equal(await load('offers.xml', changedOther.replace('15.90', '16.05')), 'success')
  assert.equal((await products())[0].price, 1605)
  assert.equal((await products())[0].stock, 3)
  const sale = await session('sale')
  const snapshot = await sale('query')
  new SaxesParser().write(snapshot).close()
  assert.match(snapshot, /<Сумма>31\.80<\/Сумма>/)
  assert.match(snapshot, /<Ид>code-a<\/Ид>/)
  assert.match(snapshot, /Тест &lt;А&gt;/)
  assert.ok(!snapshot.includes(requestId))
  assert.doesNotMatch(await (await request('/market.yml')).text(), /70000000000/)
  const file = 'file&filename=sale.xml'
  assert.match(await sale(file, xml(status(1, 'processing') + status(500, 'completed'))), /^failure/)
  assert.match(await sale('query'), /<Значение>new<\/Значение>/)
  assert.equal(await sale(file, xml(status(1, 'processing'))), 'success')
  assert.equal(await sale('success'), 'success')
  assert.match(await sale('query'), /<Значение>processing<\/Значение>/)
  assert.equal(await sale('success'), 'success')
  assert.doesNotMatch(await sale('query'), /<Документ>/)
  assert.match(await (await request('/api/orders.xml', { headers: owner })).text(), /<Документ>/)
  const crm = await (await request('/api/crm.json', { headers: owner })).json()
  assert.equal(crm.orders[0].total, 3180)
  assert.ok(!JSON.stringify(crm).includes(requestId))
  for (let i = 0; i < 2; i++) assert.equal(await sale(file, xml(status(1, 'cancelled'))), 'success')
  assert.equal((await products())[0].stock, 5)
  assert.match(await sale(file, xml(status(1, 'processing'))), /^failure/)
})

test('Битрикс24 #1278 — внешний код, обрыв ответа, повторная отправка и получение стадии', async t => {
  const original = globalThis.fetch
  const entities = new Map()
  const requests = []
  let rows = []
  let simulateLoss = true
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.startsWith('http://127.0.0.1:')) return original(url, options)
    assert.ok(url.startsWith(hook + 'crm.item.'))
    assert.equal(options.redirect, 'error')
    const method = url.slice((hook + 'crm.item.').length, -5)
    const body = JSON.parse(options.body)
    const { entityTypeId: type, fields, filter } = body
    const found = entities.get(type)
    requests.push({ method, body })
    const ok = result => Response.json({ result })
    if (method === 'list') {
      assert.equal(filter['=originatorId'], 'store-test')
      return ok({ items: found && found.originId === filter['=originId'] ? [found] : [] })
    }
    if (method === 'add') {
      assert.equal(found, undefined)
      const item = { id: 100 + type, ...fields }
      entities.set(type, item)
      if (type === 2 && simulateLoss) {
        simulateLoss = false
        throw new Error('Lost response ' + hook)
      }
      return ok({ item })
    }
    if (method === 'productrow.list') {
      assert.deepEqual(filter, { '=ownerType': 'D', '=ownerId': 102 })
      return ok({ productRows: rows })
    }
    if (method === 'productrow.set') {
      rows = body.productRows
      return ok({ productRows: rows })
    }
    if (method === 'update') {
      assert.equal(body.id, found.id)
      return ok({ item: Object.assign(found, fields) })
    }
    assert.fail('Unexpected request')
  })
  const { request, products, load } = await fixture(t)
  await load('import.xml', catalog)
  await load('offers.xml', priceList)
  const requestId = randomUUID()
  const order = { requestId, name: 'Тест', phone: '70000000000', method: 'pickup', items: [{ id: 1, price: 1590, quantity: 2 }] }
  const headers = { 'Content-Type': 'application/json' }
  assert.equal((await request('/api/orders', { method: 'POST', headers, body: JSON.stringify(order) })).status, 200)
  const api = '/api/bitrix24'
  assert.deepEqual(await (await request(api, { headers: owner })).json(), { portal: 'example-test.bitrix24.ru' })
  const sync = (action, headers = owner) => request(api + '/' + action + '/1', { method: 'POST', headers })
  assert.equal((await sync('push', { Authorization: 'Bearer ' + reader })).status, 401)
  assert.equal(requests.length, 0)
  const first = await sync('push')
  assert.equal(first.status, 409)
  assert.ok(!(await first.text()).includes(hook))
  assert.deepEqual(await (await sync('push')).json(), { status: 'new', deal: 102 })
  assert.equal(entities.get(3).fm[0].value, order.phone)
  assert.equal(entities.get(2).contactId, 103)
  assert.equal(entities.get(2).opportunity, 31.8)
  assert.equal(rows[0].price, 15.9)
  assert.equal(rows[0].quantity, 2)
  assert.ok(!JSON.stringify(requests).includes(requestId))
  await request('/api/orders/1', { method: 'PATCH', headers: { ...headers, ...owner }, body: '{"status":"processing"}' })
  entities.get(2).comments = 'Уточнить адрес доставки у покупателя'
  assert.match((await (await sync('push')).json()).warning, /адрес/)
  assert.equal(entities.get(2).comments, 'Уточнить адрес доставки у покупателя')
  assert.equal(entities.get(2).stageId, 'PREPARATION')
  assert.equal(requests.filter(r => r.method === 'add').length, 2)
  assert.equal(requests.filter(r => r.method === 'productrow.set').length, 1)
  entities.get(2).stageId = 'CUSTOM'
  assert.equal((await sync('pull')).status, 409)
  entities.get(2).stageId = 'LOSE'
  assert.equal((await sync('pull')).status, 200)
  assert.equal((await sync('pull')).status, 200)
  assert.equal((await products())[0].stock, 5)
  entities.get(2).stageId = 'WON'
  assert.equal((await sync('pull')).status, 409)
})

// Build the fixtures in memory so tests don't rely on an archiver or real exports.
function zip(entries) {
  const local = []
  const index = []
  let offset = 0
  for (const [name, content] of entries) {
    const path = Buffer.from(name)
    const bytes = Buffer.from(content)
    const packed = deflateRawSync(bytes)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x800, 6)
    header.writeUInt16LE(8, 8)
    header.writeUInt32LE(crc32(bytes), 14)
    header.writeUInt32LE(packed.length, 18)
    header.writeUInt32LE(bytes.length, 22)
    header.writeUInt16LE(path.length, 26)
    local.push(header, path, packed)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50)
    header.copy(entry, 6, 4)
    entry.writeUInt32LE(offset, 42)
    index.push(entry, path)
    offset += header.length + path.length + packed.length
  }
  const directory = Buffer.concat(index)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, directory, end])
}

const cp1251 = text => Buffer.from([...('<?xml version="1.0" encoding="windows-1251"?>' + text)].map(char => {
  const n = char.charCodeAt(0)
  if (char === 'ё') return 184
  assert.ok(n < 128 || (n >= 1040 && n <= 1103))
  return n < 128 ? n : n - 848
}))
const v3 = body => xml(body).replace('2.03','3.1')
const packet = (body, code = 'code-a#red') => v3(`<ПакетПредложений><Предложения>
<Предложение><Ид>${code}</Ид>${body}</Предложение></Предложения></ПакетПредложений>`)
const rests = packet(`<Остатки><Остаток><Склад><Ид>w1</Ид><Количество>4</Количество></Склад></Остаток>
<Остаток><Склад><Ид>w2</Ид><Количество>7</Количество></Склад></Остаток></Остатки>`)
const price = (id, value) => `<Цена><ИдТипаЦены>${id}</ИдТипаЦены><Валюта>RUB</Валюта><ЦенаЗаЕдиницу>${value}</ЦенаЗаЕдиницу></Цена>`
const prices = packet('<Цены>' + price('retail', '10,99') + '</Цены>')
const variant = packet(`<Артикул>SKU-A</Артикул><ХарактеристикиТовара><ХарактеристикаТовара>
<Наименование>Цвет</Наименование><Значение>Красный</Значение></ХарактеристикаТовара></ХарактеристикиТовара>`)
const cover = Buffer.from('ffd8ff01ffd9', 'hex')
const album = catalog.replace('</Товар>', '<Картинка>img/мёд.jpg</Картинка><Картинка>img/2.jpg</Картинка></Товар>')

test('CommerceML 3 #1278 — ZIP, Windows-1251, варианты, галерея, склады, Маркет и заказ', async t => {
  const { load, products, request, send, session } = await fixture(t)
  for (const width of ['1,5','нет данных','']) {
    const sizes = '<Ширина>'+width+'</Ширина><Длина>2</Длина><Высота>3</Высота>'
    const legacy = catalog.replace('2.03','3.1').replace('</Товар>',sizes+'</Товар>')
    assert.equal(await load('import.xml',legacy),'success')
  }
  const bytes = zip([
    ['prices.xml', prices], ['rests.xml', rests], ['offers.xml', variant],
    ['import.xml', cp1251(album)], ['img/мёд.jpg', cover], ['img/2.jpg', cover],
  ])
  assert.equal(await send('file&filename=import.zip', bytes.subarray(0, 20)), 'success')
  assert.equal(await send('file&filename=import.zip', bytes.subarray(20)), 'success')
  assert.equal(await send('import&filename=import.xml'), 'success')
  const [sku] = await products()
  assert.equal(sku.model, 'code-a')
  assert.match(sku.specs, /Цвет: Красный/)
  assert.equal(sku.price, 1099)
  assert.equal(sku.stock, 11)
  assert.equal(sku.images.length, 1)
  assert.deepEqual(Buffer.from(await (await request('/photo/1.jpg')).arrayBuffer()), cover)
  assert.equal(await load('import.zip', bytes), 'success')
  assert.deepEqual(await products(), [sku])
  const feed = await (await request('/market.yml')).text()
  new SaxesParser().write(feed).close()
  assert.match(feed, /group_id="1"/)
  assert.match(feed, /<vendorCode>SKU-A<\/vendorCode>/)
  assert.match(feed, /<param name="Цвет">Красный<\/param>/)
  assert.match(feed, /gallery\/1.jpg/)
  const order = { requestId: randomUUID(), name: 'Тест', phone: '70000000000', method: 'pickup',
    items: [{ id: sku.id, price: 1099, quantity: 2 }] }
  assert.equal((await request('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(order) })).status, 200)
  assert.equal(await load('rests.xml', rests), 'success')
  assert.equal((await products())[0].stock, 9)
  const { orders } = await (await request('/api/crm.json', { headers: owner })).json()
  assert.equal(orders[0].items[0].code, 'code-a#red')
  assert.equal(orders[0].items[0].amount, 2198)
  const sale = await session('sale')
  assert.match(await sale('query'), /<Ид>code-a#red<\/Ид><Артикул>SKU-A/)
  const sale3 = await sale('query&version=3.1')
  new SaxesParser().write(sale3).close()
  assert.match(sale3, /ВерсияСхемы="3.1"/)
  assert.match(sale3, /<Контейнер><Документ>\s*<Ид>1<\/Ид><ИдСайта>1<\/ИдСайта>/)
  const doc = v3('<Контейнер>' + status(1, 'processing') + '</Контейнер>')
  assert.equal(await sale('file&filename=sale.zip', zip([['sale.xml', cp1251(doc)]])), 'success')
  assert.match(await sale('query'), /<Значение>processing<\/Значение>/)
  assert.equal(await load('import.xml', catalog.replace('<Товар>', '<Товар Статус="Удален">')), 'success')
  assert.deepEqual(await products(), [])
  assert.match(await load('prices.xml', prices), /^failure/)
})

test('CommerceML #1278 — ZIP с ошибкой откатывается, обход путей, размер и CRC проверяются', async t => {
  const { load, products, send } = await fixture(t)
  const corrupt = zip([['import.xml', catalog]])
  corrupt.writeUInt32LE(0, corrupt.readUInt32LE(corrupt.length - 6) + 16)
  const huge = zip([['import.xml', catalog]])
  huge.writeUInt32LE(17 * 1024 * 1024, huge.readUInt32LE(huge.length - 6) + 24)
  for (const data of [corrupt, huge, zip([['../bad.xml', catalog]]), zip([['img/..\\bad.xml', catalog]]),
    zip([['import.xml', catalog], ['import.xml', catalog]]), zip([['import.xml', catalog], ['offers.xml', '<bad>']])]) {
    assert.match(await load('import.zip', data), /^failure/)
  }
  assert.match(await load('offers.xml', priceList), /^failure/)
  assert.deepEqual(await products(), [])
  assert.equal(await send('file&filename=img/мёд.jpg', cover), 'success')
  assert.equal(await send('file&filename=img/2.jpg', cover), 'success')
  assert.equal(await load('import.xml', album), 'success')
  assert.equal(await load('offers.xml', priceList), 'success')
  assert.equal((await products())[0].hasPhoto, 1)
})

test('CommerceML #1278 — остатки до цены, выбранный тип и склад, повтор без переоценки', async t => {
  const { load, products } = await fixture(t, { SHOP_1C_PRICE_TYPE: 'retail', SHOP_1C_WAREHOUSE: 'w2' })
  assert.equal(await load('import.xml', catalog), 'success')
  assert.equal(await load('rests.xml', rests), 'success')
  assert.deepEqual(await products(), [])
  assert.equal(await load('prices.xml', prices.replace('<Цены>', '<Цены>' + price('bulk', '5.50'))), 'success')
  const [sku] = await products()
  assert.equal(sku.stock, 7)
  assert.equal(sku.price, 1099)
  assert.equal(await load('prices.xml', prices.replace('retail','bulk').replace('10,99','7.00')), 'success')
  assert.deepEqual(await products(), [sku])
  assert.equal(await load('rests.xml', packet('<Склад ИдСклада="w2" КоличествоНаСкладе="0"/>')), 'success')
  assert.equal((await products())[0].stock, 0)
})

test('CommerceML #1278 — обновление остатка хранит локальную карточку и связь по ИдТовара', async t => {
  const { load, products, request } = await fixture(t)
  assert.equal(await load('import.xml', catalog), 'success')
  assert.equal(await load('offers.xml', packet('<ИдТовара>code-a</ИдТовара><Наименование>SKU</Наименование>', 'sku-12')), 'success')
  assert.equal(await load('prices.xml', prices.replace('code-a#red', 'sku-12')), 'success')
  const [item] = await products()
  const body = JSON.stringify({ ...item, expectedVersion: item.version, name: 'Магазин', specs: 'Чай', stock: 2 })
  const response = await request('/api/products/1', { method: 'PUT', headers: { ...owner, 'Content-Type': 'application/json' }, body })
  assert.equal(response.status, 200, await response.text())
  assert.equal(await load('rests.xml', rests.replace('code-a#red', 'sku-12')), 'success')
  const [updated] = await products()
  assert.equal(updated.stock, 11)
  assert.equal(updated.name, 'Магазин')
  assert.equal(updated.specs, 'Чай')
})

for (const scenario of ['удалён вариант', 'восстановлена модель', 'восстановлен товар']) {
  for (const source of ['цена другого типа', 'другой склад']) {
    test(`CommerceML #1278 — ${scenario}, ${source} не публикует карточку`, async t => {
      const { load, products } = await fixture(t, { SHOP_1C_PRICE_TYPE: 'retail', SHOP_1C_WAREHOUSE: 'w2' })
      const code = scenario === 'восстановлен товар' ? 'code-a' : 'code-a#red'
      const balance = warehouse => `<Склад ИдСклада="${warehouse}" КоличествоНаСкладе="2"/>`
      const rates = type => '<Цены>' + price(type, '10.99') + '</Цены>'
      const offer = packet(rates('retail') + balance('w2'), code)
      assert.equal(await load('import.xml', catalog), 'success')
      assert.equal(await load('offers.xml', offer), 'success')
      const [before] = await products()
      assert.equal(before.stock, 2)
      if (scenario === 'удалён вариант') {
        assert.equal(await load('offers.xml', packet('', code).replace('<Предложение>', '<Предложение Статус="Удален">')), 'success')
      } else {
        assert.equal(await load('import.xml', catalog.replace('<Товар>', '<Товар Статус="Удален">')), 'success')
        assert.equal(await load('import.xml', catalog), 'success')
      }
      assert.deepEqual(await products(), [])
      const ignored = source === 'другой склад' ? balance('w1') : rates('bulk')
      assert.equal(await load('offers.xml', packet(ignored, code)), 'success')
      assert.deepEqual(await products(), [])
      assert.equal(await load('offers.xml', offer), 'success')
      const [after] = await products()
      assert.equal(after.id, before.id)
      assert.equal(after.stock, 2)
      assert.equal(after.price, 1099)
    })
  }
}

test('CommerceML #1278 — проверка локальных XSD, частичный архив, блокировка внешних ссылок',async t=>{
  const root = mkdtempSync(join(tmpdir(),'shop-xsd-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const folder = join(root,'schemas')
  mkdirSync(folder)
  const {load,products,session,request} = await fixture(t,{SHOP_1C_XSD:folder,SHOP_1C_VERSION:'2.03'})
  const sale = await session('sale')
  assert.match(await sale('query'), /^failure\n.*XSD/)
  assert.match(await sale('success'), /^failure/)
  assert.equal((await request('/api/orders.xml',{headers:owner})).status,422)
  assert.equal((await request('/api/crm.json',{headers:owner})).status,200)
  const wrapper = file=>`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:include schemaLocation="${file}"/></xs:schema>`
  const definition = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <xs:element name="КоммерческаяИнформация">
      <xs:complexType><xs:sequence>
        <xs:element name="Классификатор" minOccurs="0"/>
        <xs:choice minOccurs="0">
          <xs:element name="Каталог"/>
          <xs:element name="ПакетПредложений"/>
        </xs:choice>
      </xs:sequence>
      <xs:attribute name="ВерсияСхемы" use="required" fixed="2.03"/>
      <xs:attribute name="ДатаФормирования" type="xs:dateTime"/></xs:complexType>
    </xs:element></xs:schema>`
  const schema = join(folder,'2.03.xsd')
  writeFileSync(join(root,'outside.xsd'),definition)
  writeFileSync(join(folder,'types.xsd'),definition)
  for (const source of ['../outside.xsd','https://example.invalid/types.xsd']) {
    writeFileSync(schema,wrapper(source))
    assert.match(await load('import.xml',catalog), /^failure\n.*XSD/)
  }
  writeFileSync(schema,wrapper('types.xsd'))
  // A permission-restricted worker delegates only validation to the supervisor.
  const script = join(root,'worker.mjs')
  writeFileSync(script,`import {validator} from '${new URL('./xsd-host.mjs',import.meta.url).href}'
    await validator('schemas')([{data:${JSON.stringify(catalog)}}])
    process.disconnect()`)
  const worker = fork(script,[],{cwd:root,windowsHide:true,
    execArgv:['--permission','--allow-fs-read='+root,'--allow-fs-read='+import.meta.dirname]})
  attachXsd(worker,root)
  const [code] = await once(worker,'exit')
  assert.equal(code,0)
  assert.match(await sale('query'), /ВерсияСхемы="2.03"/)
  assert.match(await sale('query&version=3.1'), /^failure\n.*XSD/)
  assert.match(await sale('success'), /^failure/)
  const three = definition.replace('<xs:schema ', '<xs:schema targetNamespace="urn:1C.ru:commerceml_3" elementFormDefault="qualified" ')
    .replace('2.03','3.1').replace('Классификатор','Контейнер')
  writeFileSync(join(folder,'3.1.xsd'),three)
  assert.match(await sale('query&version=3.1'), /xmlns="urn:1C.ru:commerceml_3"/)
  assert.match(await load('import.xml',catalog.replace('2.03','3.1')), /XSD/)
  const wrong = priceList.replace('<ПакетПредложений>', '<Неизвестно/><ПакетПредложений>')
  assert.match(await load('import.zip',zip([['import.xml',catalog],['offers.xml',wrong]])), /XSD.*№2/)
  assert.match(await load('offers.xml',priceList), /^failure/)
  assert.deepEqual(await products(),[])
  assert.match(await load('import.xml','<!DOCTYPE r>'+catalog), /^failure\n.*XSD/)
  assert.match(await load('import.xml',catalog.replace('2.03','../other')), /^failure\n.*XSD/)
  assert.equal(await load('import.xml',cp1251(catalog)),'success')
  assert.equal(await load('offers.xml',priceList),'success')
  assert.equal((await products())[0].stock,5)
})

test('CommerceML #1278 — официальный XSD 2.10, каталог, цены, документы и подтверждение',
  {skip:!process.env.TEST_CML_210_DIR && 'Укажите TEST_CML_210_DIR с официальной схемой 2.10.xsd'},async t=>{
  const {load,products,session,request} = await fixture(t,{SHOP_1C_XSD:process.env.TEST_CML_210_DIR})
  const xml210 = body=>`<КоммерческаяИнформация xmlns="urn:1C.ru:commerceml_2" ВерсияСхемы="2.10"
    ДатаФормирования="2026-12-30T11:22:33">${body}</КоммерческаяИнформация>`
  const seller = '<Владелец><ПолноеНаименование>Тест</ПолноеНаименование></Владелец>'
  const item = '<Ид>code-a</Ид><Наименование>Лампа</Наименование><БазоваяЕдиница Код="796">шт</БазоваяЕдиница>'
  const goods = xml210(`<Каталог><Ид>main</Ид><Наименование>Товары</Наименование>${seller}
    <Товары><Товар>${item}</Товар></Товары></Каталог>`)
  const offers = xml210(`<ПакетПредложений><Наименование>Все</Наименование><ИдКаталога>main</ИдКаталога>${seller}
    <ТипыЦен><ТипЦены><Ид>retail</Ид><Валюта>RUB</Валюта></ТипЦены></ТипыЦен>
    <Предложения><Предложение>${item}<Цены><Цена><ИдТипаЦены>retail</ИдТипаЦены>
    <ЦенаЗаЕдиницу>15.90</ЦенаЗаЕдиницу></Цена></Цены><Количество>7</Количество>
    </Предложение></Предложения></ПакетПредложений>`)
  assert.match(await load('import.xml',goods.replace(seller,'')),/XSD/)
  assert.equal(await load('import.zip',zip([['import.xml',goods],['offers.xml',offers]])),'success')
  assert.equal((await products())[0].price,1590)
  const order = {requestId:randomUUID(),name:'Покупатель',phone:'70000000000',method:'delivery',address:'Адрес',
    items:[{id:1,price:1590,quantity:3}]}
  const response = await request('/api/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(order)})
  assert.equal(response.status,200,await response.text())
  const sale = await session('sale')
  const snapshot = await sale('query')
  assert.match(snapshot,/ВерсияСхемы="2.10"/)
  assert.match(snapshot,/<АдресРегистрации>.*Адрес.*<\/АдресРегистрации>/)
  assert.equal(await sale('success'),'success')
  assert.doesNotMatch(await sale('query'),/failure|<Документ>/)
  const changed = snapshot.replace('>new<','>processing<')
  assert.match(await sale('file&filename=sale.xml',changed.replace('>RUB<','>ABCDEF<')), /XSD/)
  assert.doesNotMatch(await sale('query'),/failure|<Документ>/)
  assert.equal(await sale('file&filename=sale.xml',changed),'success')
  assert.match(await sale('query'),/>processing</)
})

for (const env of ['TEST_CML_31_DIR','TEST_CML_31_BASIC_DIR']) test('CommerceML #1278 — макет 3.1, каталог и заказ '+env,
  {skip:!process.env[env] && 'Укажите '+env+' с макетом 3.1.xsd'},async t=>{
  const folder = mkdtempSync(join(tmpdir(),'xsd-31-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  const source = readFileSync(join(process.env[env],'3.1.xsd'),'utf8').replace(/^\uFEFF/,'')
  writeFileSync(join(folder,'3.1.xsd'),'\uFEFF'+source.replace(/\r?\n/g,'\n'))
  const {load,products,session,request} = await fixture(t,{SHOP_1C_XSD:folder,SHOP_1C_VERSION:'3.1'})
  const envelope = body=>`<КоммерческаяИнформация xmlns="urn:1C.ru:commerceml_3" ВерсияСхемы="3.1"
    ДатаФормирования="2026-12-30T11:22:33">${body}</КоммерческаяИнформация>`
  const owner = '<Владелец><Наименование>Тест</Наименование></Владелец>'
  const units = '<БазоваяЕдиница>796</БазоваяЕдиница>'
  const size = env==='TEST_CML_31_BASIC_DIR' ? '' : '<КодГруппыТоваров>A&amp;B</КодГруппыТоваров><Ширина>1.125</Ширина><Длина>2</Длина><Высота>3</Высота>'
  const goods = envelope(`<Каталог><Ид>main</Ид><Наименование>Каталог</Наименование>${owner}
    <Товары><Товар><Ид>code-a</Ид><Наименование>Лампа</Наименование>${units}${size}</Товар></Товары></Каталог>`)
  const offers = envelope(`<ПакетПредложений><Наименование>Все</Наименование><ИдКаталога>main</ИдКаталога>${owner}
    <Предложения><Предложение><Ид>code-a</Ид><Цены><Цена><ИдТипаЦены>retail</ИдТипаЦены>
    <ИдЕдиницыИзмерения>796</ИдЕдиницыИзмерения><ЦенаЗаЕдиницу>15.90</ЦенаЗаЕдиницу><Валюта>RUB</Валюта></Цена></Цены>
    <Остатки><Остаток><Склад><Ид>main</Ид><Наименование>Основной</Наименование></Склад><Количество>7</Количество></Остаток></Остатки>
    ${size}</Предложение></Предложения></ПакетПредложений>`)
  assert.match(await load('import.xml',goods.replace(units,'')), /XSD/)
  assert.equal(await load('import.zip',zip([['import.xml',goods],['offers.xml',offers]])),'success')
  const [item] = await products()
  assert.equal(item.price,1590)
  assert.equal(item.stock,7)
  const config = {version:1,cash:true,card:false,invoice:false,online:false,
    tariffs:[{name:'Курьер',fee:100,freeFrom:0}],
    discounts:[{code:'',percent:10,fixed:0,limit:0,until:'',minimum:0}]}
  const saved = await request('/api/manage-commerce/settings',{method:'PUT',headers:{Authorization:'Bearer '+token,
    'Content-Type':'application/json'},body:JSON.stringify(config)})
  assert.equal(saved.status,200,await saved.text())
  const order = {requestId:randomUUID(),name:'Покупатель',phone:'70000000000',method:'delivery',address:'Лесная 42',
    payment:'cash',commerceVersion:2,expectedTotal:4393,
    items:[{id:1,price:1590,quantity:3}]}
  const response = await request('/api/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(order)})
  assert.equal(response.status,200,await response.text())
  const sale = await session('sale')
  const snapshot = await sale('query')
  assert.match(snapshot,/ВерсияСхемы="3.1"/)
  assert.match(snapshot,/<Количество>3<\/Количество><Цена>15.90<\/Цена>/)
  assert.match(snapshot,/70000000000/)
  assert.match(snapshot,/Лесная 42/)
  if (size) assert.ok(snapshot.includes(size))
  else assert.doesNotMatch(snapshot,/<Ширина>/)
  assert.match(snapshot,/<Сумма>43\.93<\/Сумма>/)
  assert.match(snapshot,/<Скидки>.*<Сумма>4\.77<\/Сумма>/)
  assert.match(snapshot,/ORDER_DELIVERY/)
  assert.equal(await sale('success'),'success')
  assert.doesNotMatch(await sale('query'),/failure|<Документ>/)
  const changed = snapshot.replace('>new<','>processing<')
  assert.match(await sale('file&filename=sale.xml',changed.replace('<Номер1С/>','')), /XSD/)
  assert.doesNotMatch(await sale('query'),/failure|<Документ>/)
  assert.equal(await sale('file&filename=sale.xml',changed),'success')
  assert.match(await sale('query'),/>processing</)
})

test('CommerceML #1278 — склад в атрибуте остатка, неоднозначное количество отклоняется',async t=>{
  const {load,products} = await fixture(t,{SHOP_1C_WAREHOUSE:'main'})
  assert.equal(await load('import.xml',catalog),'success')
  assert.equal(await load('prices.xml',prices),'success')
  const body = packet('<Остатки><Остаток ИдСклада="main"><Количество>7</Количество></Остаток></Остатки>')
  assert.equal(await load('rests.xml',body),'success')
  assert.equal((await products())[0].stock,7)
  assert.match(await load('rests.xml',body.replace('ИдСклада','КоличествоНаСкладе="4" ИдСклада')),/^failure/)
  assert.equal((await products())[0].stock,7)
})
