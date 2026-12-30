import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { accessSync,existsSync,constants,readFileSync, readdirSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { prepareShop } from './on-demand.mjs'

const secret=()=>randomBytes(32).toString('base64url')
const year=365*86400000
const validId=/^(?:[a-f0-9]{32}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/
const suffix='.domains.ideav.ru'

export function createLK({db,base,now,config,change}){
  if (!config) return
  if (!/^[!-~]{32,128}$/.test(config.key||'')) throw Error('Некорректный ключ ЛК')
  if(!config.routes||!config.registry) throw Error('Проверьте настройки ЛК')
  function preflight(){
    accessSync(config.routes,constants.W_OK|constants.R_OK|constants.X_OK)
    if(!JSON.parse(readFileSync(config.registry,'utf8'))) throw Error('Не читается реестр доменов')
  }
  preflight()
  const auth=Buffer.from('Bearer '+config.key)
  db.exec(`CREATE TABLE IF NOT EXISTS lk_orders(
    purchase TEXT PRIMARY KEY, owner INTEGER NOT NULL, shop TEXT UNIQUE NOT NULL REFERENCES shops(id),
    created INTEGER NOT NULL, paid INTEGER NOT NULL DEFAULT 0
  ) STRICT`)
  const get=db.prepare('SELECT l.*,s.host,s.name,s.paused,s.initialized,s.until FROM lk_orders l JOIN shops s ON s.id=l.shop WHERE purchase=?')
  const byShop=db.prepare('SELECT paid FROM lk_orders WHERE shop=?')
  const paid=id=>byShop.get(id)?.paid>now()
  const managed=id=>!!byShop.get(id)
  // The old in-memory credentials expired at restart. Preserve that boundary.
  db.exec(`CREATE TABLE IF NOT EXISTS lk_access (
    hash TEXT PRIMARY KEY, shop TEXT NOT NULL, kind TEXT NOT NULL, expires INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS lk_access_expiry ON lk_access(expires);
  DELETE FROM lk_access;`)
  const hash=value=>createHash('sha256').update(value).digest('hex')
  const issue=db.prepare('INSERT INTO lk_access VALUES(?,?,?,?)')
  const redeem=db.prepare("DELETE FROM lk_access WHERE hash=? AND shop=? AND kind='ticket' AND expires>?")
  const session=db.prepare("SELECT 1 FROM lk_access WHERE hash=? AND shop=? AND kind='session' AND expires>?")
  const purge=db.prepare('DELETE FROM lk_access WHERE expires<=?')
  function external(host){
    if(!config.registry) return false
    try { return Object.hasOwn(JSON.parse(readFileSync(config.registry,'utf8')),host) }
    catch { return true }
  }
  // Only validated, paid names become edge routes. No PHP parameters enter configuration.
  function sync(){
    purge.run(now())
    const active=new Set()
    let reserved
    try { reserved=JSON.parse(readFileSync(config.registry,'utf8')) } catch { /* fail closed for aliases */ }
    for(const {host,alias} of db.prepare(`SELECT s.host,d.host AS alias FROM lk_orders l
      JOIN shops s ON s.id=l.shop LEFT JOIN shop_domains d ON d.shop=l.shop
      WHERE l.paid>? AND s.until>? AND s.paused=0`).all(now(),now())){
      active.add(host+'.route')
      if(alias && reserved && !Object.hasOwn(reserved,alias)) active.add(alias+'.route')
    }
    const current=new Set(readdirSync(config.routes).filter(s=>/^[a-z0-9.-]+\.route$/.test(s)))
    for(const file of current) if(!active.has(file)) unlinkSync(join(config.routes,file))
    for(const file of active) if(!current.has(file)) writeFileSync(join(config.routes,file),'',{flag:'wx',mode:0o644})
  }
  async function control(req,res){
    const reply=(code,fields={})=>res.writeHead(code,{'content-type':'application/json'}).end(JSON.stringify({ok:code===200,...fields}))
    const got=Buffer.from(req.headers.authorization||'')
    if(req.headers.origin || got.length!==auth.length || !timingSafeEqual(auth,got)) return reply(403)
    if(req.method!=='POST'||req.headers['content-type']?.split(';')[0]!=='application/json') return reply(405)
    let body=''
    req.setEncoding('utf8')
    for await(const part of req){body+=part;if(body.length>2048)return reply(413)}
    const {id,owner,name,until}=JSON.parse(body)
    if(typeof id!=='string'||!validId.test(id)||!Number.isSafeInteger(owner)||owner<1)return reply(400)
    let row=get.get(id)
    if(row && (row.owner!==owner||row.paused))return reply(403)
    if(req.url==='/prepare'){
      preflight()
      if(typeof name!=='string'||!name.trim()||[...name].length>80||/[\x00-\x1f]/.test(name))return reply(400)
      if(row && row.name!==name.trim())return reply(409)
      if(!row){
        const host='shop-'+randomBytes(10).toString('hex')+suffix
        db.exec('BEGIN IMMEDIATE')
        try{
          const item=change({action:'create',host,name,template:'empty',days:1})
          if(!item)throw Error('shop')
          db.prepare('INSERT INTO lk_orders(purchase,owner,shop,created) VALUES(?,?,?,?)').run(id,owner,item.id,now())
          db.prepare('UPDATE shops SET until=? WHERE id=?').run(now()+300000,item.id)
          db.exec('COMMIT')
        }catch(error){db.exec('ROLLBACK');throw error}
        row=get.get(id)
      }
      if(!row.paid && row.until<=now()+30000) {
        db.prepare('UPDATE shops SET until=? WHERE id=?').run(now()+300000,row.shop)
      }
      prepareShop(base,db.prepare('SELECT * FROM shops WHERE id=?').get(row.shop))
      db.prepare('UPDATE shops SET initialized=1 WHERE id=?').run(row.shop)
    }else if(!row)return reply(404)
    else if(req.url==='/activate'){
      if(!row.initialized || !existsSync(join(base,row.shop,'shop.sqlite')))return reply(503)
      const end=until*1000
      if(!Number.isSafeInteger(until)||end<=now()||end>now()+year+300000||(row.paid&&row.paid!==end))return reply(409)
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare('UPDATE lk_orders SET paid=? WHERE purchase=?').run(end,id)
        db.prepare('UPDATE shops SET until=? WHERE id=?').run(end,row.shop)
        db.exec('COMMIT')
      } catch(error){db.exec('ROLLBACK');throw error}
      sync()
    }else if(req.url==='/enter'){
      if(!paid(row.shop)||row.until<=now())return reply(403)
      const ticket=secret()
      issue.run(hash(ticket),row.shop,'ticket',now()+120000)
      return reply(200,{host:row.host,ticket})
    }else return reply(404)
    return reply(200,{host:row.host})
  }
  async function enter(req,res,shop){
    if(req.method!=='POST'||req.headers.origin!=='https://ideav.ru')return res.writeHead(403).end()
    let body=''
    for await(const part of req){body+=part;if(body.length>128)return res.writeHead(413).end()}
    const ticket=new URLSearchParams(body).get('ticket')
    if(!ticket || !paid(shop.id) || !redeem.run(hash(ticket),shop.id,now()).changes)return res.writeHead(403).end()
    const token=secret(), nonce=secret()
    issue.run(hash(token),shop.id,'session',now()+8*3600000)
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer',
      'content-security-policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; frame-ancestors 'none'; base-uri 'none'"})
      .end(`<!doctype html><html lang="ru"><meta charset="utf-8"><title>Кабинет владельца</title>
        <p>Для входа разрешите хранение данных в браузере. <a href="https://ideav.ru/my/?shop=1">Личный кабинет</a></p>
        <script nonce="${nonce}">sessionStorage.setItem('shopOwner','${token}');sessionStorage.setItem('lkShop','1');location.replace('/#orders')</script></html>`)
  }
  function serve(req,res,shop,host){
    if(!byShop.get(shop.id))return false
    if(!paid(shop.id)||shop.paused||shop.until<=now()||(host!==shop.host&&external(host))){
      res.writeHead(404).end()
      return true
    }
    if(req.headers.cookie) {
      const allowed=req.headers.cookie.split(/;\s*/).filter(pair=>/^(?:SHOP1C|__Host-shop-oidc)=/.test(pair))
      if(allowed.length) req.headers.cookie=allowed.join('; ')
      else delete req.headers.cookie
    }
    if(req.url==='/lk-enter'){
      if(host!==shop.host)res.writeHead(403).end()
      else enter(req,res,shop).catch(()=>res.destroy())
      return true
    }
    if(req.url==='/hosting-billing/api'&&req.method!=='GET'){res.writeHead(403).end();return true}
    if(req.headers.authorization?.startsWith('Bearer ')){
      if(host===shop.host && session.get(hash(req.headers.authorization.slice(7)),shop.id,now())){
        const token=JSON.parse(readFileSync(join(base,shop.id,'keys.json'),'utf8')).token
        req.headers.authorization='Bearer '+token
      }else delete req.headers.authorization
    }
    return false
  }
  return {sync,control,serve,paid,external,managed}
}
