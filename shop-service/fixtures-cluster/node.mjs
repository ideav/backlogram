// Test host only. The fake payment provider lives in a separate process.
import { startHosting } from '../hosting.mjs'
import { DatabaseSync, backup } from 'node:sqlite'
import { mkdirSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'

if (!process.send) throw new Error('Start from cluster.test.mjs')
const [{directory,token}] = await once(process,'message')
let registry
const service = await startHosting({
  directory,token,
  openRegistry:path=>(registry=new DatabaseSync(path)),
  billingEnv:{HOSTING_BILLING_MODE:'test',HOSTING_BILLING_SHOP_ID:'100001',HOSTING_BILLING_SECRET_KEY:'test_simulated'},
  billingFetch:async (_,opts)=>{
    const response = new Promise(resolve=>{
      function receive(message) {
        if (!message.payment) return
        process.off('message',receive)
        resolve(Response.json(message.payment))
      }
      process.on('message',receive)
    })
    process.send({charge:opts.headers['Idempotence-Key'],body:opts.body})
    return response
  }
})
process.on('disconnect',()=>process.exit(0))
process.on('message',async ({snapshot,stop})=>{
  if (stop) {
    await service.close()
    process.exit(0)
  }
  if (!snapshot) return
  // Requests are quiescent at this checkpoint. Payment response is held by the parent.
  mkdirSync(snapshot,{mode:0o700})
  await backup(registry,join(snapshot,'registry.sqlite'))
  for (const {id} of registry.prepare('SELECT id FROM shops').all()) {
    const target=join(snapshot,id)
    mkdirSync(target,{mode:0o700})
    copyFileSync(join(directory,id,'keys.json'),join(target,'keys.json'))
    const db=new DatabaseSync(join(directory,id,'shop.sqlite'),{readOnly:true})
    try { await backup(db,join(target,'shop.sqlite')) } finally { db.close() }
  }
  process.send({saved:snapshot})
})
process.send({panel:service.panelPort,store:service.shopPort})
