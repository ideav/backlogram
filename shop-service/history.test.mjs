import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serveOnce } from './on-demand.mjs'
import { createShop } from './server.mjs'

const catalog = 'IE_XML_ID;IE_NAME;CV_PRICE_1;CV_CURRENCY_1;CP_QUANTITY\nK1;Книга;100;RUB;5'
const customer = { id: '21', name: 'Покупатель', email: 'reader@example.org', phone: '70000000000' }
const order = { id: '53', buyer: 21, address: 'Пункт выдачи', createdAt: '2026-04-05T12:34:56+03:00',
  status: 'processing', paid: true, total: 20200, delivery: 200, items: [{ code: 'K1', name: 'Книга', quantity: 2, price: 10000 }] }
const source = { catalog, buyers: [customer], orders: [order] }
const token = randomUUID()
const manager = randomUUID()

async function fixture(t, scoped = false) {
  const options = { token, staff: { manager } }
  if (scoped) {
    const dir = mkdtempSync(join(tmpdir(), 'history-'))
    options.database = join(dir, 'shop.db')
    t.after(() => rmSync(dir, { recursive: true, force: true }))
  }
  const server = scoped ? createServer((req, res) => serveOnce(options, req, res)) : createShop(options)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  async function request(path, data, status = 200, owner = token, buyer = '', method = data ? 'POST' : 'GET') {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path,
      { method, headers: { Authorization: 'Bearer ' + owner, 'Content-Type': 'application/json', 'X-Buyer': buyer },
        body: JSON.stringify(data) })
    const result = await response.json()
    assert.equal(response.status, status, path + ' ' + JSON.stringify(result).slice(0, 300))
    return result
  }
  async function transfer(bundle, status = 200) {
    const payload = { action: 'preview', bundle: { format: 'integram-shop-1', ...bundle } }
    const preview = await request('transfer', payload, status)
    if (status !== 200) return
    assert(!JSON.stringify(preview).includes(customer.email))
    return request('transfer', { ...payload, action: 'apply', digest: preview.digest })
  }
  return { request, transfer }
}

test('One-time invitation survives reopening the hosted shop between requests', async t => {
  const { request, transfer } = await fixture(t, true)
  await transfer(source)
  const { buyers } = await request('history/list')
  const { token: activation } = await request('history/invite', { buyer: buyers[0].buyer })
  const credentials = { login: 'reader', password: randomUUID(), activation }
  const result = await request('account/register', credentials)
  assert.deepEqual((await request('account/orders', undefined, 200, '', result.token)).map(o => o.id), [1])
  await request('account/register', { ...credentials, login: 'again' }, 403)
})

test('Transferred orders use available stock as-is and release an open reservation only once', async t => {
  const { request, transfer } = await fixture(t)
  await transfer(source)
  assert.deepEqual((await request('shop')).products.map(p => p.stock), [5])
  const [sale] = await request('orders')
  assert.equal(sale.commerce.shipping, 200)
  assert.equal(sale.commerce.payment, 'imported')
  assert.equal(sale.paid, true)
  assert.equal(sale.total, 20200)
  assert.equal(sale.items[0].id, 1)
  assert.equal(sale.createdAt, '2026-04-05T09:34:56.000Z')
  assert.deepEqual((await request('clients/list')).queue, [])
  const cancel = () => request('orders/1', { status: 'cancelled' }, 200, token, '', 'PATCH')
  await cancel()
  await cancel()
  await transfer(source)
  assert.equal((await request('orders')).length, 1)
  assert.equal((await request('orders'))[0].status, 'cancelled')
  assert.deepEqual((await request('shop')).products.map(p => p.stock), [7])
  await transfer({ orders: [{ ...order, paid: false }] }, 409)
})

test('Historical returns cannot exceed the recorded quantity shipped, including zero', async t => {
  const { request, transfer } = await fixture(t)
  await transfer({ ...source, orders: [0,1].map(shipped => ({
    ...order, id: 100 + shipped, status: 'completed', items: [{ ...order.items[0], shipped }]
  })) })
  const back = (sale, qty, status) => request('warehouse', {
    kind:'return', product:1, sale, qty, note:'Возврат', ref:randomUUID()
  }, status)
  await back(1,1,409)
  await back(2,2,409)
  await back(2,1,200)
  await back(2,1,409)
  assert.equal((await request('shop')).products[0].stock,6)
})

test('Only owner issues single-use invitation. Contact match alone grants no history', async t => {
  const { request, transfer } = await fixture(t)
  await transfer({ buyers: [customer] })
  await transfer({ catalog, orders: [order, { ...order, buyer: '', id: 55 }] })
  for (const key of ['', manager]) {
    const status = key ? 403 : 401
    await request('history/list', undefined, status, key)
    await request('history/invite', { buyer: 1 }, status, key)
  }
  const { buyers, orders } = await request('history/list')
  assert.equal(buyers[0].email, customer.email)
  assert.equal(orders.find(o => o.external === '53').buyer, buyers[0].buyer)
  const invite = () => request('history/invite', { buyer: buyers[0].buyer })
  const old = await invite()
  const current = await invite()
  const credentials = { login: 'reader', password: randomUUID() }
  const stranger = await request('account/register', credentials)
  const history = key => request('account/orders', undefined, 200, '', key)
  assert.deepEqual(await history(stranger.token), [])
  await request('account/register', { ...credentials, login: 'other', activation: old.token }, 403)
  const result = await request('account/register', { ...credentials, login: 'other', activation: current.token })
  assert.deepEqual((await history(result.token)).map(o => o.id), [1])
  await request('account/register', { ...credentials, login: 'again', activation: current.token }, 403)
  await request('history/invite', { buyer: 1 }, 409)
  await transfer({ buyers: [customer] })
  assert.equal((await request('history/list')).buyers[0].activated, 1)
})

test('Invalid order rolls back bundle. Deleted item is allowed only in historical orders', async t => {
  const { request, transfer } = await fixture(t)
  for (const change of [{ total: 1 }, { buyer: 404 }, { items: [{ ...order.items[0], code: 'missing' }] }]) {
    await transfer({ ...source, orders: [order, { ...order, ...change, id: '99' }] }, 400)
  }
  assert.deepEqual(await request('history/list'), { buyers: [], orders: [] })
  assert.deepEqual((await request('shop')).products, [])
  await transfer({ buyers: [customer], orders: [{ ...order, status: 'completed' }] })
  assert.equal((await request('orders'))[0].items[0].name, 'Книга')
})
