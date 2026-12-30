import { randomBytes, timingSafeEqual } from 'node:crypto'
import { Resolver } from 'node:dns/promises'
import { readFileSync } from 'node:fs'
import { isIPv4 } from 'node:net'
import { join } from 'node:path'
import { domainToASCII } from 'node:url'

const dns = new Resolver({ timeout:3000, tries:2 })
const prefix = '_integram.'
const path = '/hosting-billing/domain'
const pattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59}[a-z0-9])$/
const within = (host, zone) => host === zone || host.endsWith('.'+zone)

export function createDomains({ lk, db, directory, now=Date.now, env=process.env, resolveTxt=name=>dns.resolveTxt(name) }) {
  db.exec('CREATE TABLE IF NOT EXISTS shop_domains (shop TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,'+
    'host TEXT UNIQUE, pending TEXT, token TEXT, expires INTEGER, checked INTEGER) STRICT')
  const zones = ['ideav.ru','ideav.online','ideav.pro','integram.io','integram-ai.online','ai2o.ru','ai2o.online','localhost','local','internal','invalid','onion','arpa','test','example',
    env.HOSTING_TRIAL_SUFFIX?.toLowerCase(), URL.parse(env.HOSTING_TRIAL_ORIGIN)?.hostname].filter(Boolean)
  function normalize(input) {
    if (typeof input!=='string' || /[^\p{L}\p{M}0-9.-]/u.test(input)) return ''
    const host = domainToASCII(input)
    if (host.length+prefix.length>253 || !pattern.test(host) || zones.some(zone=>within(host,zone))) return ''
    return host
  }
  const payments = db.prepare('SELECT 1 FROM billing_live_terms WHERE shop=? AND live_until>?')
  const paid = {get:id=>lk?.paid(id)||payments.get(id,now())}
  const active = db.prepare('SELECT 1 FROM shops WHERE id=? AND paused=0 AND until>?')
  const eligible = id=>!!active.get(id,now()) && !!paid.get(id,now())
  const row = id=>db.prepare('SELECT * FROM shop_domains WHERE shop=?').get(id)
  const reserved = host=>!!db.prepare('SELECT 1 FROM shop_domains WHERE host=?').get(host)
  const taken = host=>lk?.external(host) || reserved(host) || !!db.prepare('SELECT 1 FROM shops WHERE host=?').get(host)
  const lookup = host=>{
    if (!host) return
    const shop = db.prepare('SELECT s.* FROM shops s JOIN shop_domains d ON s.id=d.shop WHERE d.host=? AND s.paused=0 AND s.until>?').get(host,now())
    if (shop && paid.get(shop.id,now())) return shop
  }
  const checking = new Set()
  async function api(req,res,s) {
    const {id} = s
    const {token} = JSON.parse(readFileSync(join(directory,id,'keys.json'),'utf8'))
    const expected = Buffer.from('Bearer '+token)
    const auth = Buffer.from(req.headers.authorization || '')
    if (typeof token!=='string' || token.length<24 || auth.length!==expected.length || !timingSafeEqual(auth,expected))
      return res.writeHead(401).end()
    const reply = (code,data)=>res.writeHead(code,{'Content-Type':'application/json'}).end(JSON.stringify(data))
    if (req.method==='POST' && req.headers['content-type']==='application/json') {
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body+=chunk
        if (body.length>1024) return res.writeHead(413).end()
      }
      const {action,domain} = JSON.parse(body)
      const current = row(id)
      if (action==='remove' && current?.host && domain===current.host) {
        db.prepare('DELETE FROM shop_domains WHERE shop=?').run(id)
      } else if (!eligible(id)) return reply(403,{error:'Нужна действующая оплаченная подписка.'})
      else if (action==='start') {
        const host = normalize(domain)
        if (!host) return reply(400,{error:'Укажите свой домен без https://, порта и пути.'})
        if (taken(host)) return reply(409,{error:'Домен уже занят.'})
        db.prepare('INSERT INTO shop_domains(shop,pending,token,expires) VALUES(?,?,?,?) ON CONFLICT(shop) DO UPDATE SET '+
          'pending=excluded.pending, token=excluded.token, expires=excluded.expires')
          .run(id,host,'integram-'+randomBytes(24).toString('hex'),now()+86400000)
      } else if (action==='verify') {
        if (!current?.pending || current.pending!==domain || current.expires<=now())
          return reply(409,{error:'Запросите новую запись TXT.'})
        if (checking.has(id) || (current.checked!=null && current.checked+10000>now()))
          return reply(429,{error:'Подождите 10 секунд перед следующей проверкой.'})
        checking.add(id)
        let answers
        try {
          db.prepare('UPDATE shop_domains SET checked=? WHERE shop=?').run(now(),id)
          answers = await resolveTxt(prefix+domain+'.')
        } catch { answers = [] }
        finally { checking.delete(id) }
        if (!answers.some(parts=>parts.join('')===current.token))
          return reply(409,{error:'Запись TXT пока не найдена. Проверьте имя и значение, затем повторите проверку после обновления DNS.'})
        // No await between the final checks and claim. A challenge may have been
        // replaced or another shop may have claimed this host during DNS lookup.
        if (!eligible(id) || taken(domain) || !db.prepare('UPDATE shop_domains SET host=pending,pending=NULL,token=NULL,expires=NULL '+
          'WHERE shop=? AND pending=? AND token=? AND expires>?').run(id,domain,current.token,now()).changes)
          return reply(409,{error:'Условия привязки изменились. Обновите страницу.'})
      } else return res.writeHead(400).end()
    } else if (req.method!=='GET') return res.writeHead(405).end()
    if(req.method==='POST')lk?.sync()
    const record = row(id)
    const challenge = record?.expires>now() ? {domain:record.pending, name:prefix+record.pending, token:record.token, expires:record.expires} : null
    reply(200,{enabled:eligible(id),domain:record?.host,challenge,ip:isIPv4(env.HOSTING_DOMAIN_IP)?env.HOSTING_DOMAIN_IP:null})
  }
  function serve(req,res,shop) {
    if (req.url!==path) return false
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    const origin = req.headers.origin
    const local = shop.host.endsWith('.localhost') && origin==='http://'+req.headers.host
    if (req.headers.host?.toLowerCase().replace(/:\d+$/,'')!==shop.host ||
      (origin && origin!=='https://'+shop.host && !local)) res.writeHead(403).end()
    else api(req,res,shop).catch(()=>res.writeHead(400).end())
    return true
  }
  return {serve,lookup,reserved}
}
