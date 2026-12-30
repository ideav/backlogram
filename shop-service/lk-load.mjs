// Local-only regression and throughput probe. No external payments or DNS.
import {randomUUID} from 'node:crypto'
import {request} from 'node:http'
import {mkdtempSync,mkdirSync,readdirSync,readlinkSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {startHosting} from './hosting.mjs'

const count=Number(process.argv[2]||100), rounds=Number(process.argv[3]||5)
const directory=mkdtempSync(join(tmpdir(),'lk-capacity-'))
const routes=join(directory,'routes'),registry=join(directory,'crm.json')
mkdirSync(routes)
writeFileSync(registry,'{}')
const key=randomUUID(), token=randomUUID()
const options={directory,token,billingEnv:{},lkConfig:{key,routes,registry,capacity:4}}
let server=await startHosting(options)
async function control(action,data){
  const response=await fetch('http://127.0.0.1:'+server.panelPort+'/'+action,{method:'POST',
    headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(data)})
  if(!response.ok)throw Error(action+' HTTP '+response.status)
  return response.json()
}
function check(host,path){
  return new Promise((resolve,reject)=>{
    const q=request({host:'127.0.0.1',port:server.shopPort,headers:{host},path},async res=>{
      let data=''
      for await(const piece of res)data+=piece
      if(res.statusCode!==200 || !data.includes(hosts.get(host)))return reject(Error('Invalid '+path+' '+host+' '+res.statusCode))
      resolve()
    })
    q.on('error',reject)
    q.end()
  })
}
const hosts=new Map()
async function idle(){
  const panel=await fetch('http://127.0.0.1:'+server.panelPort+'/shops',{headers:{authorization:'Bearer '+token}})
  const {shops}=await panel.json()
  const children=shops.filter(shop=>shop.pid).length
  global.gc?.()
  const files=process.platform==='linux'?readdirSync('/proc/self/fd').filter(fd=>{
    try{return readlinkSync('/proc/self/fd/'+fd).includes('/shop.sqlite')}catch{return false}
  }).length:null
  console.log({shops:shops.length,children,files,heapMB:Math.round(process.memoryUsage().heapUsed/1048576)})
  assert.equal(children,0)
  if(files!==null)assert.equal(files,0)
}
try{
  for(let i=0;i<count;i++){
    const item={owner:i+1,id:randomUUID().replaceAll('-',''),name:'probe-'+i+'-end'}
    const {host}=await control('prepare',item)
    await control('activate',{...item,until:Math.floor(Date.now()/1000)+31536000})
    hosts.set(host,item.name)
  }
  await idle()
  await server.close()
  server=await startHosting(options)
  await idle()
  const all=[...hosts.keys()]
  let cursor=0
  const start=performance.now()
  await Promise.all(Array.from({length:8},async()=>{
    while(cursor<count*rounds){
      const i=cursor++
      await check(all[i%count],Math.floor(i/count)%2 ? '/' : '/api/shop')
    }
  }))
  const elapsed=performance.now()-start
  console.log({requests:cursor,rps:Math.round(cursor*1000/elapsed)})
  await idle()
} finally {
  await server.close()
  rmSync(directory,{recursive:true,force:true})
}
