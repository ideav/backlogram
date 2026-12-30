import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createCommerce } from './commerce.mjs'

const env = {
  YOOKASSA_SHOP_ID: 'demo', YOOKASSA_SECRET_KEY: 'dummy', SHOP_URL: 'https://shop.example',
  YOOKASSA_VAT_CODE: '1', YOOKASSA_TEST: '1',
}
const requestId = 'test-request'
const items = [{ id: 1, name: 'Товар', quantity: 3, price: 215 }]
const data = { method: 'delivery', items, payment: 'online', receiptEmail: 'a@example.org', coupon: 'winter' }
const config = {
  version: 1, cash: true, card: false, invoice: false, online: true,
  tariffs: [{ name: 'Курьер', fee: 100, freeFrom: 640 }],
  discounts: [
    { code: 'Winter', percent: 0, fixed: 10, limit: 1, until: '', minimum: 645 },
    { code: '', percent: 10, fixed: 0, limit: 0, until: '', minimum: 0 },
  ],
}
async function setup(t, send = () => assert.fail('Unexpected provider call')) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(`CREATE TABLE orders(id INTEGER PRIMARY KEY, requestId TEXT, status TEXT, method TEXT, paid INTEGER, items TEXT, total INTEGER);
    CREATE TABLE products(id INTEGER PRIMARY KEY, price INTEGER, stock INTEGER, active INTEGER);
    INSERT INTO products VALUES (1,215,3,1)`)
  function check(ok, message, status = 400) {
    if (!ok) throw Object.assign(new Error(message), { status })
  }
  function transaction(db, fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const c = createCommerce(db, { check, transaction, env, send, body: req => req.data })
  const publicApi = (action, data = { requestId }) => c.api({ method: 'POST', data }, '/api/commerce/' + action, false)
  const owner = (action, data = { id: 1 }) => c.api({ method: action === 'settings' ? 'PUT' : 'POST', data }, '/api/manage-commerce/' + action, true)
  await owner('settings', config)
  function buy(input = data) {
    const q = c.quote({ expectedTotal: 735, commerceVersion: 2, ...input }, items)
    db.prepare("INSERT INTO orders VALUES(1,?,'new',?,0,?,?)").run(requestId, input.method, JSON.stringify(items), q.total)
    c.record(1, q)
  }
  const order = () => db.prepare('SELECT * FROM orders').get()
  return { db, c, order, owner, publicApi, buy }
}

test('One-use coupons, rounding, delivery threshold, replays, shipment and public settings', async t => {
  const { db, c, order, owner, publicApi, buy } = await setup(t)
  assert.equal(c.options().discounts, undefined)
  assert.equal(JSON.stringify(c.options()).includes('dummy'), false)
  await assert.rejects(owner('settings', config), { status: 409 })
  await assert.rejects(publicApi('refund'), { status: 404 })
  await assert.rejects(publicApi('settings'), { status: 404 })
  const preview = input => publicApi('quote', { ...data, ...input })
  assert.deepEqual(await preview(), { subtotal: 645, discount: 10, shipping: 100, total: 735, version: 2 })
  assert.equal((await preview({ coupon: '' })).discount, 65)
  assert.equal((await preview({ method: 'pickup' })).shipping, 0)
  await assert.rejects(preview({ payment: 'card' }), { status: 400 })
  await assert.rejects(preview({ items: [{ ...items[0], price: 1 }] }), { status: 409 })
  assert.throws(() => buy({ ...data, expectedTotal: 1 }), { status: 409 })
  assert.throws(() => buy({ ...data, receiptEmail: '' }), { status: 400 })
  buy()
  assert.throws(() => c.retry(order(), { ...data, coupon: '' }), { status: 409 })
  c.retry(order(), data)
  await assert.rejects(preview(), { status: 409 })
  await assert.rejects(owner('shipment', { id: 1, tracking: '', link: 'javascript:alert(1)' }), { status: 400 })
  await owner('shipment', { id: 1, tracking: 'AB1', link: 'https://delivery.example' })
  assert.equal((await publicApi('status')).commerce.tracking, 'AB1')
  db.exec("UPDATE orders SET status='cancelled'")
  await preview()
  await assert.rejects(publicApi('pay'), { status: 409 })
  await owner('settings', { ...config, version: 2, discounts: [] })
  assert.equal((await preview({ coupon: '' })).shipping, 0)
})

