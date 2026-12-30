import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { request } from 'node:http'
import { mkdtempSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { startHosting } from './hosting.mjs'
import { createBilling } from './billing.mjs'

test('#1278 · live terms survive restart without trials and ignore test payments', async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const billing = createBilling({db,env:{}})
  await billing.close()
  const day = 86400000
  const charge = (days,account='live:1')=>db.prepare(`INSERT INTO billing_payments
    (nonce,shop,account,plan,kind,started,deadline,state,applied) VALUES(?,'a',?,'annual','pay',0,0,'succeeded',?)`)
    .run(randomUUID(),account,days*day)
  const until = ()=>db.prepare('SELECT live_until FROM billing_live_terms WHERE shop=?').get('a')?.live_until
  charge(0,'test:1')
  assert.equal(until(),undefined)
  charge(5)
  assert.equal(until(),370*day)
  db.exec("INSERT INTO trials VALUES ('a',0)")
  assert.equal(until(),395*day)
  charge(390)
  assert.equal(until(),760*day)
  charge(750,'test:1')
  assert.equal(until(),760*day)
  charge(800)
  const restarted = createBilling({db,env:{}})
  assert.equal(until(),1165*day)
  await restarted.close()
})

test('#1278 · domain verification, live payments, isolation and routing', async t=>{
  const directory = mkdtempSync(join(tmpdir(),'domains-'))
  const token = randomUUID()
  let time = Date.now(), db, txt = [], onResolve
  const domain = 'my-shop.example.org'
  const service = await startHosting({directory,token,now:()=>time,openRegistry:file=>db=new DatabaseSync(file),
    billingEnv:{HOSTING_TRIAL_ORIGIN:'https://www.example.org',HOSTING_TRIAL_SUFFIX:'shops.example.org'},
    domainResolver:async name=>{
      assert.equal(name,'_integram.'+domain+'.')
      onResolve?.()
      return txt
    }})
  t.after(async()=>{ await service.close(); rmSync(directory,{recursive:true,force:true}) })
  const panel = 'http://127.0.0.1:'+service.panelPort
  async function create(host,status=200) {
    const result = await fetch(panel+'/shops',{method:'POST',
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:JSON.stringify({action:'create',host,name:host,days:10,template:'empty'})})
    assert.equal(result.status,status)
    if (result.ok) return {...await result.json(),host}
  }
  const a = await create('one.shops.example.org')
  const b = await create('two.shops.example.org')
  function visit({host,key},data,status=200,path='/hosting-billing/domain',origin='https://'+host) {
    return new Promise((resolve,reject)=>{
      const req = request({host:'127.0.0.1',port:service.shopPort,path,method:data?'POST':'GET',
        headers:{host,origin,authorization:'Bearer '+key,'content-type':'application/json'}},async res=>{
        let body=''
        for await (const chunk of res) body+=chunk
        if (status!==res.statusCode) return reject(new Error(path+' expected '+status+', got '+res.statusCode+' '+body))
        resolve(body ? JSON.parse(body) : null)
      })
      req.on('error',reject)
      req.end(JSON.stringify(data))
    })
  }
  const cert = async ()=> (await fetch(panel+'/domain-allowed?domain='+domain)).status
  assert.equal((await visit(a)).enabled,false)
  await visit({...a,key:b.key},undefined,401)
  await visit(a,undefined,403,undefined,'https://'+b.host)
  const start={action:'start',domain}
  const verify={action:'verify',domain}
  await visit(a,start,403)
  for (const shop of [a,b]) db.prepare(`INSERT INTO billing_payments
    (nonce,shop,account,plan,kind,started,deadline,state,applied) VALUES(?,?,'test:1','annual','pay',?,?,'succeeded',?)`)
    .run(randomUUID(),shop.id,time,time,time)
  await visit(a,start,403)
  db.exec("UPDATE billing_payments SET account='live:1'")
  for (const invalid of ['a.localhost','http://myshop.ru','test.shops.example.org','www.example.org','127.0.0.1','localhost','a.ru/path']) {
    await visit(a,{...start,domain:invalid},400)
  }
  const first = (await visit(a,start)).challenge
  const second = (await visit(b,start)).challenge
  assert.notEqual(first.token,second.token)
  assert.equal(await cert(),403)
  txt = [[second.token]]
  await visit(a,verify,409)
  time+=11000
  txt = [[first.token.slice(0,5),first.token.slice(5)]]
  onResolve=()=>db.prepare('UPDATE shops SET paused=1 WHERE id=?').run(a.id)
  await visit(a,verify,409)
  db.prepare('UPDATE shops SET paused=0 WHERE id=?').run(a.id)
  onResolve=null
  time+=11000
  assert.equal((await visit(a,verify)).domain,domain)
  assert.equal(await cert(),204)
  await create(domain,409)
  txt = [[second.token]]
  await visit(b,verify,409)
  await visit({...a,host:domain},undefined,403)
  for (let i=0;i<100 && !db.prepare('SELECT initialized FROM shops WHERE id=?').get(a.id).initialized;i++) await sleep(100)
  const shop = await visit({...a,host:domain},undefined,200,'/api/shop')
  assert.equal(shop.name,a.host)
  time+=86400000
  await visit(b,verify,409)
  // A test renewal extends the shop's generic clock, never its paid domain.
  const day=86400000
  db.prepare("UPDATE shops SET until=? WHERE id=?").run(time+730*day,a.id)
  db.prepare(`INSERT INTO billing_payments
    (nonce,shop,account,plan,kind,started,deadline,state,applied) VALUES(?,?,'test:1','annual','pay',?,?,'succeeded',?)`)
    .run(randomUUID(),a.id,time,time,time)
  time+=365*day
  assert.equal((await visit(a)).enabled,false)
  assert.equal(await cert(),403)
  db.prepare('UPDATE shops SET until=? WHERE id=?').run(time+day,a.id)
  time+=10*86400000
  assert.equal(await cert(),403)
  await visit({...a,host:domain},undefined,421,'/api/shop')
  await visit(a,{action:'remove',domain})
  assert.equal((await visit(a)).domain,undefined)
})
