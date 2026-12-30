import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createShop } from './server.mjs'

const token = 'test-only-owner-key-1278'
const product = { name: 'Мёд', description: 'Липовый', price: 9550, stock: 2 }
const item = { id: 1, price: product.price, quantity: 2 }
const order = { requestId: randomUUID(), name: 'Покупатель', phone: '+7 (000) 000-00-00', method: 'pickup', items: [item] }

async function start(t, database) {
  const server = createShop({ token, database })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const url = 'http://127.0.0.1:' + server.address().port
  return async (method, path, data, status = 200, key = '') => {
    const response = await fetch(url + '/api/' + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify(data),
    })
    const result = await response.json()
    assert.ok([status].flat().includes(response.status), method + ' ' + path + ' ' + response.status + ' ' + JSON.stringify(result))
    if (response.status >= 400) assert.ok(result.error)
    if (Array.isArray(status)) return response.status
    return result
  }
}

test('Private operations and files are unavailable to visitors', async t => {
  assert.throws(() => createShop({ token: 'short' }), /SHOP_TOKEN/)
  const request = await start(t)
  for (const [method, path] of [['GET', 'orders'], ['PATCH', 'orders/1'], ['POST', 'products'],
    ['PUT', 'products/1'], ['DELETE', 'products/1'], ['POST', 'pages'], ['DELETE', 'pages/1']]) {
    await request(method, path, undefined, 401, token.replace('1278', '0000'))
  }
  await request('GET', '../data/shop.sqlite', undefined, 404)
  await request('GET', '../server.mjs', undefined, 404)
  await request('GET', 'orders', undefined, 401)
  await request('POST', 'orders', { name: 'a'.repeat(140000) }, 413)
})

test('Pages, unique addresses, case-insensitive Russian search and persistent shop isolation', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'shop-test-'))
  const file = join(dir, 'shop.sqlite')
  const request = await start(t, file)
  const page = { title: 'Контакты', slug: 'contacts', text: 'Наш адрес' }
  await request('POST', 'pages', page, 200, token)
  await request('POST', 'pages', page, 409, token)
  await request('POST', 'pages', { ...page, slug: '../' }, 400, token)
  await request('PUT', 'pages/1', { ...page, title: 'Адрес' }, 200, token)
  await request('POST', 'products', product, 200, token)
  const other = await start(t)
  assert.deepEqual((await other('GET', 'shop')).products, [])
  const second = await start(t, file)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const shop = await second('GET', 'shop?q=ЛИП')
  assert.deepEqual(shop.pages, [{ ...page, id: 1, title: 'Адрес' }])
  assert.deepEqual(shop.products, [{ ...product, id: 1, version: 1, category: '', hasPhoto: 0 }])
  assert.deepEqual((await second('GET', 'shop?q=чай')).products, [])
  await request('DELETE', 'pages/1', undefined, 200, token)
  assert.deepEqual((await second('GET', 'shop')).pages, [])
})

test('Invalid orders roll back all reservations and ignore untrusted totals and statuses', async t => {
  const request = await start(t)
  await request('POST', 'products', { ...product, price: 0.5 }, 400, token)
  await request('POST', 'products', product, 200, token)
  await request('POST', 'products', product, 200, token)
  await request('POST', 'orders', { ...order, method: 'delivery' }, 400)
  for (const [line, status] of [[item, 400], [{ ...item, id: 2, price: 1 }, 409],
    [{ ...item, id: 2, quantity: 3 }, 409], [{ ...item, id: 2, quantity: -1 }, 400]]) {
    await request('POST', 'orders', { ...order, items: [item, line] }, status)
  }
  assert.deepEqual(await request('GET', 'orders', undefined, 200, token), [])
  const result = await request('POST', 'orders', { ...order, method: 'delivery', address: 'Дом 1',
    total: 1, status: 'completed', paid: true })
  assert.deepEqual(result, { id: 1, total: 19100 })
  await request('PUT', 'products/1', { ...product, expectedVersion: 1 }, 409, token)
  await request('PUT', 'products/1', { ...product, expectedVersion: 2, stock: 0, price: 100 }, 200, token)
  await request('DELETE', 'products/1', undefined, 200, token)
  await request('POST', 'orders', { ...order, requestId: randomUUID() }, 409)
  const [stored] = await request('GET', 'orders', undefined, 200, token)
  assert.deepEqual(stored.items, [{ ...item, name: product.name }])
  assert.equal(stored.address, 'Дом 1')
  assert.equal(stored.status, 'new')
  assert.equal(stored.paid, false)
  assert.ok(!(JSON.stringify(await request('GET', 'shop'))).includes(order.phone))
  await request('PATCH', 'orders/1', { status: 'cancelled' }, 200, token)
  assert.equal((await request('GET', 'shop')).products.length, 1)
})