test('Interrupted payment, verified amount and test mode, receipt at handover, refund and late checks', async t => {
  const calls = []
  let result
  const { c, order, owner, publicApi, buy } = await setup(t, async (url, request) => {
    calls.push({ url, ...request })
    if (!result) throw new Error('timeout')
    return Response.json(result)
  })
  buy()
  const guard = (status, paid = !!order().paid) => () => c.guard(order(), status, paid)
  assert.throws(guard('processing', true), { status: 409 })
  await assert.rejects(publicApi('pay'), { status: 502 })
  assert.throws(guard('cancelled'), { status: 409 })
  const payload = JSON.parse(calls[0].body)
  assert.deepEqual(payload.amount, { value: '7.35', currency: 'RUB' })
  assert.equal(payload.receipt.items.reduce((n, i) => n + Number(i.quantity) * Math.round(Number(i.amount.value) * 100), 0), 735)
  assert.equal(payload.receipt.items.at(-1).payment_subject, 'service')
  assert.equal(payload.receipt.items[0].payment_mode, 'full_prepayment')
  result = { id: 'payment_1', status: 'pending', test: true, metadata: payload.metadata, amount: payload.amount,
    confirmation: { confirmation_url: 'https://yoomoney.ru/' } }
  assert.equal((await publicApi('pay')).redirect, 'https://yoomoney.ru/')
  assert.equal(calls[0].headers['Idempotence-Key'], calls[1].headers['Idempotence-Key'])
  assert.equal(calls[0].body, calls[1].body)
  result = { ...result, paid: true, status: 'succeeded', amount: { currency: 'RUB', value: '0.01' } }
  await assert.rejects(publicApi('check'), { status: 502 })
  assert.equal(order().paid, 0)
  result.amount = payload.amount
  result.test = false
  await assert.rejects(publicApi('check'), { status: 502 })
  result.test = true
  await owner('check')
  assert.equal(calls.at(-1).method, 'GET')
  assert.equal(order().paid, 1)
  assert.throws(guard('completed'), { status: 409 })
  const payment = result
  result = { id: 'receipt_1', payment_id: payment.id, status: 'succeeded' }
  await owner('settle')
  assert.equal(JSON.parse(calls.at(-1).body).settlements[0].type, 'prepayment')
  guard('completed')()
  result = { id: 'refund_1', payment_id: payment.id, status: 'pending', amount: payment.amount }
  await owner('refund')
  assert.equal(JSON.parse(calls.at(-1).body).receipt.items[0].payment_mode, 'full_payment')
  assert.throws(guard('cancelled'), { status: 409 })
  result.status = 'succeeded'
  await owner('refund')
  assert.equal(order().paid, 0)
  guard('cancelled')()
  result = payment
  await publicApi('pay')
  assert.equal(order().paid, 0)
})

test('Unknown operation cannot be retried after the idempotence window', async t => {
  let calls = 0
  const { db, publicApi, buy } = await setup(t, async () => { calls++ })
  buy()
  await assert.rejects(publicApi('pay'), { status: 502 })
  db.exec('UPDATE gateway SET started=0')
  await assert.rejects(publicApi('pay'), { status: 409 })
  assert.equal(calls, 1)
})

