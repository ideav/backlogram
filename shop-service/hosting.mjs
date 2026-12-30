import { serveAsset, servePaid } from './on-demand.mjs'
import { createLK } from './lk.mjs'
import { createTrials } from './trials.mjs'
import { createDomains } from './domains.mjs'
import { attachXsd } from './xsd-host.mjs'
import { createBilling } from './billing.mjs'
import { createServer, request } from 'node:http'
import { fork } from 'node:child_process'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { once } from 'node:events'

const local = '127.0.0.1'
const secret = () => randomBytes(32).toString('base64url')
const root = import.meta.dirname
const assets = new Map(['index.html','panel.js','panel.css'].map(file =>
  [file === 'index.html' ? '/' : '/' + file, readFileSync(join(root, 'hosting', file))]))
const readable = ['node_modules', 'public', ...readdirSync(root).filter(file => file.endsWith('.mjs'))]
const domain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const day = 86400000
const active = (shop, now) => !shop.paused && shop.until > now

function forward(req, res, worker, host) {
  const headers = { ...req.headers }
  for (const key of ['connection','keep-alive','transfer-encoding','upgrade','te','trailer','proxy-authorization',
    'proxy-connection','forwarded', ...String(headers.connection).toLowerCase().split(/\s*,\s*/)]) delete headers[key]
  for (const key of Object.keys(headers)) if (key.startsWith('x-forwarded-') || key === 'x-real-ip') delete headers[key]
  headers.host = host
  headers['x-shop-gate'] = worker.gate
  const upstream = request({ host:local, port:worker.port, path:req.url, method:req.method, headers, agent:false }, reply => {
    res.writeHead(reply.statusCode, reply.headers)
    reply.on('error', () => res.destroy())
    reply.pipe(res)
  })
  upstream.setTimeout(90000, () => upstream.destroy())
  upstream.on('error', () => {
    if (res.headersSent) res.destroy()
    else res.writeHead(502).end()
  })
  res.on('close', () => upstream.destroy())
  req.pipe(upstream)
}

