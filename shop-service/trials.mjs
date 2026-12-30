import { randomBytes } from 'node:crypto'

const secret = () => randomBytes(32).toString('base64url')
function page(res, title, content, script, target = "'none'") {
  const nonce = secret()
  res.writeHead(200, {
    'content-type':'text/html; charset=utf-8',
    'content-security-policy':"default-src 'none'; connect-src 'self'; style-src 'nonce-"+nonce+"'; script-src 'nonce-"+nonce+"'; frame-ancestors 'none'; base-uri 'none'; form-action "+target,
    'x-robots-tag':'noindex',
  }).end(`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${title}</title><style nonce="${nonce}">
    body{background:#f0f6ff;color:#15253e;font:17px/1.55 system-ui;margin:0;padding:6vw}
    main{max-width:32rem;margin:9vh auto;padding:clamp(20px,5vw,48px);background:white;border-radius:24px;box-shadow:0 16px 45px #12386912}
    h1{margin:0;font-size:clamp(25px,5vw,36px)}button,a{color:#075edf;font:inherit;cursor:pointer}
    button{color:white;background:#075edf;border:0;border-radius:12px;padding:12px 20px}button:disabled{display:none}
    code{overflow-wrap:anywhere}</style><main><h1>${title}</h1>${content}</main><script nonce="${nonce}">${script}</script></html>`)
}

export function createTrials({db, now, env=process.env, change, reconcile}) {
  const suffix = env.HOSTING_TRIAL_SUFFIX
  const origin = env.HOSTING_TRIAL_ORIGIN
  if (!suffix && !origin) return () => false
  const limit = Number(env.HOSTING_TRIAL_LIMIT || 10)
  const local = suffix === 'localhost' && /^http:\/\/localhost:\d+$/.test(origin)
  if (!Number.isInteger(limit) || limit < 1 || !origin || !suffix || (!local &&
    (!/^https:\/\/[a-z0-9.-]+$/.test(origin) || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(suffix) || suffix.length > 220)))
    throw new Error('Проверьте HOSTING_TRIAL_ORIGIN, HOSTING_TRIAL_SUFFIX и HOSTING_TRIAL_LIMIT')
  const site = new URL(origin)
  const target = site.protocol+'//*.'+suffix+site.port.replace(/^(.+)$/,':$1')
  const tickets = new Map()
  const count = db.prepare(`SELECT count(*) n FROM trials t JOIN shops s ON t.shop=s.id WHERE s.until>?
    AND NOT EXISTS (SELECT 1 FROM billing_live_terms p WHERE p.shop=t.shop AND p.live_until>?)`)
  function start(req,res) {
    if (req.method==='GET') {
      const buy = req.url.endsWith('?buy=1')
      return page(res,'Ваш магазин','<p id="status">Готовим магазин…</p><button id="start">Открыть магазин</button>',`
        const statusEl=document.querySelector('#status'), button=document.querySelector('#start')
        async function openShop(){
          button.disabled=true
          try {
            const result=await fetch('/shop-start',{method:'POST',headers:{'X-Shop-Start':'1'}})
            if(result.status===429){
              statusEl.textContent='Все пробные места заняты. Попробуйте позже.'
              button.disabled=false
              return
            }
            if(!result.ok) throw Error()
            const {url,ticket}=await result.json()
            const form=document.createElement('form')
            form.method='post'
            form.action=url+'/shop-claim${buy?'?buy=1':''}'
            const field=document.createElement('input')
            field.type='hidden'; field.name='ticket'; field.value=ticket
            form.append(field);document.body.append(form)
            sessionStorage.setItem('trialUrl',url)
            form.submit()
          } catch {
            statusEl.textContent='Не удалось открыть магазин. Разрешите хранение данных в браузере и повторите попытку позже.'
            button.disabled=false
          }
        }
        button.onclick=openShop
        const previous=sessionStorage.getItem('trialUrl')
        if(previous && new URL(previous).hostname.endsWith('.${suffix}') && new URL(previous).protocol==='${site.protocol}'){
          const link=document.createElement('a')
          link.href=previous+'${buy?'/hosting-billing':'/'}'
          link.textContent='${buy?'Купить для своего магазина':'Вернуться в магазин'}'
          statusEl.replaceChildren(link)
          button.textContent='Создать другой магазин'
        } else if(${req.headers['sec-fetch-site']==='same-origin'}) openShop()
        else statusEl.textContent='30 дней бесплатно. Оплата только по вашему решению.'
      `,target)
    }
    if(req.method!=='POST'||req.headers.origin!==origin||req.headers['x-shop-start']!=='1') return res.writeHead(403).end()
    for(const [key,row] of tickets) if(row.expires<=now()) tickets.delete(key)
    if(tickets.size>=limit || count.get(now(),now()).n>=limit) return res.writeHead(429).end()
    const host = 'shop-'+randomBytes(10).toString('hex')+'.'+suffix
    const ticket=secret()
    tickets.set(host,{ticket,expires:now()+120000})
    res.writeHead(201,{'content-type':'application/json'}).end(JSON.stringify({url:origin.replace(site.hostname,host),ticket}))
  }

  async function claim(req,res,host) {
    if(req.method!=='POST'||req.headers.origin!==origin) return res.writeHead(403).end()
    let data=''
    for await(const part of req) {
      data+=part
      if(data.length>128) return res.writeHead(413).end()
    }
    const row=tickets.get(host)
    if(!row||row.expires<=now()||data!=='ticket='+row.ticket) return res.writeHead(403).end()
    tickets.delete(host)
    if(count.get(now(),now()).n>=limit) return res.writeHead(429).end()
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = change({action:'create',host,days:30,template:'light',name:'Мой магазин'})
      if(!result) throw Error('Не удалось создать магазин')
      db.prepare('INSERT INTO trials VALUES(?,?)').run(result.id,now())
      db.exec('COMMIT')
      row.key=result.key
    } catch {
      db.exec('ROLLBACK')
      return res.writeHead(503).end()
    }
    reconcile()
    page(res,'Магазин создан',`<details><summary>Адрес и ключ владельца</summary>
      <code>${host} · ${row.key}</code></details><p id="message">Открываем магазин…</p><a href="/">Витрина</a> · <a href="/hosting-billing">Купить</a>`,`
      sessionStorage.setItem('shopOwner','${row.key}')
      async function ready(){
        if(${req.url.endsWith('?buy=1')}) return location.replace('/hosting-billing')
        for(let i=0;i<40;i++){
          try { if((await fetch('/api/shop',{cache:'no-store'})).ok) return location.replace('/') } catch {}
          await new Promise(done=>setTimeout(done,500))
        }
        document.querySelector('#message').textContent='Запуск занимает больше времени. Сохраните ключ и откройте витрину чуть позже.'
      }
      ready()
    `)
  }
  function serve(req,res,host) {
    const gateway=req.headers.host===site.host && ['/shop-start','/shop-start?buy=1'].includes(req.url)
    if(!gateway && !['/shop-claim','/shop-claim?buy=1'].includes(req.url)) return false
    res.setHeader('cache-control','no-store')
    res.setHeader('referrer-policy','origin')
    try {
      if(gateway) start(req,res)
      else claim(req,res,host).catch(()=>res.destroy())
    } catch { res.writeHead(503).end() }
    return true
  }
  serve.pending = host => tickets.get(host)?.expires > now()
  return serve
}
