import test from 'node:test'
import assert from 'node:assert/strict'
import {application} from '../harada-service/server.mjs'
import {validate,revise} from '../public/harada/model.mjs'
import {catalog} from '../public/harada/catalog.mjs'
import {proposal} from '../public/harada/edit.mjs'
import {colors} from '../public/harada/ui.mjs'
import {planRows} from '../harada-service/integram-schema.mjs'

function sample(){
  return {step:9,goal:{title:'Тест',start:0,target:42,metric:'Количество',unit:'шт',date:'2027-01-31'},
    created:'2026-12-31',context:['личное'],marks:{'a00:2026-12-31':{done:true,comment:'секрет'}},
    archive:[],reviews:{},measurements:{},view:'grid',palette:1,
    dirs:Array.from({length:8},(_,i)=>({id:'d'+i,name:'Блок '+i,actions:Array.from({length:8},(_,j)=>({
      id:'a'+i+j,text:'Задача '+j,focus:j===0,days:[1,2,3,4,5,6,7],minutes:5}))}))}
}
test('Каталог и ограничения структуры',()=>{
  for(const g of catalog.goals){
    assert.equal(new Set(g.directions).size,8)
    for(const code of g.directions)assert.equal(catalog.actions.filter(a=>a.direction===code).length,8)
  }
  const s=sample()
  validate(s)
  s.dirs[0].name=s.dirs[1].name
  assert.throws(()=>validate(s))
  assert.throws(()=>proposal(sample(),'удали всё'))
  assert.equal(proposal(sample(),'Сделай тёмную тему').next.palette,5)
})
test('История расписания и архив',()=>{
  const s=sample(),d=structuredClone(s.dirs[0])
  d.actions[0].days=[2]
  d.actions[1].text='Заменено'
  revise(s,0,d,'2027-01-03')
  assert.equal(s.archive[0].actions[0].id,'a01')
  assert.notEqual(d.actions[1].id,'a01')
  assert.deepEqual(d.actions[0].history.map(r=>r.from),[s.created,'2027-01-03'])
  s.marks['a01:2026-12-31']={done:false,comment:''}
  validate(s)
  const rows=planRows(s,{})
  assert.ok(rows.find(r=>r.key==='action-a01').archived)
  for(const r of rows)if(r.parent)assert.ok(rows.some(p=>p.key===r.parent))
  for(const key of ['marks','measurements','reviews','archive'])assert.throws(()=>validate({...s,[key]:null}))
})
test('Контраст текста во всех палитрах',()=>{
  function lum(hex){
    return hex.slice(1).match(/../g).reduce((sum,p,i)=>{
      const c=parseInt(p,16)/255
      return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
    },.05)
  }
  for(const [i,[bg,ink,primary]] of colors.entries()){
    for(const [x,y] of [[bg,ink],[primary,i===5?bg:'#ffffff']])
      assert.ok(Math.max(lum(x)/lum(y),lum(y)/lum(x))>=4.5)
  }
})
test('Копии изолированы, наставник только читает до отзыва',async t=>{
  const port=await new Promise(resolve=>{
    const tmp=application({file:':memory:',origin:'http://localhost',env:{}})
    tmp.listen(0,'127.0.0.1',()=>{const p=tmp.address().port;tmp.close(()=>resolve(p))})
  })
  const origin='http://127.0.0.1:'+port
  const server=application({file:':memory:',origin,env:{}})
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const request=(name,body,cookie='')=>fetch(origin+'/harada/api/'+name,{
    method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(body)})
  const state=sample()
  const created=await request('create',{state})
  assert.equal(created.status,200)
  const original=created.headers.get('set-cookie').split(';')[0]
  const {recovery}=await created.json()
  const login=await request('login',{token:recovery})
  const cookie=login.headers.get('set-cookie').split(';')[0]
  assert.equal((await request('invite',{},original)).status,403)
  const {token}=await (await request('invite',{},cookie)).json()
  const read=await (await request('read',{token})).json()
  assert.equal(read.state.context,undefined)
  assert.equal(read.state.marks['a00:2026-12-31'].comment,undefined)
  for(const action of ['save','invite','revoke','delete'])
    assert.equal((await request(action,{state,token,revision:1},'harada='+token)).status,403)
  assert.equal((await request('save',{state,revision:1},cookie)).status,200)
  assert.equal((await request('save',{state,revision:1},cookie)).status,409)
  await request('revoke',{},cookie)
  assert.equal((await request('read',{token})).status,403)
  assert.equal((await request('delete',{revision:2},cookie)).status,200)
})
