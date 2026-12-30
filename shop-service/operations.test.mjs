import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { operations } from './operations.mjs'
import { createShop } from './server.mjs'

async function fixture(t) {
  const token = randomUUID()
  const staff = { editor:randomUUID(), warehouse:randomUUID(), manager:randomUUID() }
  const server = createShop({ token, staff })
  server.listen(0, '127.0.0.1')
  await once(server,'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const url = 'http://127.0.0.1:' + server.address().port + '/api/'
  const call = async (path, data, role, status = 200, method = data ? 'POST' : 'GET') => {
    const headers = {'Content-Type':'application/json'}
    if (role === 'owner' || Object.hasOwn(staff,role)) headers.Authorization = 'Bearer ' + (staff[role] || token)
    else if (role) headers['X-Buyer'] = role
    const response = await fetch(url+path,{headers,method,body:data ? JSON.stringify(data) : undefined})
    const result = await response.json()
    assert.equal(response.status,status,path+' '+JSON.stringify(result))
    return result
  }
  await call('products',{name:'Лампа',price:3000,stock:4,model:'Свет',specs:'Белая'},'warehouse')
  return call
}
const make = () => ({requestId:randomUUID(),name:'Тест',phone:'70000000000',method:'delivery',address:'А',
  items:[{id:1,quantity:2,price:3000}]})

test('Покупатель видит только свои заказы, меняет адрес и отменяет до выдачи',async t => {
  const call = await fixture(t)
  const login = {login:'покупатель',password:randomUUID()}
  const a = (await call('account/register',login)).token
  const b = (await call('account/register',{...login,login:'второй'})).token
  await call('account/login',{...login,password:randomUUID()},null,403)
  const order = make()
  await call('orders',order,a)
  await call('orders',order,b,409)
  assert.deepEqual(await call('account/orders',null,b),[])
  await call('account/cancel',{id:1},b,404)
  await call('account/address',{id:1,address:'Б'},a)
  await call('account/logout',{},a)
  await call('account/orders',null,a,403)
  const next = (await call('account/login',login)).token
  const [row] = await call('account/orders',null,next)
  assert.equal(row.address,'Б')
  assert.equal(row.requestId,undefined)
  await call('account/cancel',{id:1},next)
  await call('account/cancel',{id:1},next,409)
  assert.equal((await call('shop')).products[0].stock,4)
})

test('Разделение ролей, складские документы, отгрузки и возврат без двойного списания',async t => {
  const call = await fixture(t)
  await call('orders',null,'warehouse',403)
  await call('warehouse',null,'editor',403)
  await call('products',{},'manager',403)
  await call('manage-commerce/settings',null,'manager',403)
  const doc = {product:1,version:1,kind:'receive',qty:5,ref:randomUUID(),partner:'Склад',note:'1'}
  await call('warehouse',doc,'warehouse')
  await call('warehouse',doc,'warehouse',409)
  await call('warehouse',{...doc,ref:randomUUID(),version:2,qty:10,kind:'writeoff'},'warehouse',409)
  await call('warehouse',{...doc,ref:randomUUID(),version:2,qty:8,kind:'count'},'warehouse')
  await call('orders',make())
  const stock = async () => (await call('shop')).products[0].stock
  assert.equal(await stock(),6)
  const shipment = {product:1,sale:1,qty:1,kind:'ship',ref:randomUUID(),note:'2'}
  await call('warehouse',shipment,'manager')
  await call('warehouse',shipment,'manager',409)
  await call('orders/1',{status:'cancelled'},'manager',409,'PATCH')
  await call('orders/1',{status:'completed'},'manager',409,'PATCH')
  await call('warehouse',{...shipment,ref:randomUUID(),kind:'return'},'manager')
  assert.equal(await stock(),6)
  await call('orders/1',{status:'cancelled'},'manager',200,'PATCH')
  assert.equal(await stock(),8)
  const rows = await call('warehouse',null,'warehouse')
  assert.deepEqual(rows.map(r=>r.delta),[2,-2,-1,5,4])
  assert.equal((await call('shop')).products[0].specs,'Белая')
})

test('Внутренний счёт, повтор оплаты, возврат при отмене и изоляция сообщений', async t => {
  const call = await fixture(t)
  const register = async login => (await call('account/register',{login,password:randomUUID()})).token
  const buyer = await register('alice')
  const other = await register('bob')
  await call('orders',make(),buyer)
  const credit = {buyer:1,amount:6000,ref:'Начисление 1'}
  await call('clients/credit',credit,'manager',403)
  await call('clients/credit',credit,'owner')
  await call('clients/credit',credit,'owner',409)
  await call('client/pay',{id:1},other,409)
  await call('client/pay',{id:1},buyer)
  await call('client/pay',{id:1},buyer,409)
  const profile = () => call('client/profile',null,buyer)
  assert.equal((await profile()).balance,0)
  await call('orders/1',{paid:false},'owner',409,'PATCH')
  await call('orders/1',{status:'cancelled'},'owner',200,'PATCH')
  await call('orders/1',{status:'cancelled'},'owner',200,'PATCH')
  assert.equal((await profile()).balance,6000)
  await call('client/message',{message:'Вопрос'},buyer)
  await call('clients/message',{buyer:1,message:'Ответ'},'owner')
  assert.equal((await profile()).messages.length,2)
  assert.equal((await call('client/profile',null,other)).messages.length,0)
})

test('После выдачи можно физически вернуть только выданное количество',async t => {
  const call = await fixture(t)
  await call('orders',make())
  await call('orders/1',{status:'completed'},'owner',200,'PATCH')
  const doc = {product:1,sale:1,kind:'return',qty:1,note:'Возврат',ref:randomUUID()}
  await call('warehouse',doc,'manager')
  await call('warehouse',doc,'manager',409)
  await call('warehouse',{...doc,qty:2,ref:randomUUID()},'manager',409)
  await call('warehouse',{...doc,ref:randomUUID()},'manager')
  assert.equal((await call('shop')).products[0].stock,4)
})

test('Ключи обмена нельзя повторно назначить редактору', () => {
  for (const name of ['SHOP_CRM_TOKEN','SHOP_1C_TOKEN']) {
    const initial = process.env[name]
    const editor = randomUUID()
    try {
      process.env[name] = editor
      assert.throws(() => createShop({token:randomUUID(),staff:{editor}}), /должны различаться/)
    } finally {
      if (initial === undefined) delete process.env[name]
      else process.env[name] = initial
    }
  }
})

test('Настройки и обновление списка заказов разделены по ролям',async t => {
  const call = await fixture(t)
  const config = {heading:'Новый магазин',phone:'000',address:'А',hours:'Пн',version:0}
  await call('setup',config,'editor',403,'PUT')
  await call('setup',config,'owner',200,'PUT')
  await call('setup',config,'owner',409,'PUT')
  assert.equal((await call('shop')).name,config.heading)
  await call('changes',null,'warehouse',403)
  const before = await call('changes',null,'manager')
  const wait = call('changes?since='+before.revision,null,'manager')
  await call('orders',make())
  assert.ok((await wait).revision > before.revision)
})

test('Встроенные расширения включает только владелец, сторонний код не принимается', async t => {
  const call = await fixture(t)
  const favorite = {id:'favorites',enable:true}
  await call('extensions',favorite,'editor',403,'PUT')
  await call('extensions',{id:'unknown',enable:true},'owner',400,'PUT')
  await call('extensions',favorite,'owner',200,'PUT')
  assert.deepEqual((await call('shop')).extensions,['favorites'])
  await call('extensions',{...favorite,enable:false},'owner',200,'PUT')
  assert.deepEqual((await call('shop')).extensions,[])
})

test('Повторная загрузка ресурсов и карта сайта не раскрывают кабинет',async t => {
  const original = process.env.SHOP_URL
  let server
  try {
    process.env.SHOP_URL = 'https://shop.invalid'
    server = createShop({token:randomUUID()})
  } finally {
    if (original === undefined) delete process.env.SHOP_URL
    else process.env.SHOP_URL = original
  }
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const url = 'http://127.0.0.1:'+server.address().port
  const res = await fetch(url+'/app.js')
  const tag = res.headers.get('etag')
  assert.ok(tag)
  assert.equal((await fetch(url+'/app.js',{headers:{'If-None-Match':tag}})).status,304)
  assert.equal((await fetch(url+'/api/orders')).headers.get('cache-control'),'no-store')
  const sitemap = await (await fetch(url+'/sitemap.xml')).text()
  assert.ok(sitemap.includes('<loc>https://shop.invalid/</loc>'))
  assert.doesNotMatch(sitemap,/orders|account|127\.0\.0\.1/)
})

test('SQLite ограничивает входы при смене соединения и параллельных запросах', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'shop-login-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'shop.sqlite')
  const init = new DatabaseSync(file)
  init.exec('CREATE TABLE products(id INTEGER PRIMARY KEY, stock INTEGER)')
  init.close()
  const options = {
    requestScoped: true,
    body: () => ({ login: 'tester', password: randomUUID() }),
    check(ok, message, status) {
      if (!ok) throw Object.assign(new Error(message), { status })
    },
    transaction(db, fn) {
      db.exec('BEGIN IMMEDIATE')
      try { const result = fn(); db.exec('COMMIT'); return result }
      catch (err) { db.exec('ROLLBACK'); throw err }
    },
  }
  async function login(remoteAddress) {
    const db = new DatabaseSync(file)
    try {
      await operations(db, options).account({ method: 'POST', socket: { remoteAddress } }, 'login')
    } finally {
      db.close()
    }
  }
  const ip = '192.0.2.1'
  await Promise.all(Array.from({ length: 5 }, (_, i) => assert.rejects(login(ip), { status: i === 4 ? 429 : 403 })))
  const db = new DatabaseSync(file)
  try {
    const entry = db.prepare('SELECT * FROM login_attempts').get()
    assert.notEqual(entry.source, ip)
    assert.equal(entry.attempts, 4)
    assert.equal(db.prepare('SELECT count(*) n FROM login_slots').get().n, 0)
    db.exec('UPDATE login_attempts SET attempts=29')
    await assert.rejects(login(ip), { status: 403 })
    await assert.rejects(login(ip), { status: 429 })
    await assert.rejects(login('192.0.2.2'), { status: 403 })
    db.exec('UPDATE login_attempts SET expires=0')
    await assert.rejects(login(ip), { status: 403 })
    assert.equal(db.prepare('SELECT sum(attempts) n FROM login_attempts').get().n, 1)
  } finally {
    db.close()
  }
})
