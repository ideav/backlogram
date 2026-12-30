import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { createShop } from './server.mjs'

const goods = 'IE_XML_ID;IE_NAME;IC_GROUP0;IE_DETAIL_TEXT;CV_PRICE_1;CV_CURRENCY_1;CP_QUANTITY\n' +
  'L-101;"Лампа; ""Север""";Настольные;"Первая\nстрока";2350,50;RUB;8'
const pages = 'IE_CODE;IE_NAME;IE_DETAIL_TEXT\n'
async function start(t) {
  const token = randomUUID()
  const staff = { editor: randomUUID(), warehouse: randomUUID(), manager: randomUUID() }
  const server = createShop({ token, staff })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  return async (data, status = 200, path = 'migration', role = 'owner') => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (role === 'owner' ? token : staff[role]) },
      body: JSON.stringify(data),
    })
    const result = await response.json()
    assert.equal(response.status, status, JSON.stringify(result).slice(0, 250))
    return result
  }
}

test('Only owner can preview or apply. Retry after sale does not restock or change price', async t => {
  const call = await start(t)
  const data = { csv: '\uFEFF' + goods, action: 'preview' }
  for (const role of ['editor','warehouse','manager','guest']) {
    for (const action of ['preview','apply']) await call({ ...data, action }, role === 'guest' ? 401 : 403, 'migration', role)
  }
  const { digest } = await call(data)
  const apply = { ...data, action: 'apply', digest }
  const shop = () => call(undefined, 200, 'shop')
  await call({ ...apply, csv: goods.replace('2350','2500') }, 409)
  assert.deepEqual((await shop()).products, [])
  await call(apply)
  const [product] = (await shop()).products
  assert.equal(product.name, 'Лампа; "Север"')
  assert.equal(product.price, 235050)
  await call({ requestId: randomUUID(), name: 'Тест', phone: '70000000000', method: 'pickup',
    items: [{ id: product.id, quantity: 1, price: product.price }] }, 200, 'orders')
  await call(apply, 409)
  const retry = await call(data)
  assert.equal(retry.items[0].skip, true)
  await call({ ...apply, digest: retry.digest })
  assert.deepEqual((await shop()).products.map(p => p.stock), [7])
  const other = await start(t)
  assert.equal((await other(data)).items[0].skip, false)
})

test('Malformed headers, values, duplicates and row limits fail closed', async t => {
  const call = await start(t)
  for (const csv of [goods.replace('RUB','USD'),goods.replace('2350,50','1.001'),goods + '.1',
    goods.replace('IE_XML_ID','IE_NAME'),goods + '\nL-101;X;;;1;RUB;0',goods + ';',
    pages + Array.from({length:501}, (_,i) => i + ';A;B').join('\n')]) {
    await call({ csv, action: 'preview' }, 400)
  }
})

test('Late page error rolls back, drafts stay private and occupied addresses are skipped', async t => {
  const call = await start(t)
  const csv = pages + 'first;Первая;' + 'я'.repeat(18000)
  const list = async () => (await call(undefined, 200, 'cms')).pages
  await call({ action: 'apply', csv: csv + '\nbad/path;X;Y' }, 400)
  assert.equal((await list()).length, 0)
  const preview = await call({ action: 'preview', csv })
  assert.equal((await list()).length, 0)
  await call({ action: 'apply', csv, digest: preview.digest })
  assert.equal((await list())[0].status, 'draft')
  assert.deepEqual((await call(undefined, 200, 'shop')).pages, [])
  const repeat = await call({ action: 'preview', csv })
  assert.equal(repeat.items[0].skip, true)
})

test('Batch preview accepts 500 Cyrillic pages without persisting drafts', async t => {
  const call = await start(t)
  const csv = pages + Array.from({length:500}, (_,i) => i + ';A;' + 'я'.repeat(1800)).join('\n')
  assert.equal((await call({ csv, action: 'preview' })).items.length, 500)
  assert.deepEqual((await call(undefined, 200, 'cms')).pages, [])
})
