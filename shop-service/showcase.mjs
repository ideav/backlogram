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
      error.textContent='Сейчас все места заняты. Повторите через '+Math.ceil(Number(response.headers.get('retry-after'))/60)+' мин.'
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

async function instance() {
  const token = randomUUID()
  const shop = createShop({token,name:'Мастерская света',cacheEnabled:false,demoLimit:true})
  const seed=createServer((req,res)=>shop.emit('request',req,res))
  try {
    seed.listen(0,'127.0.0.1')
    await once(seed,'listening')
    await populate('http://127.0.0.1:'+seed.address().port,token)
    return {token,shop,generation:randomUUID()}
  } catch (error) { shop.close(); throw error }
  finally { seed.close() }
}

export function showcase(now=Date.now) {
  const sessions = new Map()
  let inflight=0, recent=[]
  function expire(all=false) {
    for (const [id,row] of sessions) if (all || row.until<=now()) {
      sessions.delete(id)
      row.shop.close()
    }
  }
  const timer=setInterval(expire,30000)
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Robots-Tag','noindex, nofollow')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
    if ('https://'+req.headers.host!==origin || (req.headers.origin && req.headers.origin!==origin)) return res.writeHead(403).end()
    expire()
    const id=req.headers.cookie?.match(/(?:^|;\s*)__Host-shopDemo=([a-f0-9-]{36})(?:;|$)/)?.[1]
    let row=sessions.get(id)
    if (req.method==='GET' && ['/start','/admin'].includes(req.url.split('?',1)[0]))
      return res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(welcome)
    if (req.method==='GET' && req.url==='/enter.js')
      return res.writeHead(200,{'content-type':'text/javascript; charset=utf-8'}).end(script)
    if (req.method==='POST' && req.url==='/session') {
      if(req.headers.origin!==origin || req.headers['x-demo']!=='1') return res.writeHead(403).end()
      if (!row) {
        const ip=req.headers['x-demo-client'] || req.socket.remoteAddress
        recent=recent.filter(item=>now()-item.time<60000)
        if (recent.length>=15 || recent.filter(item=>item.ip===ip).length>=4 || inflight>=3 || sessions.size+inflight>=32) {
          const wait=sessions.size>=32 ? Math.ceil((sessions.values().next().value.until-now())/1000) : 60
          return res.writeHead(429,{'Retry-After':String(wait)}).end()
        }
        inflight++
        recent.push({time:now(),ip})
        try {
          row={...await instance(),until:now()+ttl}
          const sid=randomUUID()
          sessions.set(sid,row)
          res.setHeader('Set-Cookie',cookie+'='+sid+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600')
        } catch { return res.writeHead(503).end() }
        finally { inflight-- }
      }
      return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({token:row.token,generation:row.generation}))
    }
    if(!row){
      if(req.method==='GET' && req.url==='/') return res.writeHead(302,{location:'/start'}).end()
      return res.writeHead(401,{'content-type':'application/json'}).end(JSON.stringify({error:'Время демо истекло. Откройте демо заново.'}))
    }
    if(!['GET','HEAD'].includes(req.method) && req.headers.origin!==origin) return res.writeHead(403).end()
    delete req.headers.cookie
    row.shop.emit('request',req,res)
  })
  server.once('close',()=>{clearInterval(timer); expire(true)})
  return server
}

if(import.meta.main){
  for (const key of Object.keys(process.env)) if (/^(SHOP_|YOOKASSA_|SMTP_)/.test(key)) delete process.env[key]
  showcase().listen(8792,'127.0.0.1')
}
