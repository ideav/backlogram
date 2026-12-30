import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createShop } from './server.mjs'

async function fixture(t, cacheEnabled = true) {
  const token = randomUUID()
  const manager = randomUUID()
  const server = createShop({token,staff:{manager},cacheEnabled})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port
  const owner = {authorization:'Bearer ' + token}
  async function visit(path, headers={}, data) {
    const res = await fetch(base+path,{headers:{...headers,'Content-Type':'application/json'},
      method:data ? 'POST' : 'GET',body:JSON.stringify(data)})
    return {status:res.status,text:await res.text(),cache:res.headers.get('x-store-cache'),
      tag:res.headers.get('etag'),policy:res.headers.get('cache-control')}
  }
  async function save(path,data) {
    const result = await visit('/api/'+path,owner,data)
    assert.equal(result.status,200,result.text)
    return JSON.parse(result.text)
  }
  return {visit,owner,manager,save}
}

test('Кеш изолирован по магазину, приватные маршруты и параметры не сохраняются', async t => {
  const {visit,owner,manager,save} = await fixture(t)
  const first = await visit('/')
  assert.equal(first.cache,'MISS')
  assert.equal((await visit('/')).cache,'HIT')
  assert.equal((await visit('/',{'if-none-match':first.tag})).status,304)
  for (const [path,headers] of [['/',owner],['/',{cookie:'a=b'}],['/',{'x-buyer':randomUUID()}],['/?q=a',{}]]) {
    const r = await visit(path,headers)
    assert.equal(r.cache,'BYPASS')
    assert.equal(r.policy,'no-store')
    assert.equal(r.tag,null)
  }
  assert.equal((await visit('/api/shop')).policy,'no-store')
  assert.equal((await visit('/api/cache')).status,401)
  assert.equal((await visit('/api/cache',{authorization:'Bearer '+manager},{})).status,403)
  const stats = await save('cache')
  assert.equal(stats.entries,1)
  assert.equal(stats.hits,2)
  assert.equal(stats.bypassed,4)
  assert.equal((await save('cache',{})).entries,0)
  assert.equal((await visit('/')).cache,'MISS')
  assert.equal((await (await fixture(t)).visit('/')).cache,'MISS')
  assert.equal((await (await fixture(t,false)).visit('/')).cache,'BYPASS')
})

test('Последняя покупка меняет HTML и ETag, повторный заказ сохраняет кеш',async t => {
  const {visit,save} = await fixture(t)
  await save('products',{name:'Луч',price:3000,stock:1})
  const path = '/product/1'
  const before = await visit(path)
  assert.match(before.text,/В наличии/)
  assert.equal((await visit(path)).cache,'HIT')
  const order = {requestId:randomUUID(),name:'Тест',phone:'70000000000',method:'pickup',
    items:[{id:1,quantity:1,price:3000}]}
  const buy = () => visit('/api/orders',{},order)
  const result = await buy()
  assert.equal(result.status,200,result.text)
  const after = await visit(path,{'if-none-match':before.tag})
  assert.equal(after.cache,'MISS')
  assert.notEqual(before.tag,after.tag)
  assert.match(after.text,/Нет в наличии/)
  assert.equal((await buy()).status,200)
  assert.equal((await visit(path)).cache,'HIT')
})

test('Расписание обновляет главную и карту сайта без записи в БД', async t => {
  const old = process.env.SHOP_URL
  process.env.SHOP_URL = 'https://shop.example.test'
  t.after(() => { if (old) process.env.SHOP_URL = old; else delete process.env.SHOP_URL })
  const now = Date.UTC(2031,0,1)
  t.mock.timers.enable({apis:['Date'],now})
  const {visit,save} = await fixture(t)
  await save('cms/pages',{title:'Временно',slug:'news-item',text:'Описание',
    start:new Date(now+5000).toISOString(),end:new Date(now+10000).toISOString()})
  for (const [delta,visible] of [[0,false],[5000,true],[10000,false]]) {
    t.mock.timers.setTime(now+delta)
    for (const path of ['/','/sitemap.xml']) {
      const r = await visit(path)
      assert.equal(r.cache,'MISS')
      assert.equal(r.text.includes('/page/news-item'),visible,path)
      assert.equal((await visit(path)).cache,'HIT')
    }
    assert.equal((await visit('/page/news-item')).status,visible ? 200 : 404)
  }
})
