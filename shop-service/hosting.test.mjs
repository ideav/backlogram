import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { request } from 'node:http'
import { mkdirSync,copyFileSync,mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { startHosting } from './hosting.mjs'

test('hosting #1278 · provisioning, isolation, recovery, suspension and renewal', async t => {
  const directory = mkdtempSync(join(tmpdir(),'tenant-'))
  const token = 'test-hosting-secret-0000000000'
  let time = Date.now()
  const start = () => startHosting({ directory, token, now:() => time })
  let service = await start()
  t.after(async () => {
    await service.close()
    rmSync(directory, {recursive:true, force:true})
  })
  function panel(data, auth=token) {
    return fetch('http://127.0.0.1:' + service.panelPort + '/shops', {
      headers:{ authorization:'Bearer ' + auth, 'content-type':'application/json' },
      method:data ? 'POST' : 'GET', body:JSON.stringify(data)
    })
  }
  const shops = async () => (await (await panel()).json()).shops
  const one = 'one.localhost'
  const two = 'two.localhost'
  function visit(host, path='/api/shop', key='', data) {
    return new Promise((resolve,reject) => {
      const req = request({ host:'127.0.0.1', port:service.shopPort, path, method:data ? 'POST':'GET',
        headers:{ host, authorization:'Bearer ' + key, 'content-type':'application/json', 'x-forwarded-host':two }
      }, async res => {
        let body = ''
        res.setEncoding('utf8')
        for await (const chunk of res) body += chunk
        resolve({ code:res.statusCode, body })
      })
      req.on('error', reject)
      req.end(JSON.stringify(data))
    })
  }
  async function online(oldPid) {
    for (let i=0; i<100; i++) {
      const rows = await shops()
      if (rows.every(row => row.state === 'online' && row.pid !== oldPid)) return rows
      await delay(150)
    }
    assert.fail(JSON.stringify(await shops()))
  }
  const plan = { action:'create', name:'Свет', template:'light', days:1, host:one }
  assert.equal((await panel(plan,'wrong')).status,401)
  assert.equal((await panel({...plan, host:'../a'})).status,409)
  const a = await (await panel(plan)).json()
  assert.equal((await panel({...plan, host:one.toUpperCase()})).status,409)
  const b = await (await panel({...plan, host:two, template:'empty', name:'Другой', days:7})).json()
  const [first, second] = await online()
  assert.notEqual(first.pid,second.pid)
  assert.notEqual(a.key,b.key)
  assert.ok(!JSON.stringify(first).includes(a.key))
  assert.equal((await panel(undefined,a.key)).status,401)
  assert.equal((await visit('unknown.localhost')).code,421)
  assert.equal((await visit(two,'/shops', token)).code,404)
  assert.equal(JSON.parse((await visit(two)).body).products.length,0)
  assert.equal(JSON.parse((await visit(one)).body).products.length,1)
  assert.match((await visit(one,'/sitemap.xml')).body,/https:\/\/one\.localhost/)
  assert.equal((await visit(one,'/api/orders',a.key)).code,200)
  assert.ok([401,403].includes((await visit(two,'/api/orders',a.key)).code))
  assert.equal((await visit(one,'/api/pages',a.key,{slug:'new', title:'Тест', text:'Описание'})).code,200)
  if (process.env.TEST_CML_31_BASIC_DIR) {
    const order=await visit(one,'/api/orders','',{requestId:randomUUID(),name:'Заказчик',phone:'70000000000',
      method:'pickup',items:[{id:1,quantity:1,price:120000}]})
    assert.equal(order.code,200,order.body)
  }
  process.kill(first.pid)
  await online(first.pid)
  assert.equal(JSON.parse((await visit(one)).body).pages.length,2)
  assert.equal((await panel({action:'pause', id:b.id})).status,200)
  assert.equal((await visit(two)).code,503)
  time = first.until
  assert.equal((await visit(one)).code,503)
  assert.equal((await shops())[0].state,'expired')
  time += 1000
  const renew = { action:'renew', id:a.id, days:1, until:first.until }
  assert.equal((await panel(renew)).status,200)
  assert.equal((await panel(renew)).status,409)
  assert.equal((await shops())[0].until,time + 86400000)
  await service.close()
  if (process.env.TEST_CML_31_BASIC_DIR) {
    const path=join(directory,a.id,'keys.json')
    const firstKeys=JSON.parse(readFileSync(path,'utf8'))
    const schemas=join(directory,a.id,'schemas')
    mkdirSync(schemas)
    copyFileSync(join(process.env.TEST_CML_31_BASIC_DIR,'3.1.xsd'),join(schemas,'3.1.xsd'))
    firstKeys.settings={SHOP_1C_XSD:'schemas',SHOP_1C_VERSION:'3.1'}
    writeFileSync(path,JSON.stringify(firstKeys))
  }
  const filename = join(directory,b.id,'keys.json')
  const keys = JSON.parse(readFileSync(filename,'utf8'))
  keys.settings = {SHOP_COMPOSITE:'0',SHOP_1C_PRICE_TYPE:'retail',SHOP_1C_WAREHOUSE:'central'}
  if (process.env.TEST_CML_210_DIR) {
    const schemas = join(directory,b.id,'schemas')
    mkdirSync(schemas)
    copyFileSync(join(process.env.TEST_CML_210_DIR,'2.10.xsd'),join(schemas,'2.10.xsd'))
    keys.settings.SHOP_1C_XSD = 'schemas'
  }
  writeFileSync(filename,JSON.stringify(keys))
  service = await start()
  assert.equal((await visit(two)).code,503)
  await panel({action:'resume',id:b.id})
  await online()
  assert.equal(JSON.parse((await visit(one)).body).pages.length,2)
  assert.equal(JSON.parse((await visit(one,'/api/cache',a.key)).body).enabled,true)
  assert.equal(JSON.parse((await visit(two,'/api/cache',b.key)).body).enabled,false)
  assert.equal((await visit(two,'/api/orders',b.key)).code,200)
  if (process.env.TEST_CML_210_DIR) {
    const xml = await visit(two,'/api/orders.xml',b.key)
    assert.equal(xml.code,200,xml.body)
    assert.match(xml.body,/ВерсияСхемы="2.10"/)
    assert.equal((await visit(two,'/api/orders.xml?version=3.1',b.key)).code,422)
    assert.equal((await visit(one,'/api/orders.xml?version=3.1',a.key)).code,200)
  }
  if (process.env.TEST_CML_31_BASIC_DIR) {
    const xml=await visit(one,'/api/orders.xml',a.key)
    assert.equal(xml.code,200,xml.body)
    assert.match(xml.body,/ВерсияСхемы="3.1"/)
    assert.match(xml.body,/Заказчик/)
    assert.doesNotMatch(xml.body,/<Ширина>/)
    assert.equal((await visit(one,'/api/orders.xml?version=2.10',a.key)).code,422)
  }
})
