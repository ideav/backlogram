import { createShop } from './server.mjs'
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { once } from 'node:events'

// The supervisor owns the only public listener. Orphaned stores must stop.
process.on('disconnect', () => process.exit(0))
process.once('message', async ({ name, template, gate, initialized }) => {
  // A dying supervisor's child may still be finishing a request. The new
  // supervisor retries later instead of running a second writer or seeding.
  const lease = new DatabaseSync('worker.lock.sqlite')
  lease.exec('BEGIN EXCLUSIVE')
  process.once('exit', () => lease.close())
  const { token, staff, settings } = JSON.parse(readFileSync('keys.json', 'utf8'))
  const allowed = new Set([
    'SHOP_1C_XSD','SHOP_1C_VERSION','SHOP_CATALOG_URL','SHOP_CATALOG_KEY','SHOP_1C_TOKEN','SHOP_1C_PRICE_TYPE','SHOP_1C_WAREHOUSE','SHOP_CRM_TOKEN','SHOP_RATES',
    'SHOP_BITRIX24_WEBHOOK','SHOP_BITRIX24_SOURCE','SHOP_COMPOSITE','SHOP_MANAGER_EMAIL',
    'SHOP_OIDC_ISSUER','SHOP_OIDC_CLIENT_ID','SHOP_OIDC_CLIENT_SECRET',
    'YOOKASSA_SHOP_ID','YOOKASSA_SECRET_KEY','YOOKASSA_VAT_CODE','YOOKASSA_TEST',
    'SMTP_HOST','SMTP_PORT','SMTP_USER','SMTP_PASSWORD','SMTP_FROM'
  ])
  for (const [key, value] of Object.entries(settings)) {
    if (key === 'SHOP_1C_XSD' && value !== 'schemas') throw new Error('Invalid schema directory')
    if (!allowed.has(key) || typeof value !== 'string') throw new Error('Invalid shop settings')
    process.env[key] = value
  }

  async function open(database) {
    const server = createShop({ token, staff, name, database })
    const [handle] = server.listeners('request')
    server.off('request', handle)
    server.on('request', (req, res) => {
      if (req.headers['x-shop-gate'] !== gate) return res.writeHead(403).end()
      delete req.headers['x-shop-gate']
      handle(req, res)
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    return server
  }

  // Publish a complete database once, including after a crash during provisioning.
  if (!existsSync('shop.sqlite')) {
    if (initialized) throw new Error('Missing database')
    for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync('setup.sqlite' + suffix, { force:true })
    const seed = await open('setup.sqlite')
    async function add(path, data) {
      const result = await fetch('http://127.0.0.1:' + seed.address().port + '/api/' + path, {
        method:'POST', body:JSON.stringify(data),
        headers:{ 'content-type':'application/json', authorization:'Bearer ' + token, 'x-shop-gate':gate }
      })
      await result.text()
      if (!result.ok) throw new Error('Template failed')
    }
    if (template === 'light') {
      await add('pages', { slug:'delivery', title:'Получение заказа', text:'Время самовывоза согласуем по телефону.' })
      await add('products', { name:'Светильник «Луч»', description:'Тестовый образец', category:'Свет', price:120000, stock:5 })
    }
    await new Promise(resolve => seed.close(resolve))
    renameSync('setup.sqlite', 'shop.sqlite')
  }
  const server = await open('shop.sqlite')
  process.send({ port:server.address().port })
  setInterval(() => process.send({ heartbeat:true }), 5000)
})
