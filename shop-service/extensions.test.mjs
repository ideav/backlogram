import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {DatabaseSync} from 'node:sqlite'
import {extensions} from './extensions.mjs'
import {createShop} from './server.mjs'

const fixture = version => JSON.parse(readFileSync(new URL('./fixtures-extensions/stock-v'+version+'.json', import.meta.url)))
const pkg = fixture(1)
test('Повторная инициализация сохраняет прежние модули и локальный каталог магазина',async t=>{
  const db = new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE extensions(id TEXT PRIMARY KEY) STRICT; INSERT INTO extensions VALUES('recent')")
  const init = () => extensions(db,{
    check:assert.ok,body:async req=>req.data,transaction:(_,fn)=>fn(),
  })
  const first = init()
  const sale = (await first.api({method:'GET'})).find(item=>item.id==='shop.sale')
  await first.api({method:'PUT',data:{action:'install',version:1,id:sale.id,revision:sale.revision}})
  await first.api({method:'PUT',data:{action:'import',package:pkg}})
  const restored = init()
  assert.deepEqual(restored.active(),['recent'])
  assert.deepEqual(restored.widgets(),[{kind:'saving',label:'Экономия',limit:5}])
  const catalog = await restored.api({method:'GET'})
  assert.equal(catalog.filter(item=>item.id===sale.id).length,1)
  assert.deepEqual(catalog.find(item=>item.id===pkg.id).releases,[pkg])
})

async function setup(t) {
  const tokens = {owner:randomUUID(), manager:randomUUID(), warehouse:randomUUID(), editor:randomUUID()}
  const {owner,...staff} = tokens
  const server = createShop({token:owner,staff})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  async function call(data,status=200,role='owner',path='extensions') {
    const headers = {'Content-Type':'application/json'}
    if (tokens[role]) headers.Authorization = 'Bearer '+tokens[role]
    const response = await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
      headers,method:data?'PUT':'GET',body:JSON.stringify(data)})
    const result = await response.json()
    assert.equal(response.status,status,JSON.stringify(result))
    return result
  }
  const item = async ()=> (await call()).find(row=>row.id===pkg.id)
  const widgets = async ()=> (await call(undefined,200,'guest','shop')).widgets
  const edit = async (action,args={},code)=>call({id:pkg.id,revision:(await item())?.revision,action,...args},code)
  return {call,item,widgets,edit}
}

test('Импорт, установка и настройка, обновление отключённого пакета и точный откат',async t=>{
  const {call,item,widgets,edit} = await setup(t)
  await call({action:'import',package:pkg})
  assert.deepEqual(await widgets(),[])
  const {revision} = await item()
  await edit('install',{version:1})
  await edit('disable',{revision},409)
  await edit('install',{version:1},409)
  assert.deepEqual(await widgets(),[{kind:'stock',label:pkg.label,limit:2}])
  const settings = {label:'В наличии',limit:2}
  await edit('configure',{settings})
  await call({action:'import',package:fixture(2)})
  assert.deepEqual(await widgets(),[{kind:'stock',...settings}])
  await edit('disable')
  await edit('update',{version:2})
  assert.deepEqual(await widgets(),[])
  assert.deepEqual((await item()).installation.settings,{label:settings.label,limit:5})
  await edit('configure',{settings:{label:'Изменено',limit:8}})
  await edit('rollback')
  assert.deepEqual(await widgets(),[])
  await edit('rollback',{},409)
  await edit('enable')
  assert.deepEqual(await widgets(),[{kind:'stock',...settings}])
  await edit('forget',{},400)
  await edit('uninstall')
  assert.deepEqual(await widgets(),[])
  assert.equal((await item()).releases.length,2)
  await edit('forget')
  assert.equal(await item(),undefined)
})

