import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { clients } from './clients.mjs'
import { deliver } from './mail.mjs'

test('Рассылка требует подтверждения, учитывает отписку и не дублирует письма после сбоя',async t => {
  const db = new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec(`CREATE TABLE buyers(id INTEGER PRIMARY KEY,login TEXT);
    INSERT INTO buyers VALUES(1,'example');
    CREATE TABLE orders(id INTEGER PRIMARY KEY,total INTEGER,status TEXT,paid INTEGER);
    INSERT INTO orders VALUES(1,4500,'new',0);`)
  const { api,notify } = clients(db,{
    body: req => req.data, transaction: (_,fn) => fn(), session: () => 1,
    check: (ok,msg) => assert.ok(ok,msg),
    env:{ SHOP_URL:'https://shop.invalid',SMTP_HOST:'test.invalid',SMTP_USER:'example',SMTP_PASSWORD:'test',SMTP_FROM:'mail@test.invalid',SHOP_MANAGER_EMAIL:'manager@test.invalid' }
  })
  const post = (path,data,owner = false) => api({method:'POST',data},path,owner)
  const campaign = () => post('campaign',{subject:'Тест',message:'Новости'},true)
  const messages = []
  const flush = () => deliver(db,async m=>{messages.push(m)})
  await post('subscribe',{email:'demo@test.invalid'})
  await campaign()
  await flush()
  assert.equal(messages.length,1)
  await post('confirm',{key:messages[0].text.split('/').pop()})
  await campaign()
  await flush()
  assert.equal(messages.length,2)
  await campaign()
  await post('unsubscribe',{key:messages[1].text.split('/').pop()})
  await post('subscribe',{email:'demo@test.invalid'})
  const newKey = db.prepare('SELECT confirmKey FROM communications').get().confirmKey
  await post('confirm',{key:newKey})
  await flush()
  assert.equal(messages.length,3)
  assert.ok(messages[2].text.endsWith(newKey))
  messages.pop()
  notify(1,'demo@test.invalid')
  await deliver(db,async () => {throw new Error('SMTP offline')})
  await flush()
  assert.equal(messages.length,2)
  assert.equal(db.prepare("SELECT count(*) n FROM mail_queue WHERE state='review'").get().n,2)
  notify(1)
  await Promise.all([flush(),flush()])
  assert.deepEqual(messages.slice(2).map(m=>m.to),['demo@test.invalid','manager@test.invalid'])
})
