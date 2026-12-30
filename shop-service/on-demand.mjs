import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createShop } from './server.mjs'
export { serveAsset } from './server.mjs'

// A single request owns the application, its SQLite connection and all handlers.
// Wait for both the async handler and response, including a disconnected client.
export async function serveOnce(options,req,res) {
  const app=createShop({...options,requestScoped:true,cacheEnabled:false})
  const ended=new Promise(resolve=>{
    if(res.destroyed || res.writableFinished)return resolve()
    const done=()=>{
      res.off('finish',done)
      res.off('close',done)
      resolve()
    }
    res.once('finish',done)
    res.once('close',done)
  })
  try {
    await app.handle(req,res)
    await ended
  } finally { app.dispose() }
}

const allowed=new Set([
  'SHOP_1C_XSD','SHOP_1C_VERSION','SHOP_CATALOG_URL','SHOP_CATALOG_KEY','SHOP_1C_TOKEN','SHOP_1C_PRICE_TYPE','SHOP_1C_WAREHOUSE','SHOP_CRM_TOKEN','SHOP_RATES',
  'SHOP_BITRIX24_WEBHOOK','SHOP_BITRIX24_SOURCE','SHOP_COMPOSITE','SHOP_MANAGER_EMAIL',
  'SHOP_OIDC_ISSUER','SHOP_OIDC_CLIENT_ID','SHOP_OIDC_CLIENT_SECRET',
  'YOOKASSA_SHOP_ID','YOOKASSA_SECRET_KEY','YOOKASSA_VAT_CODE','YOOKASSA_TEST',
  'SMTP_HOST','SMTP_PORT','SMTP_USER','SMTP_PASSWORD','SMTP_FROM'
])

export function shopOptions(base,shop) {
  const cwd=join(base,shop.id)
  const {token,staff,settings}=JSON.parse(readFileSync(join(cwd,'keys.json'),'utf8'))
  const env={SHOP_URL:'https://'+shop.host}
  for(const [key,value] of Object.entries(settings)) {
    if(!allowed.has(key) || typeof value!=='string' || (key==='SHOP_1C_XSD' && value!=='schemas'))throw Error('Invalid shop settings')
    env[key]=value
  }
  return {token,staff,env,name:shop.name,database:join(cwd,'shop.sqlite')}
}

// Synchronous publication under the registry's exclusive dispatcher lease.
export function prepareShop(base,shop){
  const options=shopOptions(base,shop)
  const existing=existsSync(options.database)
  if(!existing && shop.initialized)throw Error('Missing store data')
  const database=existing ? options.database : join(base,shop.id,'setup.sqlite')
  if(!existing)for(const suffix of ['','-journal','-wal','-shm'])rmSync(database+suffix,{force:true})
  const app=createShop({...options,database,requestScoped:true,cacheEnabled:false})
  app.dispose()
  if(!existing)renameSync(database,options.database)
}

export function servePaid(base,shop,req,res) {
  const options=shopOptions(base,shop)
  if(!shop.initialized || !existsSync(options.database)) throw Error('Missing store data')
  return serveOnce(options,req,res)
}
