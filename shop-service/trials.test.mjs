import test from 'node:test'
import assert from 'node:assert/strict'
import {request} from 'node:http'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {setTimeout as delay} from 'node:timers/promises'
import {startHosting} from './hosting.mjs'

test('#1278 · создание по клику, отказ, повтор, изоляция, срок и покупка',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'trial-'))
  const origin='https://landing.example.org'
  let now=Date.now(),db
  const service=await startHosting({directory,token:randomUUID(),now:()=>now,openRegistry:path=>db=new DatabaseSync(path),
    billingFetch:async (_url,opts)=>{
      const {amount,metadata}=JSON.parse(opts.body)
      return Response.json({id:randomUUID(),test:false,metadata,amount,recipient:{account_id:'100001'},status:'succeeded',paid:true})
    },
    billingEnv:{HOSTING_BILLING_MODE:'live',HOSTING_BILLING_SHOP_ID:'100001',HOSTING_BILLING_SECRET_KEY:'live_local_fixture',HOSTING_TRIAL_ORIGIN:origin,HOSTING_TRIAL_SUFFIX:'stores.example.org',HOSTING_TRIAL_LIMIT:'2'}})
  t.after(async()=>{await service.close();rmSync(directory,{recursive:true,force:true})})
  function call(host,path,body,headers={}){
    return new Promise((resolve,reject)=>{
      const req=request({host:'127.0.0.1',port:service.shopPort,path,method:body===undefined?'GET':'POST',
        headers:{host,origin,'x-shop-start':'1',...headers}},async res=>{
        let data=''
        for await(const part of res) data+=part
        resolve({code:res.statusCode,data})
      })
      req.on('error',reject)
      req.end(body)
    })
  }
  const start=async()=>{
    const result=await call('landing.example.org','/shop-start','')
    assert.equal(result.code,201)
    const {url,ticket}=JSON.parse(result.data)
    return {host:new URL(url).host,body:'ticket='+ticket}
  }
  const claim=(row,extra='')=>call(row.host,'/shop-claim'+extra,row.body)
  const count=()=>db.prepare('SELECT count(*) n FROM shops').get().n
  assert.equal((await call('landing.example.org','/shop-start','',{origin:'https://other.org'})).code,403)
  const stale=await start()
  now+=121000
  assert.equal((await claim(stale)).code,403)
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON trials BEGIN SELECT RAISE(ABORT,'fail'); END")
  assert.equal((await claim(await start())).code,503)
  assert.equal(count(),0)
  db.exec('DROP TRIGGER fail')
  const a=await start(),b=await start()
  assert.equal(count(),0)
  assert.equal((await call(b.host,'/shop-claim',a.body)).code,403)
  const response=await claim(a)
  assert.equal(response.code,200)
  const key=response.data.match(/'shopOwner','([\w-]+)'/)[1]
  assert.equal((await claim(a)).code,403)
  const buy=await claim(b,'?buy=1')
  assert.equal(buy.code,200)
  assert.match(buy.data,/if\(true\).*hosting-billing/)
  assert.equal(count(),2)
  assert.equal((await call('landing.example.org','/shop-start','')).code,429)
  const owner=(host,path)=>call(host,path,undefined,{origin:'https://'+host,authorization:'Bearer '+key})
  assert.equal((await owner(b.host,'/hosting-billing/api')).code,401)
  assert.equal(JSON.parse((await owner(a.host,'/hosting-billing/api')).data).until,now+30*86400000)
  for(let i=0;i<80 && (await call(a.host,'/api/shop')).code!==200;i++) await delay(200)
  assert.equal(JSON.parse((await owner(a.host,'/api/role')).data).role,'owner')
  const headers={origin:'https://'+a.host,authorization:'Bearer '+key,'content-type':'application/json'}
  const before=JSON.parse((await owner(a.host,'/hosting-billing/api')).data)
  const {until,plan,version}=before
  const item=await call(a.host,'/api/products',JSON.stringify({name:'Кофе',description:'Тест',price:12000,stock:2}),headers)
  assert.equal(item.code,200)
  const payment=await call(a.host,'/hosting-billing/api',JSON.stringify({action:'pay',until,plan,version,subscribe:false,agree:false,email:''}),headers)
  assert.equal(payment.code,200)
  assert.equal(JSON.parse(payment.data).until,until+365*86400000)
  assert.equal(JSON.parse((await owner(a.host,'/hosting-billing/domain')).data).enabled,true)
  assert.equal(count(),2)
  now+=31*86400000
  assert.match((await call(a.host,'/api/shop')).data,/Кофе/)
  assert.equal((await call(b.host,'/api/shop')).code,503)
  now+=365*86400000
  assert.equal((await call(a.host,'/api/shop')).code,503)
  assert.equal((await owner(a.host,'/hosting-billing/api')).code,200)
})
