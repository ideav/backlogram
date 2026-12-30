import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { createServer,request } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'

const domain='fault.localhost'
const day=86400000
async function until(check) {
  for (let i=0;i<160;i++) {
    if (await check()) return
    await delay(75)
  }
  assert.fail('Не дождались изменения состояния узла')
}
function call(port,path,key,data) {
  return new Promise((resolve,reject)=>{
    const panel=path==='/shops'
    const headers={host:panel?'127.0.0.1:'+port:domain,'content-type':'application/json'}
    if (key) headers.authorization='Bearer '+key
    const req=request({host:'127.0.0.1',port,path,agent:false,headers,method:data?'POST':'GET'},async res=>{
      try {
        let body=''
        for await (const part of res) body+=part
        assert.equal(res.statusCode,200,path+' '+res.statusCode)
        resolve(JSON.parse(body))
      } catch(error) { reject(error) }
    })
    req.on('error',reject)
    req.end(data?JSON.stringify(data):undefined)
  })
}

test('Кластер · потеря узла и его диска в момент оплаты, переключение и восстановление реплики',
  {timeout:60000},async t=>{
    const dir=mkdtempSync(join(tmpdir(),'cluster-'))
    const token=randomUUID()
    const nodes=['A','B','C'].map(name=>({name,disk:join(dir,name)}))
    const [a,b,c]=nodes
    const charges=new Map(), attempts=[]
    let attached, generation=0
    // A stable endpoint models the service IP. Never replay a failed POST here.
    const ingress = createServer((req,res)=>{
      const port=attached?.store
      if (!port) return res.writeHead(503).end()
      const upstream=request({host:'127.0.0.1',port,path:req.url,method:req.method,
        agent:false,headers:req.headers},reply=>{
        res.writeHead(reply.statusCode,reply.headers)
        reply.on('error',()=>res.destroy())
        reply.pipe(res)
      })
      upstream.on('error',()=>{
        if (res.headersSent) res.destroy()
        else res.writeHead(502).end()
      })
      res.on('close',()=>upstream.destroy())
      req.pipe(upstream)
    })
    await once(ingress.listen(0,'127.0.0.1'),'listening')
    const servicePort=ingress.address().port
    t.after(async()=>{
      ingress.closeAllConnections()
      await new Promise(resolve=>ingress.close(resolve))
      for (const {child} of nodes) {
        if (child && child.exitCode===null && !child.signalCode) {
          const exited=once(child,'exit')
          child.kill('SIGKILL')
          await exited
        }
      }
      rmSync(dir,{recursive:true,force:true,maxRetries:30,retryDelay:100})
    })

    // Model exclusive attachment and external fencing separately from SQLite locks.
    async function attach(node) {
      assert.ok(!attached,'Том уже подключён')
      assert.equal(node.generation??0,generation,'Устаревшая реплика')
      attached=node
      const child=node.child=fork(new URL('./fixtures-cluster/node.mjs',import.meta.url),[],{
        env:{},execArgv:[],windowsHide:true,stdio:['ignore','inherit','inherit','ipc']
      })
      child.on('message',message=>{
        if (message.panel) Object.assign(node,message)
        if (message.saved) node.saved=message.saved
        if (!message.charge) return
        const {charge,body}=message
        attempts.push({charge,body})
        if (!charges.has(charge)) {
          const {amount,metadata}=JSON.parse(body)
          charges.set(charge,{id:randomUUID(),paid:true,test:true,status:'succeeded',amount,metadata,
            payment_method:{saved:true,id:'simulated-method'}})
        }
        // First host loses the reply after the simulated debit.
        if (node!==a) child.send({payment:charges.get(charge)})
      })
      child.send({directory:node.disk,token})
      await until(()=>node.panel)
    }
    async function checkpoint(...targets) {
      for (const node of targets) {
        attached.child.send({snapshot:node.disk})
        await until(()=>attached.saved===node.disk)
        for (const file of ['registry.sqlite',join(owner.id,'shop.sqlite')]) {
          const db=new DatabaseSync(join(node.disk,file),{readOnly:true})
          try { assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok') }
          finally { db.close() }
        }
        node.generation=generation+1
      }
      attached.generation=++generation
    }
    const admin=data=>call(attached.panel,'/shops',token,data)
    const status=async()=>(await admin()).shops[0]
    const visit=(path,data,key)=>call(servicePort,path,key,data)
    async function fence(failed) {
      assert.equal(failed,attached)
      const lock=join(failed.disk,owner.id,'worker.lock.sqlite')
      const exited=once(failed.child,'exit')
      failed.child.kill('SIGKILL')
      await exited
      await until(()=>{
        // A terminated orphan may still have a PID. Its OS lock must be gone.
        const probe=new DatabaseSync(lock)
        try {
          probe.exec('BEGIN EXCLUSIVE; ROLLBACK')
          return true
        } catch (error) {
          if (error.errcode===5) return false
          throw error
        } finally { probe.close() }
      })
      attached=null
      await assert.rejects(visit('/api/shop'),/503/)
    }
    await attach(a)
    const owner=await admin({action:'create',host:domain,template:'light',name:'Тест',days:5})
    await until(async()=>(await status()).state==='online')
    const order={requestId:randomUUID(),name:'Тест',phone:'70000000000',method:'pickup',
      items:[{id:1,quantity:1,price:120000}]}
    const receipt=await visit('/api/orders',order)
    const billing='/hosting-billing/api'
    const {until:original,plan,version}=await visit(billing,null,owner.key)
    const lost=visit(billing,{action:'pay',subscribe:true,agree:true,plan,version,until:original},owner.key)
      .then(()=>false,()=>true)
    await until(()=>charges.size===1)
    await checkpoint(b,c)
    await assert.rejects(attach(b),/уже подключён/)
    const start=performance.now()
    await fence(a)
    assert.ok(await lost)
    await attach(b)
    await until(async()=>{
      const row=await status()
      return row.state==='online' && row.billing.auto && !row.billing.pending
    })
    t.diagnostic('A → B, мс с изоляцией и запуском магазина: '+Math.round(performance.now()-start))
    assert.equal(attempts.length,2)
    assert.deepEqual(attempts[0],attempts[1])
    assert.equal(charges.size,1)
    assert.equal((await status()).until,original+365*day)
    const recovered=await visit(billing,null,owner.key)
    assert.equal(recovered.history.length,1)
    assert.equal(recovered.history[0].reference,charges.get(attempts[0].charge).id)
    assert.equal(recovered.history[0].state,'succeeded')
    assert.deepEqual(await visit('/api/orders',order),receipt)
    assert.equal((await visit('/api/shop')).products[0].stock,4)
    assert.equal((await visit('/api/orders',null,owner.key)).length,1)

    // C missed writes on B. Rebuild it from the current state without using A.
    await visit('/api/orders',{...order,requestId:randomUUID()})
    c.disk=join(dir,'C-rebuilt')
    await checkpoint(c)
    await fence(b)
    await assert.rejects(attach(a),/Устаревшая/)
    await attach(c)
    await until(async()=>(await status()).state==='online')
    assert.equal((await visit('/api/shop')).products[0].stock,3)
    assert.equal((await visit('/api/orders',null,owner.key)).length,2)
    assert.equal((await status()).until,original+365*day)
    assert.equal(attempts.length,2)
    const done=once(c.child,'exit')
    c.child.send({stop:true})
    await done
  })