test('Only one buyer gets the last units, cancellation restores once and completion is final', async t => {
  const request = await start(t)
  await request('POST', 'products', product, 200, token)
  const stock = async () => (await request('GET', 'shop')).products[0].stock
  const buy = status => request('POST', 'orders', { ...order, requestId: randomUUID() }, status)
  const results = await Promise.all([buy([200, 409]), buy([200, 409])])
  assert.deepEqual(results.sort(), [200, 409])
  assert.equal(await stock(), 0)
  await request('PATCH', 'orders/1', { status: 'processing', paid: true }, 200, token)
  await request('PATCH', 'orders/1', { paid: 'false' }, 400, token)
  for (let i = 0; i < 2; i++) await request('PATCH', 'orders/1', { status: 'cancelled' }, 200, token)
  await request('PATCH', 'orders/1', { status: 'new' }, 409, token)
  assert.equal(await stock(), 2)
  await request('PUT', 'products/1', { ...product, expectedVersion: 2 }, 409, token)
  const [cancelled] = await request('GET', 'orders', undefined, 200, token)
  assert.equal(cancelled.paid, true)
  assert.equal(cancelled.status, 'cancelled')
  await request('PATCH', 'orders/1', { paid: false }, 200, token)
  await buy()
  await request('PATCH', 'orders/2', { status: 'completed' }, 200, token)
  await request('PATCH', 'orders/2', { status: 'cancelled' }, 409, token)
  assert.equal(await stock(), 0)
})

test('A stale product editor cannot undo a price change even if stock is unchanged', async t => {
  const request = await start(t)
  await request('POST', 'products', product, 200, token)
  const { version } = (await request('GET', 'shop')).products[0]
  await request('PUT', 'products/1', { ...product, price: 500, expectedVersion: version }, 200, token)
  await request('PUT', 'products/1', { ...product, stock: 5, expectedVersion: version }, 409, token)
  assert.deepEqual((await request('GET', 'shop')).products, [{ ...product, id: 1, price: 500, version: version + 1, category: '', hasPhoto: 0 }])
})

test('Retries reuse a receipt only for matching data and never reserve stock twice', async t => {
  const request = await start(t)
  await request('POST', 'products', { ...product, stock: 4 }, 200, token)
  await request('POST', 'orders', { ...order, requestId: undefined }, 400)
  const send = () => request('POST', 'orders', order)
  const [first, retry] = await Promise.all([send(), send()])
  assert.deepEqual(first, { id: 1, total: 19100 })
  assert.deepEqual(retry, first)
  assert.deepEqual(await request('POST', 'receipt', { requestId: order.requestId }), first)
  assert.equal(await request('POST', 'receipt', { requestId: 'unknown' }), null)
  await request('POST', 'orders', { ...order, name: 'Другой' }, 409)
  await request('POST', 'orders', { ...order, items: [{ ...item, quantity: 1 }] }, 409)
  assert.equal((await request('GET', 'shop')).products[0].stock, 2)
  await request('DELETE', 'products/1', undefined, 200, token)
  assert.deepEqual(await send(), first)
  assert.equal((await request('GET', 'orders', undefined, 200, token)).length, 1)
})
