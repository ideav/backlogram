import { mkdirSync, rmSync, statfsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { serveAsset, serveOnce } from './on-demand.mjs'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createShop } from './server.mjs'
import { populate } from './sample.mjs'

const origin = 'https://demo-shop.domains.ideav.ru'
const ttl = 60 * 60 * 1000
const cookie = '__Host-shopDemo'
const welcome = `<!doctype html><html lang="ru"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Магазин Интеграма</title><main><h1>Мастерская света</h1>
<p>Открываем ваш демо-магазин…</p><a href="https://ideav.ru/internet-magazin.html">Вернуться на сайт</a>
</main><script src="/enter.js"></script></html>`
const script = `(async()=>{
  const error = document.querySelector('p')
  try {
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
    if (!(await fetch('/api/shop')).ok) throw Error()
    location.replace(location.pathname==='/admin' ? '/#orders' : '/#catalog')
  } catch {
    error.textContent='Магазин временно недоступен. Разрешите cookie и обновите страницу через минуту.'
  }
})()`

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
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
    if ('https://'+req.headers.host!==origin || (req.headers.origin && req.headers.origin!==origin)) return res.writeHead(403).end()
    const id=req.headers.cookie?.match(/(?:^|;\s*)__Host-shopDemo=([a-f0-9-]{36})(?:;|$)/)?.[1]
    if (req.method==='GET' && ['/start','/admin'].includes(req.url.split('?',1)[0]))
      return res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(welcome)
    if (req.method==='GET' && req.url==='/enter.js')
      return res.writeHead(200,{'content-type':'text/javascript; charset=utf-8'}).end(script)
    let row=id && registry(db=>db.prepare('SELECT token,generation FROM sessions WHERE id=? AND until>?').get(id,now()))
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
      if(req.method==='GET' && req.url==='/') return res.writeHead(302,{location:'/start'}).end()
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
