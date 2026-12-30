import { mkdirSync, readFileSync, rmSync, statfsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { serveAsset, serveOnce } from './on-demand.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createShop } from './server.mjs'
import { populate } from './sample.mjs'

const origin = 'https://demo-shop.domains.ideav.ru'
const ttl = 60 * 60 * 1000
const cookie = '__Host-shopDemo'
// Keep the demo in sync with the shop's stylesheet and script order.
const asset = file => readFileSync(join(import.meta.dirname,'public',file),'utf8').replaceAll('\r\n','\n')
const digest = text => createHash('sha256').update(text).digest('base64')
const styles = [], scripts = []
const template = asset('index.html')
  .replace(/<link rel="stylesheet" href="\/([\w.-]+)">/g, (_,file)=>{ styles.push(asset(file)); return '' })
  .replace(/<script defer src="\/([\w.-]+)"><\/script>/g, (_,file)=>{ scripts.push(asset(file)); return '' })
const bundle = scripts.join('\n;\n')
const bundlePath = '/demo-' + createHash('sha256').update(bundle).digest('hex') + '.js'
const css = styles.join('\n') + `
#demo-loading ~ * { display:none }
#demo-loading { margin:auto; text-align:center; padding:24px }
#demo-loading p { margin:16px auto; max-width:36em }
`

const script = `(async()=>{
  const error = document.querySelector('#demo-loading p')
  function failed() {
    error.textContent='Магазин временно недоступен. Разрешите cookie и обновите страницу через минуту.'
  }
  try {
    if (location.pathname==='/start' || location.pathname==='/admin' || document.body.hasAttribute('data-new-demo')) {
      const response = await fetch('/session',{method:'POST',headers:{'X-Demo':'1'}})
      if (response.status===429) {
        error.textContent='Запуск временно недоступен. Повторите через '+Math.ceil(Number(response.headers.get('retry-after'))/60)+' мин.'
        return
      }
      if (!response.ok) throw Error()
      const {token,generation} = await response.json()
      if (localStorage.getItem('demoGeneration')!==generation) {
        localStorage.clear()
        localStorage.setItem('demoGeneration',generation)
      }
      if (sessionStorage.getItem('demoSession') !== token) {
        sessionStorage.clear()
      }
      sessionStorage.setItem('demoSession',token)
      sessionStorage.setItem('shopOwner',token)
      history.replaceState(null,'',location.pathname==='/admin' ? '/#orders' : '/#catalog')
    }
    const result = await fetch('/api/shop')
    if (!result.ok) throw Error()
    const app = document.createElement('script')
    app.demoShop = await result.json()
    app.src='${bundlePath}'
    app.onerror=failed
    document.head.append(app)
  } catch { failed() }
})()`

const welcome = template
  .replace('</head>', () => `<style>${css}</style><link rel="preload" as="script" href="${bundlePath}"></head>`)
  .replace('<body>', `<body><section id="demo-loading" role="status"><h1>Мастерская света</h1>
<p>Открываем ваш демо-магазин…</p><a href="https://ideav.ru/internet-magazin.html">Вернуться на сайт</a>
</section>`)
  .replace('</body>', () => `<script>${script}</script></body>`)
const policy = "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'"
const demoPolicy = policy + `; form-action 'self'; style-src 'self' 'sha256-${digest(css)}'; script-src 'self' 'sha256-${digest(script)}'`

async function seed(options) {
  const shop=createShop({...options,cacheEnabled:false})
  try {
    shop.listen(0,'127.0.0.1')
    await once(shop,'listening')
    await populate('http://127.0.0.1:'+shop.address().port,options.token)
  } finally {
    await new Promise(resolve=>shop.close(resolve))
  }
}

export function showcase(now=Date.now, directory=process.env.SHOWCASE_DIR) {
  if (!directory) throw Error('Задайте SHOWCASE_DIR для временных баз демо.')
  mkdirSync(directory,{recursive:true,mode:0o700})
  function registry(action) {
    const db=new DatabaseSync(join(directory,'sessions.sqlite'))
    try { return action(db) }
    finally { db.close() }
  }
  function database(id) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Некорректный идентификатор сессии.')
    return join(directory,id+'.sqlite')
  }
  function options(id,token) {
    return {token,name:'Мастерская света',database:database(id),demoLimit:true,env:{}}
  }
  function expire(db) {
    db.prepare('DELETE FROM attempts WHERE time<=?').run(now()-60000)
    for (const {id} of db.prepare('SELECT id FROM sessions WHERE until<=? AND busy=0').all(now())) {
      for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(database(id)+suffix,{force:true})
      db.prepare('DELETE FROM sessions WHERE id=?').run(id)
    }
  }
  // Только один процесс на каталог. После перезапуска прежних запросов уже нет.
  registry(db=>{
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY, token TEXT NOT NULL, generation TEXT NOT NULL,
        until INTEGER NOT NULL DEFAULT 0, busy INTEGER NOT NULL DEFAULT 1
      ) STRICT;
      CREATE TABLE IF NOT EXISTS attempts (ip TEXT NOT NULL, time INTEGER NOT NULL) STRICT;
      UPDATE sessions SET busy=0 WHERE busy<>0;
    `)
    expire(db)
  })
  function reserve(id,token,generation,ip) {
    return registry(db=>{
      expire(db)
      const {bavail,bsize}=statfsSync(directory)
      if (bavail*bsize < 1024**3) return 60
      const {pending}=db.prepare('SELECT count(*) pending FROM sessions WHERE until=0').get()
      const attempts=db.prepare('SELECT count(*) total,count(*) FILTER(WHERE ip=?) local FROM attempts').get(ip)
      if (attempts.total>=15 || attempts.local>=4 || pending>=3) return 60
      db.prepare('INSERT INTO attempts VALUES (?,?)').run(ip,now())
      db.prepare('INSERT INTO sessions(id,token,generation) VALUES (?,?,?)').run(id,token,generation)
      return 0
    })
  }
  const timer=setInterval(()=>{
    try { registry(expire) }
    catch (error) { console.error('Showcase cleanup failed',error.code) }
  },30000)
  async function handle(req,res) {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Robots-Tag','noindex, nofollow')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',policy)
    if ('https://'+req.headers.host!==origin || (req.headers.origin && req.headers.origin!==origin)) return res.writeHead(403).end()
    const id=req.headers.cookie?.match(/(?:^|;\s*)__Host-shopDemo=([a-f0-9-]{36})(?:;|$)/)?.[1]
    if (req.method==='GET' && req.url===bundlePath)
      return res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',
        'Cache-Control':'public, max-age=31536000, immutable','Cross-Origin-Resource-Policy':'same-origin'}).end(bundle)
    let row=id && registry(db=>db.prepare('SELECT token,generation FROM sessions WHERE id=? AND until>?').get(id,now()))
    if (req.method==='GET' && ['/','/index.html','/start','/admin'].includes(req.url.split('?',1)[0])) {
      res.setHeader('Content-Security-Policy',demoPolicy)
      return res.writeHead(200,{'content-type':'text/html; charset=utf-8'})
        .end(row ? welcome : welcome.replace('<body>','<body data-new-demo>'))
    }
    if (req.method==='POST' && req.url==='/session') {
      if(req.headers.origin!==origin || req.headers['x-demo']!=='1') return res.writeHead(403).end()
      if (!row) {
        const ip=req.headers['x-demo-client'] || req.socket.remoteAddress
        const sid=randomUUID()
        row={token:randomUUID(),generation:randomUUID()}
        const wait=reserve(sid,row.token,row.generation,ip)
        if (wait) return res.writeHead(429,{'Retry-After':String(wait)}).end()
        let until=0
        try {
          await seed(options(sid,row.token))
          until=now()+ttl
        } finally {
          registry(db=>db.prepare('UPDATE sessions SET busy=0,until=? WHERE id=?').run(until,sid))
        }
        res.setHeader('Set-Cookie',cookie+'='+sid+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600')
      }
      return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({token:row.token,generation:row.generation}))
    }
    if(!row){
      return res.writeHead(401,{'content-type':'application/json'}).end(JSON.stringify({error:'Время демо истекло. Откройте демо заново.'}))
    }
    if(!['GET','HEAD'].includes(req.method) && req.headers.origin!==origin) return res.writeHead(403).end()
    delete req.headers.cookie
    if (serveAsset(req,res)) return
    registry(db=>db.prepare('UPDATE sessions SET busy=busy+1 WHERE id=?').run(id))
    try { await serveOnce(options(id,row.token),req,res) }
    finally { registry(db=>db.prepare('UPDATE sessions SET busy=busy-1 WHERE id=?').run(id)) }
  }
  const server=createServer((req,res)=>handle(req,res).catch(error=>{
    console.error('Showcase request failed',error.code)
    if (!res.headersSent) res.writeHead(503).end()
    else if (!res.writableEnded) res.destroy()
  }))
  server.once('close',()=>clearInterval(timer))
  return server
}

if(import.meta.main){
  for (const key of Object.keys(process.env)) if (/^(SHOP_|YOOKASSA_|SMTP_)/.test(key)) delete process.env[key]
  showcase().listen(8792,'127.0.0.1')
}