test('HTTP checkout atomically redeems a coupon, blocks manager refunds and preserves retries', async t => {
  const { createShop } = await import('./server.mjs')
  const token = 'demo-shop-owner-token-commerce'
  const manager = 'demo-shop-manager-token-commerce'
  const server = createShop({ token, staff: { manager } })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  async function api(path, data, key = '', method = 'POST') {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify(data),
    })
    return { status: response.status, data: await response.json() }
  }
  assert.equal((await api('manage-commerce/refund', { id: 1 }, manager)).status, 403)
  assert.equal((await api('manage-commerce/settings', config, manager, 'PUT')).status, 403)
  assert.equal((await api('manage-commerce/settings', config, token, 'PUT')).status, 200)
  assert.equal((await api('products', { name: 'Мёд', price: 215, stock: 9 }, token)).status, 200)
  const order = { ...data, payment: 'cash', name: 'Тест', phone: '70000000000', address: 'Тест', commerceVersion: 2, expectedTotal: 735 }
  const create = requestId => api('orders', { ...order, requestId })
  const keys = [crypto.randomUUID(), crypto.randomUUID()]
  const results = await Promise.all(keys.map(create))
  const accepted = results.findIndex(r => r.status === 200)
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
  assert.deepEqual(results[accepted].data, { id: 1, total: 735 })
  assert.deepEqual(await create(keys[accepted]), results[accepted])
  assert.equal((await api('shop', undefined, '', 'GET')).data.products[0].stock, 6)
  assert.equal((await api('orders/1', { status: 'cancelled' }, manager, 'PATCH')).status, 200)
  assert.equal((await create(keys[1 - accepted])).status, 200)
  assert.equal((await api('products', { name: 'Подарок', price: 500, stock: 1 }, token)).status, 200)
  const rule = { ...config.discounts[1], product: 1, quantity: 3, gift: 2, percent: 20 }
  const settings = { ...config, invoice: true, instructions: 'Счёт получателя', version: 2,
    discounts: [rule, { ...rule, quantity: 1, gift: 0, percent: 10 }] }
  assert.equal((await api('manage-commerce/settings', settings, token, 'PUT')).status, 200)
  const products = async () => (await api('shop', undefined, '', 'GET')).data.products
  assert.equal((await products())[0].promoPrice, 193)
  const invoice = { ...order, requestId: crypto.randomUUID(), payment: 'invoice', payer: 'company', inn: '0000000000',
    company: 'Тест', coupon: '', commerceVersion: 3, expectedGift: 2, expectedTotal: 616 }
  const preview = await api('commerce/quote', invoice)
  assert.equal(preview.data.gift.id, 2)
  assert.equal(preview.data.total, 616)
  assert.equal((await api('orders', { ...invoice, inn: '123' })).status, 400)
  assert.equal((await api('orders', { ...invoice, expectedGift: 0 })).status, 409)
  const first = await api('orders', invoice)
  assert.equal(first.status, 200)
  assert.deepEqual(await api('orders', invoice), first)
  assert.equal((await api('orders', { ...invoice, requestId: crypto.randomUUID() })).status, 409)
  assert.deepEqual((await products()).map(p => p.stock), [3, 0])
  const { commerce } = (await api('commerce/status', { requestId: invoice.requestId })).data
  assert.equal(commerce.invoice.items.length, 2)
  assert.equal(commerce.invoice.items[1].gift, true)
  assert.deepEqual(commerce.byProduct, { 1: 130, 2: 499 })
  assert.equal(commerce.subtotal - commerce.discount + commerce.shipping, 616)
  assert.equal((await api('orders/' + first.data.id, { status: 'cancelled' }, manager, 'PATCH')).status, 200)
  assert.deepEqual((await products()).map(p => p.stock), [6, 1])
})

test('Gift receipt retains positive unit prices, exact total and correct target discount', async t => {
  let payload
  const { db, owner, publicApi, c } = await setup(t, async (url, req) => {
    payload = JSON.parse(req.body)
    return Response.json({ id: 'p1', test: true, status: 'pending', amount: payload.amount, metadata: payload.metadata })
  })
  db.exec('ALTER TABLE products ADD COLUMN name TEXT; ALTER TABLE products ADD COLUMN version INTEGER DEFAULT 1;')
  db.prepare('INSERT INTO products VALUES(2,100,1,1,?,1)').run('Подарок')
  await owner('settings', { ...config, version: 2, discounts: [{ ...config.discounts[0], product: 1, gift: 2 }] })
  const q = c.quote({ ...data, expectedTotal: 735, commerceVersion: 3, expectedGift: 2 }, items)
  const lines = [...items]
  c.reserveGift(q, lines)
  db.prepare("INSERT INTO orders VALUES(1,?,'new','delivery',0,?,?)").run(requestId, JSON.stringify(lines), q.total)
  c.record(1, q)
  await publicApi('pay')
  const rows = payload.receipt.items
  assert.equal(rows.find(row => row.description === 'Подарок').amount.value, '0.01')
  assert.equal(rows.reduce((n, i) => n + Number(i.quantity) * Math.round(Number(i.amount.value) * 100), 0), 735)
  c.retry({ id: 999, method: 'pickup' }, { method: 'pickup' })
})

test('Logout removes private receipts and ignores a late lookup in the same tab', async () => {
  const { readFileSync } = await import('node:fs')
  const { runInNewContext } = await import('node:vm')
  const values = new Map([['pendingOrder', 'private']])
  let complete
  const context = {
    sessionStorage: {
      setItem: (k, v) => values.set(k, v), getItem: k => values.get(k), removeItem: k => values.delete(k),
    },
    document: { addEventListener() {}, querySelector() { return null } },
    receipt: { id: 42 }, pendingOrder: { requestId }, price: String,
    api: () => new Promise(resolve => { complete = resolve }),
  }
  const source = readFileSync(new URL('./public/commerce.js', import.meta.url), 'utf8')
  const ui = runInNewContext(source + '\nCommerce', context)
  assert.match(ui.priceTag({ price: 100, promoPrice: 90 }), /Одна акция на заказ/)
  ui.remember(requestId)
  const pending = ui.recover()
  ui.forget()
  complete({ id: 42 })
  assert.equal(await pending, undefined)
  assert.equal(values.size, 0)
  assert.equal(context.receipt, undefined)
  assert.equal(context.pendingOrder, undefined)
  assert.equal(await ui.recover(), undefined)
})
