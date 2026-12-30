import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { createShop } from './server.mjs'

async function setup(t) {
  const token = randomUUID()
  const warehouse = randomUUID()
  const server = createShop({ token, staff: { warehouse } })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const url = 'http://127.0.0.1:' + server.address().port
  const call = async (path, data, status = 200, key = token) => {
    const res = await fetch(url + path, { method: data ? 'POST' : 'GET',
      headers: { 'Content-Type':'application/json', Authorization:'Bearer ' + key }, body:JSON.stringify(data) })
    assert.equal(res.status,status,path)
    return res.headers.get('content-type').includes('image') ? Buffer.from(await res.arrayBuffer()) : res.json()
  }
  const photo = await sharp({ create:{ width:8,height:10,channels:3,background:'red' } }).png().toBuffer()
  const bundle = { format:'integram-shop-1',
    catalog:'IE_XML_ID;IE_NAME;CV_PRICE_1;CV_CURRENCY_1;CP_QUANTITY\n001;Товар;10;RUB;3',
    photos:[{ code:'001', images:[photo.toString('base64'),photo.toString('base64')] }],
    templates:[{ id:'main', name:'Магазин', active:true }],
    buyers:[{ id:2,name:'Тест' }],
    orders:[{ id:7, buyer:2, paid:false, createdAt:'2026-01-01T12:00:00Z', status:'new',
      total:1000,items:[{ code:'001', name:'Товар', quantity:1, price:1000 }] }] }
  return { call, bundle, warehouse }
}

test('Whole package is atomic, private, repeatable and uses the real storefront gallery', async t => {
  const { call,bundle,warehouse } = await setup(t)
  const path = '/api/transfer'
  const preview = { action:'preview', bundle }
  await call(path,preview,403,warehouse)
  const { digest } = await call(path,preview)
  await call(path,{ action:'apply',bundle,digest:'invalid' },409)
  assert.deepEqual((await call('/api/shop')).products,[])
  assert.deepEqual((await call('/api/history/list')).buyers,[])
  assert.deepEqual((await call('/api/theme')).templates,[])
  await call(path,{ action:'apply',bundle,digest })
  const retry = await call(path,preview)
  await call(path,{ action:'apply',bundle,digest:retry.digest })
  const [p] = (await call('/api/shop')).products
  assert.equal(p.stock,3)
  assert.equal(p.images.length,1)
  assert.equal((await call('/api/orders')).length,1)
  for (const link of ['/photo/' + p.id + '.jpg','/gallery/' + p.images[0] + '.jpg']) {
    const photo = await call(link)
    assert.equal((await sharp(photo).metadata()).format,'jpeg')
  }
  assert.equal((await call('/api/theme')).selected,'main')
  bundle.photos[0].images.pop()
  await call(path,preview,409)
})

test('Corrupt and orphaned photos cannot publish the rest of the batch', async t => {
  const { call,bundle } = await setup(t)
  const preview = { action:'preview', bundle }
  bundle.photos[0].code = 'missing'
  await call('/api/transfer',preview,400)
  bundle.photos[0].images = [Buffer.from('invalid').toString('base64')]
  await call('/api/transfer',preview,400)
  assert.deepEqual((await call('/api/shop')).products,[])
})