test('Доступ владельца, фиксированная схема, запрет замены версий и чужих модулей', async t=>{
  const {call,widgets,item,edit} = await setup(t)
  const upload = {action:'import',package:pkg}
  for (const role of ['guest','manager','warehouse','editor']) {
    const code = role==='guest'?401:403
    await call(undefined,code,role)
    await call(upload,code,role)
  }
  for (const patch of [{id:'shop.stock'},{id:'favorites'},{id:'x.$'},{limit:0},{limit:1.1},
    {label:'<b>Текст</b>'},{kind:'script'},{version:'1'},{url:'https://example.invalid'},
    {kind:'saving',limit:101},{author:' '},{name:'x'.repeat(81)}]) {
    await call({...upload,package:{...pkg,...patch}},400)
  }
  assert.equal(await item(),undefined)
  await call(upload)
  await call(upload,409)
  await call({...upload,package:{...pkg,author:'Другой',version:2}},409)
  await call({...upload,package:{...pkg,kind:'saving',version:2}},409)
  await edit('install',{version:1})
  await edit('configure',{settings:{label:'OK',limit:4,script:'no'}},400)
  assert.deepEqual(await widgets(),[{kind:'stock',label:pkg.label,limit:2}])
})

test('Витрина вычисляет выгоду и границы остатка и применяет порог скидки без изменения исходных цен',()=>{
  const shop = {extensions:[],widgets:[
    {kind:'stock',label:'Осталось',limit:2},{kind:'saving',label:'Выгода',limit:10},
    {kind:'discountFilter',label:'Скидки от',limit:10}]}
  const document = {querySelector:id=>id==='#saved-products'?{}:null,getElementById:()=>({checked:true})}
  const ui = runInNewContext(readFileSync(new URL('./public/extensions.js',import.meta.url),'utf8')+'\nExtensions',
    {shop,document,html:String,price:String})
  const a = Object.freeze({stock:2,price:1000,promoPrice:900})
  const b = {stock:0,price:1000,promoPrice:901}
  assert.match(ui.card(a),/Осталось · 2 шт.*Выгода · 100/)
  assert.equal(ui.card(b),'')
  assert.match(ui.filters(),/Скидки от 10%/)
  assert.deepEqual(ui.filter([a,b,{price:0},{price:1000}]),[a])
})

test('Подписанный каталог обновляет магазины независимо, повреждённая партия откатывается',async t=>{
  const {generateKeyPairSync} = await import('node:crypto')
  const {publish} = await import('./catalog.mjs')
  const {privateKey,publicKey} = generateKeyPairSync('ed25519')
  const env = {SHOP_CATALOG_URL:'https://catalog.example.test/releases.json',
    SHOP_CATALOG_KEY:publicKey.export({format:'der',type:'spki'}).toString('base64')}
  for (const [name,value] of Object.entries(env)) {
    const old = process.env[name]
    t.after(()=>{ if(old===undefined) delete process.env[name]; else process.env[name]=old })
    process.env[name]=value
  }
  let file = publish(privateKey,[pkg])
  const local = globalThis.fetch
  t.mock.method(globalThis,'fetch',(url,init)=>{
    if (String(url).startsWith('http://127.0.0.1:')) return local(url,init)
    assert.equal(String(url),env.SHOP_CATALOG_URL)
    assert.equal(init.redirect,'error')
    return new Response(file)
  })
  const one = await setup(t), two = await setup(t)
  const sync = {action:'sync'}
  await one.call(sync,403,'manager')
  await one.call({action:'import',package:pkg},409)
  assert.equal((await one.call(sync)).added,1)
  assert.equal((await one.call(sync)).added,0)
  assert.equal(await two.item(),undefined)
  await one.edit('install',{version:1})
  file = publish(privateKey,[fixture(2)]).replace('Последние экземпляры','Подмена')
  await one.call(sync,502)
  file = publish(generateKeyPairSync('ed25519').privateKey,[fixture(2)])
  await one.call(sync,502)
  file = publish(privateKey,[fixture(2),{...pkg,id:'shop.fake'}])
  await one.call(sync,400)
  assert.equal((await one.item()).releases.length,1)
  assert.throws(()=>publish(privateKey,Array(101).fill(pkg)))
  const three = await setup(t)
  file = publish(privateKey,[fixture(2)])
  assert.equal((await three.call(sync)).added,1)
  file = publish(privateKey,[fixture(2),pkg])
  assert.equal((await one.call(sync)).added,1)
  assert.equal((await two.call(sync)).added,2)
  file = publish(privateKey,[pkg,fixture(2),{...pkg,version:3}])
  assert.equal((await three.call(sync)).added,1)
  assert.deepEqual((await three.item()).releases.map(r=>r.version),[2,3])
  file = publish(privateKey,[{...fixture(2),label:'Конфликт'}])
  await three.call(sync,409)
  assert.equal((await one.item()).installation.version,1)
  assert.deepEqual(await two.widgets(),[])
})
