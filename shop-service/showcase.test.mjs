import test from 'node:test'
import {createHash} from 'node:crypto'
import {Script} from 'node:vm'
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
        res.setEncoding('utf8')
        let body=''
        for await(const chunk of res) body+=chunk
        resolve({status:res.statusCode,headers:res.headers,body,cookie:res.headers['set-cookie']?.[0].split(';')[0]})
      })
      req.on('error',reject)
      req.end(JSON.stringify(data))
    })
  }
  await t.test('#1303 · первый ответ уже оформлен, скрипты загружаются одним файлом',async()=>{
    const page=await call('/')
    assert.equal(page.status,200)
    assert.equal(page.headers['cache-control'],'no-store')
    assert.match(page.body,/<body data-new-demo><section id="demo-loading"/)
    assert.match(page.body,/<style>[\s\S]*#demo-loading ~ \*[\s\S]*<\/style>.*<link rel="preload" as="script"/)
    assert.doesNotMatch(page.body,/rel="stylesheet"|<script[^>]* src=/)
    const policy=page.headers['content-security-policy']
    assert.doesNotMatch(policy,/unsafe-inline/)
    for(const tag of ['style','script']){
      const content=page.body.split('<'+tag+'>')[1].split('</'+tag+'>')[0]
      assert.ok(policy.includes("'sha256-"+createHash('sha256').update(content).digest('base64')+"'"))
    }
    const path=page.body.match(/href="(\/demo-[a-f0-9]+\.js)"/)[1]
    const js=await call(path)
    assert.equal(js.status,200)
    assert.equal(path,'/demo-'+createHash('sha256').update(js.body).digest('hex')+'.js')
    assert.match(js.headers['cache-control'],/immutable/)
    new Script(js.body)
    for(const url of ['/admin?utm_source=site','/start']) assert.equal((await call(url)).body,page.body)
  })
  assert.equal((await call('/session','','',{},'https://elsewhere.org')).status,403)
  const a=await call('/session','','',{})
  const b=await call('/session','','',{})
  assert.equal(a.status,200)
  const key=JSON.parse(a.body).token
  assert.notEqual(a.cookie,b.cookie)
  const returning=await call('/',a.cookie)
  assert.doesNotMatch(returning.body,/data-new-demo>/)
  assert.ok(!returning.body.includes(key))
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
