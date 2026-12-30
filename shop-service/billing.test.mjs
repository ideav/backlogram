import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createBilling } from './billing.mjs'

const day = 86400000
const config = { HOSTING_BILLING_MODE:'test', HOSTING_BILLING_SHOP_ID:'100001',
  HOSTING_BILLING_SECRET_KEY:'test_local_fixture', HOSTING_BILLING_VAT_CODE:'1' }

async function fixture(t) {
  let time = Date.UTC(2027,0,1)
  const now = ()=>time
  const directory = mkdtempSync(join(tmpdir(),'billing-'))
  const filename = join(directory,'registry.sqlite')
  let db = new DatabaseSync(filename)
  const id = randomUUID()
  const token = randomUUID()
  mkdirSync(join(directory,id))
  writeFileSync(join(directory,id,'keys.json'),JSON.stringify({token}))
  db.exec('CREATE TABLE shops(id TEXT PRIMARY KEY,host TEXT,paused INTEGER,until INTEGER) STRICT')
  db.prepare("INSERT INTO shops VALUES(?,'one.localhost',0,?)").run(id,time)
  const calls = []
  const payments = new Map()
  let override = {}
  const transport = async (url,opts)=>{
    const body = opts.body && JSON.parse(opts.body)
    const key = opts.headers['Idempotence-Key']
    calls.push({url,opts,body,key})
    if (override.http) return new Response(null,{status:override.http})
    if (body && !payments.has(key)) payments.set(key,{
      id:randomUUID(),test:true,metadata:body.metadata,amount:body.amount,recipient:{account_id:'100001'},
      status:'succeeded',paid:true,payment_method:{id:'card-1',saved:true}})
    const result = body ? payments.get(key) : [...payments.values()].find(row=>url.endsWith('/'+row.id))
    if (override.error) throw new Error('Simulated outage')
    if (!result) return new Response(null,{status:404})
    return Response.json({...result,...override})
  }
  let billing = createBilling({db,directory,transport,now,env:config})
  const shop = ()=>db.prepare('SELECT * FROM shops').get()
  const server = createServer((req,res)=>{
    if (!billing.serve(req,res,shop())) res.writeHead(404).end()
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async ()=>{
    await new Promise(resolve=>server.close(resolve))
    await billing.close()
    db.close()
    rmSync(directory,{recursive:true,force:true})
  })
  async function call(data,status=200,auth=token,headers={}) {
    const response = await fetch('http://127.0.0.1:'+server.address().port+'/hosting-billing/api',{
      method:data?'POST':'GET',body:JSON.stringify(data),
      headers:{authorization:'Bearer '+auth,'content-type':'application/json',...headers}
    })
    assert.equal(response.status,status)
    if (status===200) return response.json()
  }
  async function order() {
    const {until,plan,version} = await call()
    return {action:'pay',subscribe:true,agree:true,until,plan,version,email:'test@example.test'}
  }
  return {call,order,calls,payments,shop,now,token,set:date=>{time=date},reply:data=>{override=data},
    pause:flag=>db.prepare('UPDATE shops SET paused=?').run(Number(flag)),
    restart:async (env=config)=>{
      await billing.close()
      db.close()
      db = new DatabaseSync(filename)
      billing = createBilling({db,directory,transport,now,env})
    },
    tick:()=>billing.tick()}
}

test('Подписка · ключ магазина, происхождение, явное согласие и оплата без привязки',async t=>{
  const f = await fixture(t)
  const data = await f.order()
  await f.call(undefined,401,randomUUID())
  await f.call(data,403,f.token,{origin:'https://other.localhost'})
  await f.call({...data,agree:false},409)
  await f.call({...data,email:'invalid'},409)
  await f.call({...data,plan:'other'},409)
  assert.equal(f.calls.length,0)
  const result = await f.call({...data,subscribe:false,agree:false})
  assert.equal(result.auto,false)
  assert.equal(result.until,data.until+365*day)
  assert.equal(f.calls[0].body.save_payment_method,false)
  await f.call(data,409)
  f.set(result.until)
  await f.tick()
  assert.equal(f.calls.length,1)
})

test('Подписка · сохранение после подтверждения, ежегодное продление и отмена',async t=>{
  const f = await fixture(t)
  const data = await f.order()
  f.reply({status:'pending',paid:false,confirmation:{confirmation_url:'https://yoomoney.ru/checkout/test'}})
  const start = await f.call(data)
  assert.equal(start.link,'https://yoomoney.ru/checkout/test')
  assert.equal(start.auto,false)
  assert.equal(start.pending,true)
  assert.equal(f.shop().until,data.until)
  await f.call(data,409)
  assert.equal(f.calls[0].body.save_payment_method,true)
  assert.equal(f.calls[0].body.confirmation.return_url,'https://one.localhost/hosting-billing')
  assert.equal(f.calls[0].body.receipt.customer.email,data.email)
  assert.equal(f.calls[0].opts.redirect,'error')
  assert.deepEqual(f.calls[0].body.amount,{value:'5875.00',currency:'RUB'})
  f.reply({})
  await f.restart()
  await f.tick()
  const paid = await f.call()
  assert.equal(f.calls.at(-1).opts.method,'GET')
  assert.equal(paid.auto,true)
  assert.equal(paid.until,data.until+365*day)
  assert.equal(paid.link,null)
  f.set(paid.until-day-1)
  await f.tick()
  assert.equal(f.calls.length,2)
  f.set(paid.until-day)
  await Promise.all([f.tick(),f.tick()])
  assert.equal(f.calls.length,3)
  assert.equal(f.calls.at(-1).body.payment_method_id,'card-1')
  assert.equal(f.calls.at(-1).body.confirmation,undefined)
  assert.equal(f.shop().until,paid.until+365*day)
  assert.equal(JSON.stringify(await f.call()).includes('card-1'),false)
  await f.call({action:'stop'})
  f.set(f.shop().until)
  await f.restart()
  await f.tick()
  assert.equal(f.calls.length,3)
})

test('Подписка · потерянный ответ, повтор после перезапуска и отказ банка',async t=>{
  const f = await fixture(t)
  f.reply({error:true})
  const pending = await f.call(await f.order())
  assert.equal(pending.state,'retry')
  await f.restart()
  f.reply({})
  await f.tick()
  assert.equal(f.calls[1].key,f.calls[0].key)
  assert.equal(f.calls[1].opts.body,f.calls[0].opts.body)
  assert.equal(f.payments.size,1)
  const until = f.shop().until
  f.set(until)
  f.reply({status:'canceled',paid:false})
  await f.tick()
  await f.tick()
  assert.equal(f.calls.length,3)
  assert.equal(f.shop().until,until)
  assert.equal((await f.call()).consent,false)
})

test('Подписка · просроченный повтор блокируется, сверка требует совпадения суммы и магазина',async t=>{
  const f = await fixture(t)
  f.reply({error:true})
  const data = await f.order()
  await f.call(data)
  f.set(data.until+day)
  await f.tick()
  assert.equal(f.calls.length,1)
  assert.equal((await f.call()).state,'review')
  const query = {action:'lookup',reference:[...f.payments.values()][0].id}
  for (const bad of [{test:false},{amount:{value:'1.00',currency:'RUB'}},{metadata:{subscription:randomUUID()}},
    {recipient:{account_id:'100002'}},{paid:false}]) {
    f.reply(bad)
    assert.equal((await f.call(query)).state,'review')
    assert.equal(f.shop().until,data.until)
  }
  f.reply({})
  assert.equal((await f.call(query)).until,f.now()+365*day)
  assert.ok(f.calls.slice(1).every(c=>c.opts.method==='GET'))
  await f.call(query,409)
})

test('Подписка · отзыв согласия до ответа, выключенный биллинг и пауза',async t=>{
  const f = await fixture(t)
  f.reply({status:'pending',paid:false,confirmation:{confirmation_url:'https://other.example.test/'}})
  const op = await f.call(await f.order())
  assert.equal(op.link,null)
  await f.restart({})
  await f.call({action:'stop'})
  f.reply({})
  await f.tick()
  assert.equal(f.calls.length,1)
  await f.restart()
  await f.tick()
  assert.equal((await f.call()).auto,false)
  await f.call(await f.order())
  const until = f.shop().until
  f.pause(true)
  f.set(until)
  await f.tick()
  assert.equal(f.calls.length,3)
  f.pause(false)
  f.set(until+day)
  await f.tick()
  assert.equal(f.calls.length,3)
  assert.equal((await f.call()).auto,false)
})

test('Подписка · смена платёжного аккаунта не переносит согласие и инвалидирует форму',async t=>{
  const f = await fixture(t)
  const form = await f.order()
  const changed = {...config,HOSTING_BILLING_SHOP_ID:'100002'}
  await f.restart(changed)
  await f.call(form,409)
  assert.equal(f.calls.length,0)
  await f.restart()
  const first = await f.call(form)
  f.set(first.until-day)
  await f.restart(changed)
  await f.tick()
  assert.equal(f.calls.length,1)
  assert.equal((await f.call()).needsConfig,true)
  await f.call({action:'stop'})
  await f.restart()
  await f.tick()
  assert.equal(f.calls.length,1)
})

test('Подписка · нет повторного создания автоплатежа после отзыва при потере ответа',async t=>{
  const f = await fixture(t)
  const first = await f.call(await f.order())
  f.set(first.until-day)
  f.reply({error:true})
  await f.tick()
  assert.equal(f.calls.length,2)
  await f.call({action:'stop'})
  await f.restart()
  f.reply({})
  await f.tick()
  assert.equal(f.calls.length,2)
  assert.equal((await f.call()).state,'review')
  const reference = [...f.payments.values()].at(-1).id
  const result = await f.call({action:'lookup',reference})
  assert.equal(result.until,first.until+365*day)
  assert.equal(result.auto,false)
  assert.equal(f.calls[2].opts.method,'GET')
})


test('Подписка · первичный отказ API и отказ после неопределённого списания обрабатываются раздельно',async t=>{
  const f = await fixture(t)
  f.reply({http:400})
  const rejected = await f.call(await f.order())
  assert.equal(rejected.pending,false)
  assert.equal(rejected.auto,false)
  f.reply({error:true})
  await f.call(await f.order())
  f.reply({http:401})
  await f.tick()
  const check = await f.call()
  assert.equal(check.state,'review')
  assert.equal(check.pending,true)
  assert.equal(check.until,rejected.until)
  await f.call(await f.order(),409)
})


test('Подписка · отзыв и пауза запрещают повтор POST, но сохраняют сверку GET',async t=>{
  for (const scenario of ['stop','pause','once']) {
    const f = await fixture(t)
    f.reply({error:true})
    const order = await f.order()
    if (scenario==='once') order.subscribe = order.agree = false
    await f.call(order)
    if (scenario==='stop') await f.call({action:'stop'})
    else f.pause(true)
    await f.restart()
    f.reply({})
    await f.tick()
    assert.equal(f.calls.length,1)
    assert.equal((await f.call()).state,'review')
    const reference = [...f.payments.values()][0].id
    const paid = await f.call({action:'lookup',reference})
    assert.equal(f.calls[1].opts.method,'GET')
    assert.equal(paid.until,order.until+365*day)
    assert.equal(paid.auto,scenario==='pause')
  }
})

test('Хостинг · продление истёкшей подписки, автоматическое списание после перезапуска и отзыв',async t=>{
  const {startHosting} = await import('./hosting.mjs')
  const {request} = await import('node:http')
  const directory = mkdtempSync(join(tmpdir(),'billing-host-'))
  const token = randomUUID()
  let time = Date.now()
  const charges = []
  async function billingFetch(url,opts) {
    const body = JSON.parse(opts.body)
    charges.push(body)
    return Response.json({id:randomUUID(),amount:body.amount,metadata:body.metadata,
      paid:true,test:true,status:'succeeded',payment_method:{id:'local-card',saved:true}})
  }
  const start = ()=>startHosting({directory,token,billingEnv:config,billingFetch,now:()=>time})
  let host = await start()
  t.after(async()=>{
    await host.close()
    rmSync(directory,{recursive:true,force:true})
  })
  const panel = async data=>(await fetch('http://127.0.0.1:'+host.panelPort+'/shops',{
    headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    method:data?'POST':'GET',body:JSON.stringify(data)
  })).json()
  const domain = 'billing.localhost'
  const {key,id} = await panel({action:'create',name:'Демо',template:'empty',days:1,host:domain})
  function api(data) {
    return new Promise((resolve,reject)=>{
      const req = request({host:'127.0.0.1',port:host.shopPort,path:'/hosting-billing/api',
        method:data?'POST':'GET',headers:{host:domain,authorization:'Bearer '+key,'content-type':'application/json'}
      },async res=>{
        let text = ''
        for await (const chunk of res) text+=chunk
        if (res.statusCode!==200) return reject(new Error(String(res.statusCode)))
        resolve(JSON.parse(text))
      })
      req.on('error',reject)
      req.end(JSON.stringify(data))
    })
  }
  time+=day
  const {until,version,plan} = await api()
  assert.equal(until,time)
  const paid = await api({action:'pay',subscribe:true,agree:true,until,version,plan,email:'a@example.test'})
  assert.equal(paid.until,time+365*day)
  assert.equal(charges[0].save_payment_method,true)
  assert.equal(charges[0].metadata.subscription,id)
  await host.close()
  time = paid.until-day
  host = await start()
  const renewed = (await panel()).shops[0]
  assert.equal(renewed.billing.auto,true)
  assert.equal(renewed.until,paid.until+365*day)
  assert.equal(charges[1].payment_method_id,'local-card')
  await panel({action:'pause',id})
  assert.equal((await api({action:'stop'})).auto,false)
  await panel({action:'resume',id})
  await host.close()
  time = renewed.until
  host = await start()
  assert.equal((await api()).until,time)
  assert.equal(charges.length,2)
})
