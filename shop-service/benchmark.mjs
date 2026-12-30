import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { createShop } from './server.mjs'

for (const key of Object.keys(process.env)) {
  if (/^(SHOP_|YOOKASSA_|SMTP_)/.test(key)) delete process.env[key]
}
let html
for (const cacheEnabled of [false,true]) {
  const token = randomUUID()
  const server = createShop({token,cacheEnabled})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base = 'http://127.0.0.1:'+server.address().port+'/'
  try {
    for (let i=0;i<100;i++) {
      const res = await fetch(base+'api/pages',{method:'POST',headers:{
        authorization:'Bearer '+token,'Content-Type':'application/json'
      },body:JSON.stringify({slug:'page-'+i,title:'Страница '+i,text:'Пример'})})
      assert.equal(res.status,200)
      await res.text()
    }
    const samples = []
    for (let i=0;i<220;i++) {
      const start = performance.now()
      const response = await fetch(base)
      const body = await response.text()
      const elapsed = performance.now()-start
      html ??= body
      assert.equal(response.status,200)
      assert.equal(html,body)
      if (i>=20) {
        assert.equal(response.headers.get('x-store-cache'),cacheEnabled?'HIT':'BYPASS')
        samples.push(elapsed)
      }
    }
    samples.sort((a,b)=>a-b)
    console.log(cacheEnabled?'HIT':'BYPASS', 'p50',samples[99].toFixed(2),'ms, p95',samples[189].toFixed(2),'ms')
  } finally {
    await new Promise(resolve=>server.close(resolve))
  }
}