export async function startHosting({ directory, token, panelPort=0, shopPort=0, now=Date.now, expose=false, billingEnv, billingFetch, lkConfig, domainResolver, openRegistry = path => new DatabaseSync(path) }) {
  if (!/^[!-~]{24,256}$/.test(token ?? '')) throw new Error('Задайте случайный HOSTING_TOKEN длиной 24–256 символов.')
  const expected = Buffer.from('Bearer ' + token)
  const base = resolve(directory)
  mkdirSync(base, { recursive:true, mode:0o700 })
  const db = openRegistry(join(base, 'registry.sqlite'))
  const workers = new Map()
  let billing, domains, trials, lk
  try {
    db.exec(`PRAGMA locking_mode=EXCLUSIVE;
    BEGIN EXCLUSIVE;
    CREATE TABLE IF NOT EXISTS shops (
      id TEXT PRIMARY KEY, host TEXT UNIQUE NOT NULL, name TEXT NOT NULL, template TEXT NOT NULL,
      until INTEGER NOT NULL, paused INTEGER DEFAULT 0, initialized INTEGER DEFAULT 0
    ) STRICT;
    COMMIT`)
    if (!lkConfig && db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='lk_orders'").get()
        && db.prepare('SELECT 1 FROM lk_orders LIMIT 1').get()) throw Error('Требуется SHOP_LK_KEY_FILE')
    billing = createBilling({db,now,directory:base,env:billingEnv,transport:billingFetch})
    lk=createLK({db,base,now,config:lkConfig,change})
    domains=createDomains({db,now,directory:base,env:billingEnv,resolveTxt:domainResolver,lk})
    trials=createTrials({db,now,env:billingEnv,change,reconcile})
  } catch (error) {
    db.close()
    throw error
  }
  const all = () => db.prepare('SELECT * FROM shops ORDER BY host').all()
  function reconcile() {
    const standalone=lk ? db.prepare('SELECT * FROM shops WHERE NOT EXISTS (SELECT 1 FROM lk_orders WHERE shop=shops.id)').all() : all()
    for (const shop of standalone) {
      const { id, host } = shop
      if (!workers.has(id)) workers.set(id, { failures:0, retry:0 })
      const worker = workers.get(id)
      if (!active(shop, now())) {
        worker.port = 0
        worker.child?.kill()
        continue
      }
      if (worker.child && Date.now() - worker.heartbeat > 30000) worker.child.kill('SIGKILL')
      if (worker.child || worker.retry > Date.now()) continue
      const cwd = join(base, id)
      const child = fork(join(root, 'hosting-worker.mjs'), [], {
        cwd, windowsHide:true, stdio:['ignore','ignore','ignore','ipc'],
        env:{ SHOP_URL:'https://' + host },
        execArgv:['--permission','--allow-fs-read=' + cwd, '--allow-fs-write=' + cwd,
          ...readable.map(path => '--allow-fs-read=' + join(root, path))]
      })
      attachXsd(child,cwd)
      worker.child = child
      worker.gate = secret()
      worker.heartbeat = Date.now()
      child.on('message', ({ port, heartbeat }) => {
        if (!port && !heartbeat) return
        worker.heartbeat = Date.now()
        if (!port || child.killed) return
        db.prepare('UPDATE shops SET initialized=1 WHERE id=?').run(id)
        worker.port = port
        worker.started = Date.now()
      })
      child.on('error', () => child.kill())
      child.once('close', () => {
        worker.child = null
        worker.port = 0
        if (!child.killed || !child.pid || child.signalCode === 'SIGKILL') {
          worker.failures++
          worker.retry = Date.now() + Math.min(60000, 500 * 2 ** worker.failures)
        } else worker.retry = 0
      })
      if (child.connected) child.send({ ...shop, gate:worker.gate })
    }
  }

  function change(data) {
    const { action, days } = data
    if (['create','renew'].includes(action) && !(Number.isInteger(days) && days >= 1 && days <= 3650)) return
    if (action === 'create') {
      const { name, template } = data
      const host = String(data.host).toLowerCase()
      if (host.length > 253 || !domain.test(host) || !['empty','light'].includes(template) ||
        typeof name !== 'string' || !name.trim() || name.length > 80) return
      if (domains.reserved(host) || db.prepare('SELECT 1 FROM shops WHERE host=?').get(host)) return
      const id = randomUUID()
      const key = secret()
      const dir = join(base, id)
      mkdirSync(dir, { mode:0o700 })
      writeFileSync(join(dir,'keys.json'), JSON.stringify({ token:key, staff:{}, settings:{} }), { mode:0o600, flag:'wx' })
      db.prepare('INSERT INTO shops(id,host,name,template,until) VALUES(?,?,?,?,?)')
        .run(id, host, name.trim(), template, now() + days * day)
      return { id, key }
    }
    const shop = db.prepare('SELECT * FROM shops WHERE id=?').get(String(data.id))
    if (!shop) return
    if (action === 'renew' && shop.until === data.until && !billing.pending(shop.id)) {
      db.prepare('UPDATE shops SET until=? WHERE id=?').run(Math.max(shop.until, now()) + days * day, shop.id)
    } else if (action === 'pause' || action === 'resume') {
      db.prepare('UPDATE shops SET paused=? WHERE id=?').run(Number(action === 'pause'), shop.id)
    } else return
    return { id:shop.id }
  }

  const storefront = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/.well-known/hosting-health') {
      db.prepare('SELECT count(*) FROM shops').get()
      return res.writeHead(204,{'cache-control':'no-store'}).end()
    }
    const host = req.headers.host?.toLowerCase().replace(/:\d{1,5}$/, '')
    if (trials(req,res,host)) return
    const shop = host && (db.prepare('SELECT * FROM shops WHERE host=?').get(host) ?? domains.lookup(host))
    if (!shop || !req.url.startsWith('/')) return res.writeHead(421).end()
    try {
      if (lk?.serve(req,res,shop,host)) return
    } catch { return res.writeHead(503).end() }
    if (host !== shop.host && (req.url.startsWith('/hosting-billing') || req.url.startsWith('/oidc/'))) return res.writeHead(403).end()
    if (domains.serve(req,res,shop)) return
    if (billing.serve(req,res,shop)) return
    if(lk?.managed(shop.id)){
      if(serveAsset(req,res)) return
      try {
        servePaid(base,shop,req,res).catch(()=>res.headersSent ? res.destroy() : res.writeHead(503).end())
      } catch { res.writeHead(503).end() }
      return
    }
    const worker = workers.get(shop.id)
    if (!active(shop, now()) || !worker?.port) return res.writeHead(503, { 'cache-control':'no-store' }).end()
    forward(req, res, worker, shop.host)
  })

  const panel = createServer(async (req, res) => {
    const address = local + ':' + panel.address().port
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (req.headers.host !== address || (req.headers.origin && req.headers.origin !== 'http://' + address))
      return res.writeHead(403).end()
    if (req.method === 'GET' && assets.has(req.url)) {
      const type = req.url === '/' ? 'text/html' : req.url.endsWith('.css') ? 'text/css' : 'text/javascript'
      return res.writeHead(200, { 'Content-Type':type + '; charset=utf-8' }).end(assets.get(req.url))
    }
    if (lk && ['/prepare','/activate','/enter'].includes(req.url)) {
      try { await lk.control(req,res) } catch { res.writeHead(503).end() }
      return
    }
    if (req.method==='GET' && req.url.startsWith('/domain-allowed?')) {
      const host = new URLSearchParams(req.url.slice(16)).get('domain')
      const shop = host && (db.prepare('SELECT * FROM shops WHERE host=?').get(host) ?? domains.lookup(host))
      return res.writeHead((trials.pending?.(host) || (shop && active(shop,now()))) ? 204 : 403).end()
    }
    const auth = Buffer.from(req.headers.authorization || '')
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) return res.writeHead(401).end()
    if (req.url !== '/shops') return res.writeHead(404).end()
    res.setHeader('Content-Type','application/json')
    if (req.method === 'GET') {
      return res.end(JSON.stringify({ port:storefront.address().port, shops:all().map(shop => {
        const w = workers.get(shop.id) ?? {failures:0}
        const state = shop.paused ? 'paused' : shop.until <= now() ? 'expired' :
          lk?.managed(shop.id) ? (lk.paid(shop.id) ? 'online' : 'starting') : w.port ? 'online' : w.retry > Date.now() ? 'failed' : 'starting'
        return { ...shop, billing:billing.status(shop.id), state, pid:w.child?.pid, failures:w.failures, started:w.port ? w.started : null }
      }) }))
    }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return res.writeHead(405).end()
    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if (body.length > 4096) return res.writeHead(413).end()
      }
      const result = change(JSON.parse(body))
      if (!result) return res.writeHead(409).end()
      reconcile()
      res.end(JSON.stringify(result))
    } catch {
      res.writeHead(400).end()
    }
  })

  async function close() {
    clearInterval(timer)
    clearInterval(routeTimer)
    await Promise.all([panel, storefront].map(server => new Promise(resolve => {
      server.close(resolve)
      server.closeAllConnections()
    })))
    await Promise.all([...workers.values()].map(({child}) => {
      if (!child) return
      return new Promise(resolve => {
        child.once('close', resolve)
        child.kill()
      })
    }))
    await billing.close()
    db.close()
  }
  let timer, routeTimer
  try {
    await once(storefront.listen(shopPort, expose ? '0.0.0.0' : local), 'listening')
    await once(panel.listen(panelPort, local), 'listening')
    reconcile()
    lk?.sync()
    timer = setInterval(()=>{if(workers.size)reconcile()},500)
    if(lk)routeTimer = setInterval(()=>{
      try { lk?.sync() } catch { console.error('Не удалось обновить маршруты магазинов') }
    }, 60000)
    billing.start()
    return { panelPort:panel.address().port, shopPort:storefront.address().port, close }
  } catch (error) {
    await close()
    throw error
  }
}

export function hostingOptions() {
  return {
    lkConfig:process.env.SHOP_LK_KEY_FILE ? {
      key:readFileSync(process.env.SHOP_LK_KEY_FILE,'utf8').trim(),
      routes:process.env.SHOP_LK_ROUTES,registry:process.env.SHOP_LK_REGISTRY
    } : undefined,
    token:process.env.HOSTING_TOKEN, directory:process.env.HOSTING_DIR || join(root,'data','hosting'),
    expose:process.env.HOSTING_EXPOSE === '1',
    panelPort:Number(process.env.HOSTING_PANEL_PORT || 3080), shopPort:Number(process.env.HOSTING_SHOP_PORT || 3081)
  }
}

if (import.meta.main) {
  const service = await startHosting(hostingOptions())
  console.log('Панель http://127.0.0.1:' + service.panelPort + '/ · Витрины 127.0.0.1:' + service.shopPort)
  process.once('SIGINT', service.close)
  process.once('SIGTERM', service.close)
}
