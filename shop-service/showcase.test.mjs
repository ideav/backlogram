import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {request} from 'node:http'
import {mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {showcase} from './showcase.mjs'

test('#1278 · отдельная витрина и админка на час', async t=>{
  let now=Date.now()
  const directory=mkdtempSync(join(tmpdir(),'shop-showcase-'))
  let server
  async function restart() {
    if(server) await new Promise(resolve=>server.close(resolve))
    server=showcase(()=>now,directory)
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
  }
  t.after(async()=>{
    if(server) await new Promise(resolve=>server.close(resolve))
    rmSync(directory,{recursive:true,force:true})
  })
  await restart()
  const host='demo-shop.domains.ideav.ru'
  function call(path,cookie='',token='',data,origin='https://'+host) {
    return new Promise((resolve,reject)=>{
      const req=request({host:'127.0.0.1',port:server.address().port,path,method:data?'POST':'GET',
        headers:{host,origin,cookie,authorization:'Bearer '+token,'x-demo':'1','content-type':'application/json'}},async res=>{
        let body=''
        for await(const chunk of res) body+=chunk
        resolve({status:res.statusCode,body,cookie:res.headers['set-cookie']?.[0].split(';')[0]})
      })
      req.on('error',reject)
      req.end(JSON.stringify(data))
    })
  }
  assert.equal((await call('/admin?utm_source=site')).status,200)
  assert.equal((await call('/session','','',{},'https://elsewhere.org')).status,403)
  const a=await call('/session','','',{})
  const b=await call('/session','','',{})
  assert.equal(a.status,200)
  const key=JSON.parse(a.body).token
  assert.notEqual(a.cookie,b.cookie)
  assert.equal((await call('/session',a.cookie,'',{})).body,a.body)
  assert.equal((await call('/api/role',b.cookie,key)).status,401)
  assert.equal((await call('/api/role',a.cookie,key)).status,200)
  assert.equal((await call('/api/products',a.cookie,key,{name:'Кофе',description:'тест',price:5000,stock:1})).status,200)
  await restart()
  assert.equal((await call('/session',a.cookie,'',{})).body,a.body)
  assert.match((await call('/api/shop',a.cookie)).body,/Кофе/)
  assert.doesNotMatch((await call('/api/shop',b.cookie)).body,/Кофе/)
  assert.equal((await call('/session','','',{})).status,200)
  assert.equal((await call('/session','','',{})).status,200)
  assert.equal((await call('/session','','',{})).status,429)
  now+=3599999
  assert.equal((await call('/api/role',a.cookie,key)).status,200)
  now++
  assert.equal((await call('/api/shop',a.cookie)).status,401)
  await restart()
  assert.deepEqual(readdirSync(directory),['sessions.sqlite'])
  const fresh=await call('/session',a.cookie,'',{})
  assert.equal(fresh.status,200)
  assert.notEqual(fresh.cookie,a.cookie)
  assert.notEqual(JSON.parse(fresh.body).generation,JSON.parse(a.body).generation)
})
