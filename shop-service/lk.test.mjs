import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,renameSync,readdirSync,rmSync,mkdirSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {request} from 'node:http'
import {startHosting} from './hosting.mjs'

test('#1278 #6649 ЛК покупка, изоляция, вход, один домен без повторного платежа',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'lk-shop-'))
  const registry=join(directory,'crm.json'),routes=join(directory,'routes'),key=randomUUID()
  let time=Date.now(), answers=[]
  mkdirSync(routes)
  writeFileSync(registry,'{"occupied.example.org":{}}')
  const options={directory,token:randomUUID(),now:()=>time,lkConfig:{registry,routes,key},domainResolver:async()=>answers}
  let service=await startHosting(options)
  t.after(async()=>{await service.close();rmSync(directory,{force:true,recursive:true})})
  const params={owner:123,id:randomUUID().replaceAll('-',''),name:'Мастерская'}
  async function admin(path,data=params,status=200,auth=key){
    const r=await fetch('http://127.0.0.1:'+service.panelPort+'/'+path,{method:'POST',
      headers:{authorization:'Bearer '+auth,'content-type':'application/json'},body:JSON.stringify(data)})
    assert.equal(r.status,status,path)
    return r.json()
  }
  function visit(host,path,body,token='',origin='https://'+host){
    return new Promise((resolve,reject)=>{
      const req=request({host:'127.0.0.1',port:service.shopPort,path,method:body?'POST':'GET',headers:{
        host,origin,authorization:'Bearer '+token,'content-type':typeof body==='string'?'application/x-www-form-urlencoded':'application/json'
      }},async res=>{
        let text=''
        for await(const part of res)text+=part
        resolve({status:res.statusCode,text})
      })
      req.on('error',reject)
      req.end(typeof body==='string'?body:JSON.stringify(body))
    })
  }
  await admin('prepare',params,403,'no')
  const {host}=await admin('prepare')
  assert.equal((await admin('prepare')).host,host)
  assert.equal((await visit(host,'/')).status,404)
  await admin('enter',params,403)
  const order={...params,until:Math.floor(time/1000)+365*86400}
  await admin('activate',{...order,owner:987},403)
  const file=join(directory,readdirSync(directory).find(id=>/^[0-9a-f-]{36}$/.test(id)),'shop.sqlite')
  renameSync(file,file+'.offline')
  await admin('activate',order,503)
  assert.ok(!existsSync(join(routes,host+'.route')))
  renameSync(file+'.offline',file)
  await admin('activate',order)
  await admin('activate',order)
  await admin('activate',{...order,until:order.until+1},409)
  assert.ok(existsSync(join(routes,host+'.route')))
  assert.equal((await visit(host,'/')).status,200)
  await admin('enter',{...params,owner:987},403)
  const enter=ticket=>visit(host,'/lk-enter','ticket='+ticket,'','https://ideav.ru')
  const stale=await admin('enter')
  time+=121000
  assert.equal((await enter(stale.ticket)).status,403)
  const {ticket}=await admin('enter')
  assert.equal((await visit(host,'/lk-enter','ticket='+ticket)).status,403)
  const page=await enter(ticket)
  assert.equal(page.status,200)
  assert.equal((await enter(ticket)).status,403)
  const token=page.text.match(/'shopOwner','([\w-]+)'/)[1]
  assert.equal((await visit(host,'/api/role',undefined,token)).status,200)
  assert.equal((await visit(host,'/api/products',{name:'Кофе',description:'Зёрна',price:12000,stock:4},token)).status,200)
  const otherTicket=await admin('enter')
  for(let i=0;i<5;i++){
    const next={...order,owner:200+i,id:randomUUID().replaceAll('-','')}
    const other=(await admin('prepare',next)).host
    await admin('activate',next)
    assert.equal((await visit(other,'/api/role',undefined,token)).status,401)
    assert.equal((await visit(other,'/lk-enter','ticket='+otherTicket.ticket,'','https://ideav.ru')).status,403)
    const catalog=await visit(other,'/api/shop')
    assert.equal(catalog.status,200)
    assert.doesNotMatch(catalog.text,/Кофе/)
  }
  assert.equal((await enter(otherTicket.ticket)).status,200)
  const domain=(body)=>visit(host,'/hosting-billing/domain',body,token)
  assert.equal((await domain({action:'start',domain:'occupied.example.org'})).status,409)
  const alias='custom.example.org'
  const challenge=JSON.parse((await domain({action:'start',domain:alias})).text).challenge
  answers=[[challenge.token]]
  assert.equal((await domain({action:'verify',domain:alias})).status,200)
  assert.ok(existsSync(join(routes,alias+'.route')))
  assert.equal((await visit(alias,'/')).status,200)
  assert.equal((await visit(alias,'/api/role',undefined,token)).status,401)
  assert.equal((await visit(host,'/hosting-billing/api',{action:'pay'},token)).status,403)
  await service.close()
  await assert.rejects(startHosting({...options,lkConfig:undefined}),/SHOP_LK_KEY_FILE/)
  service=await startHosting(options)
  assert.match((await visit(host,'/api/shop')).text,/Кофе/)
  assert.equal((await admin('activate',order)).host,host)
  assert.equal((await visit(host,'/hosting-billing/domain',undefined,token)).status,401)
  time=order.until*1000
  await admin('enter',params,403)
  assert.equal((await visit(host,'/')).status,404)
})
