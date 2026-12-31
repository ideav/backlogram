import fs from 'node:fs'
import {buildIntegram} from './integram.mjs'
import {validate} from '../public/harada/model.mjs'

const {session,ownerId,state}=JSON.parse(fs.readFileSync(0,'utf8'))
validate(state)
const file='checkpoint.json'
const checkpoint=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{}
function save(cp){
  fs.writeFileSync(file+'.new',JSON.stringify(cp),{mode:0o600})
  fs.renameSync(file+'.new',file)
}
try{
  const result=await buildIntegram({state,ownerId,checkpoint,save,
    admin:{cabinet:session},env:{HARADA_INTEGRAM_URL:'https://ideav.ru'}})
  process.stdout.write(JSON.stringify({valid:true,url:result.url}))
}catch(e){
  process.stdout.write(JSON.stringify({valid:true,stage:e.message}))
}
