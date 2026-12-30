import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { SaxesParser } from 'saxes'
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

async function fixture(t) {
  const previous = { ...process.env }
  process.env.SHOP_URL = 'https://example.org'
  process.env.SHOP_1C_TOKEN = key
  process.env.SHOP_CRM_TOKEN = reader
  process.env.SHOP_BITRIX24_WEBHOOK = hook
  process.env.SHOP_BITRIX24_SOURCE = 'store-test'
  const server = createShop({ name: 'Тест & Co', token })
  for (const variable of ['SHOP_URL', 'SHOP_1C_TOKEN', 'SHOP_CRM_TOKEN', 'SHOP_BITRIX24_WEBHOOK', 'SHOP_BITRIX24_SOURCE']) {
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
    assert.match(await call('init'), /^zip=no\nfile_limit=1048576/)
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
