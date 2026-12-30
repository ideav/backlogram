import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createCurrency } from './currency.mjs'
import { createShop } from './server.mjs'

test('Пересчёт из исходной суммы, округление половины копейки и атомарность при ошибке курса', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(`CREATE TABLE products(id INTEGER PRIMARY KEY, price INTEGER, version INTEGER, active INTEGER);
    CREATE TABLE cml_products(product INTEGER, lastPrice INTEGER);
    INSERT INTO products VALUES (1, 101, 1, 1), (2, 5, 1, 1)`)
  const restart = rates => createCurrency(db, {
    rates,
    check(ok, message) { if (!ok) throw new Error(message) },
    transaction(db, fn) {
      db.exec('BEGIN IMMEDIATE')
      try { fn(); db.exec('COMMIT') } catch (err) { db.exec('ROLLBACK'); throw err }
    },
  })
  const prices = () => db.prepare('SELECT price,version FROM products ORDER BY id').all().map(p => [p.price, p.version])
  const service = restart({ USD: 1.005, EUR: 1e-7 })
  const usd = { sourceCurrency: 'USD', price: 100, expectedRate: 1.005 }
  service.save(1, service.prepare(usd))
  assert.equal(usd.price, 101)
  const eur = { sourceCurrency: 'EUR', price: 50000000, expectedRate: 1e-7 }
  service.save(2, service.prepare(eur))
  assert.equal(eur.price, 5)
  assert.throws(() => restart({ USD: 2 }), /EUR/)
  assert.throws(() => restart({ USD: 2, EUR: 1000 }), /№2/)
  assert.deepEqual(prices(), [[101,1],[5,1]])
  restart({ USD: 2, EUR: 1e-7 })
  restart({ USD: 2, EUR: 1e-7 })
  assert.deepEqual(prices(), [[200,2],[5,1]])
  restart({ USD: 1.005, EUR: 1e-7 })
  assert.deepEqual(prices(), [[101,3],[5,1]])
  assert.throws(() => service.prepare({ sourceCurrency: 'EUR', expectedRate: 1e-7, price: 1 }), /пересчёта/)
  assert.throws(() => service.prepare({ sourceCurrency: 'invalid', expectedRate: 1, price: 10 }), /валюту/)
  assert.throws(() => service.prepare({ sourceCurrency: 'USD', expectedRate: 1.005, price: 10.01 }), /исходную/)
})

test('Смена курса сохраняет оформленные заказы, отклоняет устаревшую цену и версию карточки', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'currency-test-'))
  const database = join(dir, 'shop.sqlite')
  const token = crypto.randomUUID()
  const key = crypto.randomUUID()
  let server
  async function start(rate) {
    if (server) await new Promise(resolve => server.close(resolve))
    const previous = { ...process.env }
    try {
      process.env.SHOP_RATES = JSON.stringify({ USD: rate })
      process.env.SHOP_1C_TOKEN = key
      server = createShop({ token, database })
    } finally {
      for (const name of ['SHOP_RATES', 'SHOP_1C_TOKEN']) {
        if (previous[name] == null) delete process.env[name]
        else process.env[name] = previous[name]
      }
    }
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve))
    rmSync(dir, { force: true, recursive: true })
  })
  const request = (path, options) => fetch('http://127.0.0.1:' + server.address().port + path, options)
  async function api(path, input, status = 200) {
    const response = await request('/api/' + path, {
      method: input ? path.startsWith('products/') ? 'PUT' : 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
    const data = await response.json()
    assert.equal(response.status, status, JSON.stringify(data))
    return data
  }
  const products = async () => (await api('shop')).products
  await start(90)
  const row = { name: 'Полка', stock: 5, price: 250, sourceCurrency: 'USD', expectedRate: '90' }
  await api('products', row)
  const order = { requestId: crypto.randomUUID(), name: 'Тест', phone: '70000000000', method: 'pickup', items: [{ id: 1, quantity: 1, price: 22500 }] }
  const receipt = await api('orders', order)
  const [before] = await products()
  assert.equal(before.sourcePrice, 250)
  await start(95)
  const [current] = await products()
  assert.equal(current.version, before.version + 1)
  assert.equal(current.price, 23750)
  assert.deepEqual(await api('orders', order), receipt)
  await api('orders', { ...order, requestId: crypto.randomUUID() }, 409)
  await api('products/1', { ...row, expectedVersion: current.version }, 409)
  await api('products/1', { ...row, expectedRate: 95, expectedVersion: before.version }, 409)
  await api('products/1', { ...row, expectedVersion: current.version, sourceCurrency: 'RUB' })

  const path = '/1c_exchange.php?type=catalog&mode='
  const auth = await request(path + 'checkauth', { headers: { Authorization: 'Basic ' + Buffer.from('1c:' + key).toString('base64') } })
  const [, cookie, value] = (await auth.text()).split('\n')
  const send = async (action, body) => (await request(path + action, {
    headers: { Cookie: cookie + '=' + value }, method: body ? 'POST' : 'GET', body,
  })).text()
  await send('init')
  async function load(file, xml) {
    const suffix = '&filename=' + file + '.xml'
    assert.equal(await send('file' + suffix, '<КоммерческаяИнформация ВерсияСхемы="2.03">' + xml + '</КоммерческаяИнформация>'), 'success')
    assert.equal(await send('import' + suffix), 'success')
  }
  await load('import', '<Каталог><Товары><Товар><Ид>x</Ид><Наименование>Стол</Наименование></Товар></Товары></Каталог>')
  const offer = (price, stock) => load('offers', `<ПакетПредложений><Предложения><Предложение><Ид>x</Ид>
    <Цены><Цена><ЦенаЗаЕдиницу>${price}</ЦенаЗаЕдиницу><Валюта>RUB</Валюта></Цена></Цены>
    <Количество>${stock}</Количество></Предложение></Предложения></ПакетПредложений>`)
  await offer('100', 2)
  const imported = (await products())[1]
  await api('products/2', { ...row, expectedRate: 95, expectedVersion: imported.version })
  await offer('100', 3)
  assert.equal((await products())[1].sourceCurrency, 'USD')
  await offer('237.50', 3)
  assert.equal((await products())[1].sourceCurrency, undefined)
  await start(110)
  assert.deepEqual((await products()).map(p => p.price), [250, 23750])
})
