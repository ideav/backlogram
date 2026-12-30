import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer,request } from 'node:http'
import { once,EventEmitter } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { supervise } from './ha.mjs'

test('HA · отказ запуска без PID не подвешивает остановку',async ()=>{
  const stop = supervise({launch:()=>{
    const child = new EventEmitter()
    queueMicrotask(()=>{
      child.emit('error',new Error('test spawn failure'))
      child.emit('close',-1)
    })
    return child
  }})
  await stop()
})

test('HA · два диспетчера, два аварийных переключения и повтор заказа без второго резерва', {timeout:60000}, async t=>{
  const directory = mkdtempSync(join(tmpdir(),'ha-'))
  const token = randomUUID()
  const sockets = [createServer(),createServer()]
  for (const s of sockets) await once(s.listen(0,'127.0.0.1'),'listening')
  const [panel,port] = sockets.map(s=>s.address().port)
  for (const s of sockets) await new Promise(resolve=>s.close(resolve))
  const events = []
  const stop = supervise({env:{HOSTING_TOKEN:token,HOSTING_DIR:directory,
    HOSTING_PANEL_PORT:String(panel),HOSTING_SHOP_PORT:String(port)},report:e=>events.push(e)})
  t.after(async ()=>{
    await stop()
    rmSync(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100})
  })
  const active = ()=>events.filter(event=>event.role==='active')
  const waiting = ()=>events.filter(event=>event.role==='waiting')
  async function until(fn) {
    for (let i=0;i<150;i++) {
      if (await fn()) return
      await wait(100)
    }
    assert.fail(JSON.stringify(events))
  }
  const host = 'ha.localhost'
  const admin = async data=>{
    const response = await fetch('http://127.0.0.1:'+panel+'/shops',{method:data?'POST':'GET',
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(data)})
    assert.equal(response.status,200)
    return response.json()
  }
  const visit = (path,data,key)=>new Promise((resolve,reject)=>{
    const req = request({host:'127.0.0.1',port,path,agent:false,method:data?'POST':'GET',
      headers:{host,'content-type':'application/json',authorization:key?'Bearer '+key:''}},async res=>{
      let body=''
      for await (const chunk of res) body+=chunk
      if (res.statusCode!==200 && res.statusCode!==204) return reject(new Error(path+' '+res.statusCode+' '+body))
      resolve(body ? JSON.parse(body) : null)
    })
    req.on('error',reject)
    req.end(data ? JSON.stringify(data) : undefined)
  })
  await until(()=>active().length && waiting().length)
  const owner = await admin({action:'create',host,template:'light',name:'Локальный',days:1})
  const online = async ()=>(await admin()).shops[0].state==='online'
  await until(online)
  const order = {requestId:randomUUID(),name:'Тест',phone:'70000000000',method:'pickup',
    items:[{id:1,quantity:1,price:120000}]}
  const receipt = await visit('/api/orders',order)
  for (let i=1;i<=2;i++) {
    await until(()=>waiting().length>=i)
    assert.equal(active().length,i)
    const pid = active().at(-1).pid
    process.kill(pid,'SIGKILL')
    await until(()=>active().length>i)
    assert.notEqual(active().at(-1).pid,pid)
    await until(online)
    await visit('/.well-known/hosting-health')
    assert.deepEqual(await visit('/api/orders',order),receipt)
    assert.equal((await visit('/api/shop')).products[0].stock,4)
    assert.equal((await visit('/api/orders',null,owner.key)).length,1)
  }
})
