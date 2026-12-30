import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { EventEmitter, once } from 'node:events'
import { createMetrics } from './metrics.mjs'
import { createShop } from './server.mjs'

function fixture(t, database = ':memory:') {
  let db, metrics
  t.after(() => db.close())
  let time = 0
  let variant = 0
  const options = {
    requestScoped: database !== ':memory:',
    now: () => time, clock: () => time, flip: () => variant++ % 2, body: req => req.data,
    transaction(db, fn) {
      db.exec('BEGIN IMMEDIATE')
      try { const result = fn(); db.exec('COMMIT'); return result } catch (err) { db.exec('ROLLBACK'); throw err }
    },
    check(condition, message, status = 400) {
      if (!condition) throw Object.assign(new Error(message), { status })
    },
  }
  function reopen() {
    db?.close()
    db = new DatabaseSync(database)
    metrics = createMetrics(db, options)
  }
  reopen()
  const view = key => metrics.exposure({ method: 'POST', data: { key } })
  const report = data => metrics.admin({ method: data ? 'POST' : 'GET', data })
  return { get db() { return db }, get metrics() { return metrics }, reopen, view, report, advance: ms => { time += ms } }
}

test('Вариант закрепляется за показом, смена периода и тайм-аут исключают старые показы', async t => {
  const { db, metrics, view, report, advance } = fixture(t)
  const initial = await view()
  const experiment = { action: 'start', titleA: 'Каталог', titleB: 'Что нового', id: 1 }
  await assert.rejects(report({ ...experiment, titleB: experiment.titleA }), { status: 400 })
  await report(experiment)
  await assert.rejects(report(experiment), { status: 409 })
  const a = await view(initial.key)
  const b = await view()
  assert.equal(a.title, experiment.titleA)
  assert.equal(b.title, experiment.titleB)
  assert.deepEqual(await view(a.key), a)
  db.exec('BEGIN IMMEDIATE')
  metrics.convert(a.key)
  db.exec('ROLLBACK')
  const active = async () => (await report()).runs[0]
  assert.equal((await active()).salesA, 0)
  metrics.convert(a.key)
  metrics.convert(a.key)
  metrics.convert(initial.key)
  metrics.convert('invented')
  advance(30 * 60000)
  metrics.convert(b.key)
  const row = await active()
  assert.deepEqual([row.viewsA, row.viewsB, row.salesA, row.salesB], [1, 1, 1, 0])
  assert.notEqual((await view(b.key)).key, b.key)
  await assert.rejects(report({ action: 'stop', id: row.id, titleA: 'Другой' }), { status: 400 })
  await report({ action: 'stop', id: row.id, titleA: experiment.titleB })
  assert.equal((await view()).title, experiment.titleB)
  assert.equal((await report()).runs.length, 3)
  assert.equal(JSON.stringify(await report()).includes(a.key), false)
})

test('Задержки, обрывы и ошибки считаются без записи полного URL и двойного учёта', async t => {
  const { metrics, advance, report } = fixture(t)
  for (let i = 0; i < 20; i++) {
    const res = new EventEmitter()
    metrics.observe({ method: 'GET', url: '/api/shop?q=private' }, res)
    advance(i ? 10 : 30001)
    res.statusCode = [403, 503][i] || 200
    res.writableFinished = i !== 2
    if (res.writableFinished) res.emit('finish')
    res.emit('close')
  }
  const { latency } = await report()
  assert.deepEqual(latency, [{
    category: 'Каталог и расчёт', count: 20, errors: 1, failed: 1, aborted: 1, max: 30001, mean: 1510, p95: 10,
  }])
  advance(15 * 60000)
  assert.deepEqual((await report()).latency, [])
})

test('HTTP #1278 — отчёт только владельцу, повтор заказа с новым показом не создаёт конверсию', async t => {
  const token = crypto.randomUUID()
  const manager = crypto.randomUUID()
  const server = createShop({ token, staff: { manager } })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  async function api(path, data, key = '', expected = 200) {
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      method: data ? 'POST' : 'GET', body: JSON.stringify(data),
    })
    assert.equal(res.status, expected)
    return res.json()
  }
  await api('metrics', undefined, '', 401)
  await api('metrics', undefined, manager, 403)
  await api('metrics', {}, manager, 403)
  await api('products', { name: 'Товар', price: 100, stock: 2 }, token)
  const first = await api('exposure', {})
  const second = await api('exposure', {})
  const order = { name: 'Покупатель', phone: '70000000000', method: 'pickup', requestId: crypto.randomUUID(),
    exposure: first.key, items: [{ id: 1, price: 100, quantity: 1 }] }
  await api('orders', { ...order, items: [] }, '', 400)
  await api('orders', order)
  await api('orders', { ...order, exposure: second.key })
  const report = await api('metrics', undefined, token)
  assert.equal(report.runs[0].viewsA, 2)
  assert.equal(report.runs[0].salesA, 1)
  assert.ok(report.latency.some(r => r.category === 'Оформление' && r.count === 3))
  for (const secret of [order.name, order.phone, order.requestId, first.key]) {
    assert.equal(JSON.stringify(report).includes(secret), false)
  }
})

test('SQLite между запросами сохраняет показ, конверсию и минутные счётчики', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'shop-metrics-'))
  const f = fixture(t, join(dir, 'shop.sqlite'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const first = await f.view()
  const res = new EventEmitter()
  f.metrics.observe({ url: '/api/shop?q=private' }, res)
  res.writableFinished = true
  res.emit('finish')
  f.reopen()
  res.emit('close')
  assert.deepEqual(await f.view(first.key), first)
  assert.notEqual(f.db.prepare('SELECT digest FROM catalog_views').get().digest, first.key)
  f.db.exec('BEGIN IMMEDIATE')
  f.metrics.convert(first.key)
  f.db.exec('ROLLBACK')
  f.reopen()
  assert.equal((await f.report()).runs[0].salesA, 0)
  f.metrics.convert(first.key)
  f.reopen()
  f.metrics.convert(first.key)
  const { runs, latency } = await f.report()
  assert.deepEqual([runs[0].viewsA, runs[0].salesA, latency[0].count], [1, 1, 1])
  const late = new EventEmitter()
  f.metrics.observe({ url: '/' }, late)
  f.reopen()
  late.emit('close')
  f.advance(30 * 60000)
  assert.deepEqual((await f.report()).latency, [])
  assert.equal(f.db.prepare('SELECT count(*) n FROM catalog_views').get().n, 0)
})
