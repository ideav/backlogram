import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const day = 86400000
const period = 365 * day
const retryWindow = 23 * 3600000
const amount = { value:'5875.00', currency:'RUB' }
const plan = 'annual-365-587500-v1'
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value)
const path = '/hosting-billing'
const assets = new Map(['html','js','css'].map(ext=>[
  ext === 'html' ? path : path+'.'+ext,
  {content:readFileSync(join(import.meta.dirname,'hosting','billing.'+ext)), type:ext==='js'?'javascript':ext}
]))

export function createBilling({ db, now=Date.now, directory, env=process.env, transport=fetch }) {
  const { HOSTING_BILLING_MODE:mode, HOSTING_BILLING_SHOP_ID:store, HOSTING_BILLING_SECRET_KEY:secret } = env
  const vat = Number(env.HOSTING_BILLING_VAT_CODE || 0)
  const enabled = !!mode
  if (enabled && (!['test','live'].includes(mode) || !/^\d{1,30}$/.test(store || '') ||
    !(mode === 'test' ? /^test_[!-~]+$/ : /^live_[!-~]+$/).test(secret || '') ||
    !Number.isInteger(vat) || vat<0 || vat>12)) throw new Error('Проверьте HOSTING_BILLING_*')
  const account = mode+':'+store
  db.exec(`
    CREATE TABLE IF NOT EXISTS billing_consent(
      shop TEXT PRIMARY KEY, account TEXT NOT NULL, plan TEXT NOT NULL, accepted INTEGER NOT NULL,
      email TEXT, method TEXT, stopped INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS billing_payments(
      nonce TEXT PRIMARY KEY, shop TEXT NOT NULL, account TEXT NOT NULL, plan TEXT NOT NULL,
      kind TEXT NOT NULL, started INTEGER NOT NULL, deadline INTEGER NOT NULL,
      payload TEXT, reference TEXT UNIQUE, state TEXT NOT NULL, link TEXT,
      accepted INTEGER, stopped INTEGER, applied INTEGER, fiscal TEXT
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS billing_open ON billing_payments(shop) WHERE applied IS NULL;
    CREATE INDEX IF NOT EXISTS billing_history ON billing_payments(shop,started DESC);
    CREATE TABLE IF NOT EXISTS trials (shop TEXT PRIMARY KEY, created INTEGER NOT NULL) STRICT;
    -- Calculate paid access independently from administrative or test extensions.
    -- Each live charge covers one year from the later of payment or prior expiry.
    -- For each possible starting point count that payment and all later ones.
    CREATE VIEW IF NOT EXISTS billing_live_terms AS
      SELECT shop, max(base + years * ${period}) AS live_until FROM (
        SELECT p.shop, max(p.applied,coalesce(t.created + 30 * ${day},0)) AS base,
          row_number() OVER (PARTITION BY p.shop ORDER BY p.applied DESC,p.rowid DESC) AS years
        FROM billing_payments p LEFT JOIN trials t ON t.shop=p.shop
        WHERE p.account GLOB 'live:*' AND p.state='succeeded' AND p.applied IS NOT NULL
      ) GROUP BY shop
  `)
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const shop = id => db.prepare('SELECT * FROM shops WHERE id=?').get(id)
  const current = id => db.prepare('SELECT * FROM billing_payments WHERE shop=? AND applied IS NULL').get(id)
  const consent = id => db.prepare('SELECT * FROM billing_consent WHERE shop=? AND stopped IS NULL').get(id)
  const latest = id => db.prepare('SELECT * FROM billing_payments WHERE shop=? ORDER BY rowid DESC LIMIT 1').get(id)
  const pending = id => !!current(id)
  const matches = row => enabled && row.account === account && row.plan === plan

  function stop(id) {
    db.prepare('UPDATE billing_payments SET stopped=? WHERE shop=? AND accepted IS NOT NULL AND stopped IS NULL').run(now(),id)
    db.prepare('UPDATE billing_consent SET stopped=?,method=NULL,email=NULL WHERE shop=? AND stopped IS NULL').run(now(),id)
  }
  function status(id) {
    const c = consent(id)
    const op = latest(id)
    return { enabled, test:mode==='test', auto:!!c?.method, consent:!!c, pending:!!op && op.applied===null,
      state:op?.state, fiscal:op?.fiscal, needsConfig:!!((c && !matches(c)) || (op?.payload && !matches(op))) }
  }
  const version = id => createHash('sha256')
    .update([id,plan,account,vat,latest(id)?.nonce].join(':')).digest('hex')
  function details(id) {
    const s = shop(id)
    const last = latest(id)
    return { ...status(id), host:s.host, paused:!!s.paused, until:s.until, plan,
      version:version(id), link:last?.link, reference:last?.reference, receipt:!!vat,
      next:s.until-day, history:db.prepare(`SELECT started,kind,state,reference,fiscal FROM billing_payments
        WHERE shop=? ORDER BY rowid DESC LIMIT 10`).all(id) }
  }
  function begin(s, kind, email, accepted) {
    const automatic = kind === 'auto'
    const method = automatic ? consent(s.id).method : null
    const nonce = automatic
      ? createHash('sha256').update([account,plan,s.id,s.until].join(':')).digest('hex')
      : randomUUID()
    const payload = {
      amount, capture:true, description:'Доступ к магазину ' + s.host.slice(0,85) + ' на 365 дней',
      metadata:{ subscription:s.id, operation:nonce, plan },
      ...(automatic ? { payment_method_id:method } : {
        save_payment_method:kind === 'subscribe',
        confirmation:{ type:'redirect', return_url:'https://'+s.host+path }
      })
    }
    if (vat) payload.receipt = {
      customer:{email}, items:[{description:'Доступ к магазину на 365 дней',quantity:'1.00',
        amount,vat_code:vat,payment_mode:'full_payment',payment_subject:'service'}]
    }
    db.prepare(`INSERT INTO billing_payments(nonce,shop,account,plan,kind,started,deadline,payload,state,accepted)
      VALUES(?,?,?,?,?,?,?,?,'creating',?)`).run(nonce,s.id,account,plan,kind,now(),s.until,JSON.stringify(payload),accepted)
    return current(s.id)
  }
  function change(id,data) {
    return atomic(()=>{
      const s = shop(id)
      if (!s || !data || typeof data !== 'object') return false
      if (data.action==='stop') {
        stop(id)
        return true
      }
      if (data.action!=='pay' || !enabled || s.paused || pending(id) || consent(id) ||
        data.until!==s.until || data.plan!==plan || data.version!==version(id) ||
        typeof data.subscribe!=='boolean' || (data.subscribe && data.agree!==true)) return false
      if (vat && (typeof data.email!=='string' || data.email.length>200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))) return false
      const accepted = data.subscribe ? now() : null
      if (data.subscribe) db.prepare(`INSERT OR REPLACE INTO billing_consent(shop,account,plan,accepted,email)
        VALUES(?,?,?,?,?)`).run(id,account,plan,accepted,vat?data.email:null)
      begin(s,data.subscribe?'subscribe':'once',data.email,accepted)
      return true
    })
  }
  function mark(op,state) {
    db.prepare('UPDATE billing_payments SET state=?,link=NULL WHERE nonce=? AND applied IS NULL').run(state,op.nonce)
  }
  function reject(op) {
    atomic(()=>{
      stop(op.shop)
      db.prepare("UPDATE billing_payments SET state='canceled',payload=NULL,applied=? WHERE nonce=? AND applied IS NULL")
        .run(now(),op.nonce)
    })
  }
  function apply(op,result) {
    const id = op.shop
    const s = shop(id)
    if (current(id)?.nonce!==op.nonce) return
    const ok = result.status==='succeeded'
    const canceled = result.status==='canceled'
    const valid = validId(result.id) && (!op.reference || result.id===op.reference) &&
      result.metadata?.subscription===id && result.metadata.operation===op.nonce && result.metadata.plan===plan &&
      result.test===(mode==='test') && result.amount?.value===amount.value && result.amount.currency===amount.currency &&
      (!result.recipient || result.recipient.account_id===store) &&
      (result.status==='pending' || (ok && result.paid===true) || (canceled && result.paid===false)) &&
      (!ok || !result.refunded_amount || result.refunded_amount.value==='0.00') && op.deadline===s.until
    if (!valid) return mark(op,'review')
    const link = result.confirmation?.confirmation_url
    const url = URL.parse(typeof link==='string'?link:'')
    const redirect = url?.protocol==='https:' && !url.username && !url.password &&
      ['yoomoney.ru','yookassa.ru'].includes(url.hostname) && !url.port
    if (!ok && !canceled) {
      db.prepare("UPDATE billing_payments SET state='pending',reference=?,link=? WHERE nonce=?")
        .run(result.id,redirect?url.href:null,op.nonce)
      return
    }
    if (ok) {
      db.prepare('UPDATE shops SET until=? WHERE id=?').run(Math.max(s.until,now())+period,id)
      const method = result.payment_method
      if (op.kind==='subscribe' && method?.saved===true && validId(method.id))
        db.prepare('UPDATE billing_consent SET method=? WHERE shop=? AND stopped IS NULL AND accepted=?')
          .run(method.id,id,op.accepted)
      else if (op.kind==='subscribe' || (op.kind==='auto' && method?.saved===false)) stop(id)
    } else stop(id)
    db.prepare(`UPDATE billing_payments SET state=?,reference=?,link=NULL,payload=NULL,applied=?,fiscal=?
      WHERE nonce=?`).run(result.status,result.id,now(),result.receipt_registration || null,op.nonce)
  }

  const running = new Map()
  let closed = false, timer
  async function processPayment(op, lookup) {
    if (!matches(op) || closed) return
    const reference = op.reference || lookup
    const creating = !reference
    const first = op.state==='creating'
    if (creating && (now()<op.started || now()-op.started>=retryWindow ||
        shop(op.shop).paused || (op.kind!=='once' && consent(op.shop)?.accepted!==op.accepted) ||
        (op.kind==='auto' && now()-op.deadline>=retryWindow))) {
      if (first) reject(op)
      else mark(op,'review')
      return
    }
    if (first) mark(op,'sending')
    const headers = {Authorization:'Basic '+Buffer.from(store+':'+secret).toString('base64')}
    if (creating) Object.assign(headers,{'Content-Type':'application/json','Idempotence-Key':op.nonce})
    try {
      const response = await transport('https://api.yookassa.ru/v3/payments'+(creating?'':'/'+reference),{
        method:creating?'POST':'GET',headers,body:creating?op.payload:undefined,
        redirect:'error',signal:AbortSignal.timeout(15000)
      })
      if (!response.ok) {
        // Only a definitive refusal on the very first POST can retire this key.
        if (first && [400,401,403].includes(response.status)) reject(op)
        else if (!lookup) mark(op,response.status>=400 && response.status<500 && response.status!==429?'review':'retry')
        return
      }
      const result = await response.json()
      atomic(()=>apply({...op,reference},result))
    } catch {
      // A failed POST may already have charged the customer. Keep the same payload and key.
      if (!lookup) mark(op,'retry')
    }
  }
  function dispatch(op, lookup) {
    if (running.has(op.shop)) return running.get(op.shop)
    const job = processPayment(op,lookup).finally(()=>running.delete(op.shop))
    running.set(op.shop,job)
    return job
  }
  let polling
  function tick() {
    return polling ??= run().finally(()=>{polling=undefined})
  }
  async function run() {
    if (!enabled || closed) return
    const due = db.prepare(`SELECT s.id FROM shops s JOIN billing_consent c ON c.shop=s.id
      WHERE c.method IS NOT NULL AND c.stopped IS NULL AND s.until<=?`).all(now()+day)
    for (const {id} of due) {
      if (pending(id)) continue
      const c = consent(id), s = shop(id)
      if (s.until<=now()-retryWindow) atomic(()=>stop(id))
      else if (!s.paused && matches(c) && (!vat || c.email)) atomic(()=>begin(s,'auto',c.email,c.accepted))
    }
    const queue = db.prepare("SELECT * FROM billing_payments WHERE applied IS NULL AND state!='review'").all()
    for (let i=0; i<queue.length && !closed; i+=4) {
      await Promise.all(queue.slice(i,i+4).map(op=>{
        const live = current(op.shop)
        if (live?.nonce!==op.nonce || live.state==='review') return
        return dispatch(live)
      }))
    }
  }
  function start() {
    if (!enabled || timer || closed) return
    const poll = () => tick().catch(()=>console.error('Не удалось выполнить сверку подписок.'))
    timer = setInterval(poll,60000)
    poll()
  }
  async function close() {
    closed = true
    clearInterval(timer)
    await Promise.allSettled([polling,...running.values()])
  }

  async function api(req,res,s) {
    const {id} = s
    const {token} = JSON.parse(readFileSync(join(directory,id,'keys.json'),'utf8'))
    const expected = Buffer.from('Bearer '+token)
    const auth = Buffer.from(req.headers.authorization || '')
    if (typeof token!=='string' || token.length<24 || auth.length!==expected.length || !timingSafeEqual(auth,expected))
      return res.writeHead(401).end()
    if (req.method==='POST' && req.headers['content-type']==='application/json') {
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body+=chunk
        if (body.length>4096) return res.writeHead(413).end()
      }
      const data = JSON.parse(body)
      if (closed) return res.writeHead(503).end()
      if (data?.action==='lookup') {
        const op = current(id)
        if (!op || op.state!=='review' || !validId(data.reference) || !matches(op) ||
          (op.reference && op.reference!==data.reference)) return res.writeHead(409).end()
        await dispatch(op,data.reference)
      } else {
        if (!change(id,data)) return res.writeHead(409).end()
        if (data.action==='pay') await dispatch(current(id))
      }
    } else if (req.method!=='GET') return res.writeHead(405).end()
    if (!closed) res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(details(id)))
    else res.writeHead(503).end()
  }
  function serve(req,res,s) {
    if (req.url!==path+'/api' && !assets.has(req.url)) return false
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Cache-Control','no-store')
    if (assets.has(req.url)) {
      const {content,type} = assets.get(req.url)
      if (req.method!=='GET') res.writeHead(405).end()
      else res.writeHead(200,{'Content-Type':'text/'+type+'; charset=utf-8'}).end(content)
    } else {
      const origin = req.headers.origin
      const local = s.host.endsWith('.localhost') && origin==='http://'+req.headers.host
      if (origin && origin!=='https://'+s.host && !local) res.writeHead(403).end()
      else api(req,res,s).catch(()=>res.writeHead(400).end())
    }
    return true
  }
  return {start,close,tick,status,pending,serve}
}
