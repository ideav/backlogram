import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {buildIntegram,syncIntegram} from './integram.mjs'
import {validate} from '../public/harada/model.mjs'

const secret=()=>randomBytes(32).toString('hex')
const hash=value=>createHash('sha256').update(value).digest('hex')
const mime={html:'text/html',css:'text/css',mjs:'text/javascript'}
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})}

export function application({file,origin,env=process.env}){
  const store=new DatabaseSync(file)
  store.exec('CREATE TABLE IF NOT EXISTS copies (id TEXT PRIMARY KEY, session TEXT UNIQUE, recovery TEXT UNIQUE, mentor TEXT UNIQUE, rev INTEGER DEFAULT 0, data TEXT, checkpoint TEXT)')
  const active=new Set()
  const connected=!!env.HARADA_INTEGRAM_URL
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
    const send=(value,status=200)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(value))
    }
    let lock
    try{
      if(req.headers.host!==new URL(origin).host)fail(403,'Недопустимый адрес')
      if(req.url==='/'){res.writeHead(302,{Location:'/harada/'});return res.end()}
      const path=req.url.split('?')[0]
      if(!path.startsWith('/harada/'))fail(404,'Адрес не найден')
      const name=path.slice(8)||'index.html'
      if(!name.startsWith('api/')){
        if(!/^[a-z-]+\.(mjs|css|html)$/.test(name))fail(404,'Файл не найден')
        const body=await readFile(new URL('../public/harada/'+name,import.meta.url))
        res.writeHead(200,{'Content-Type':mime[name.split('.')[1]]+'; charset=utf-8'})
        return res.end(body)
      }
      const cookie=req.headers.cookie?.match(/(?:^|; *)harada=([a-f0-9]{64})(?:;|$)/)?.[1]
      const current=()=>cookie&&store.prepare('SELECT * FROM copies WHERE session=?').get(hash(cookie))
      let row=current()
      const info=()=>({harada:true,connected,owner:!!row?.data,revision:row?.rev,state:row?.data?JSON.parse(row.data):null})
      if(name==='api/status'&&req.method==='GET')return send(info())
      if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')fail(403,'Доступ запрещён')
      let raw=''
      req.setEncoding('utf8')
      for await(const chunk of req){raw+=chunk;if(raw.length>2000000)fail(413,'Превышен размер карты')}
      const {state,revision,token,login,pwd}=JSON.parse(raw)
      row=current()
      const issue=session=>res.setHeader('Set-Cookie','harada='+session+'; HttpOnly; SameSite=Strict; Path=/harada/; Max-Age=2592000'+(origin.startsWith('https:')?'; Secure':''))
      if(name==='api/login'){
        const found=typeof token==='string'&&store.prepare('SELECT id FROM copies WHERE recovery=?').get(hash(token))
        if(!found)fail(403,'Ключ не подходит')
        if(active.has(found.id))fail(409,'Дождитесь сохранения')
        const session=secret()
        store.prepare('UPDATE copies SET session=? WHERE id=?').run(hash(session),found.id)
        issue(session)
        return send({ok:true})
      }
      if(name==='api/read'){
        const copy=typeof token==='string'&&store.prepare('SELECT data FROM copies WHERE mentor=?').get(hash(token))
        if(!copy?.data)fail(403,'Ссылка недействительна')
        const {context,template,confirmed,cursor,...visible}=JSON.parse(copy.data)
        for(const mark of Object.values(visible.marks))delete mark.comment
        return send({state:visible})
      }
      const create=name==='api/create'
      if(!create&&!row?.data)fail(403,'Только для владельца')
      if(create&&row?.data)fail(409,'Копия уже создана')
      const id=row?.id||secret()
      if(active.has(id))fail(409,'Дождитесь сохранения')
      active.add(id);lock=id
      if(name==='api/invite'||name==='api/revoke'){
        const link=name==='api/invite'?secret():null
        store.prepare('UPDATE copies SET mentor=? WHERE id=?').run(link&&hash(link),id)
        return send({token:link})
      }
      if(!create&&revision!==row.rev)fail(409,'Версия изменилась. Обновите страницу.')
      if(name==='api/delete'){
        store.prepare('DELETE FROM copies WHERE id=?').run(id)
        return send({deleted:true})
      }
      if(!create&&name!=='api/save')fail(404,'Адрес не найден')
      try{validate(state);if(state.step!==9)fail(400,'Карта не готова')}catch{fail(400,'Проверьте поля карты')}
      if(!row){
        const session=secret()
        store.prepare('INSERT INTO copies(id,session) VALUES (?,?)').run(id,hash(session))
        issue(session)
      }
      let result={}
      if(connected){
        const checkpoint=JSON.parse(row?.checkpoint||'{}')
        const save=cp=>store.prepare('UPDATE copies SET checkpoint=? WHERE id=?').run(JSON.stringify(cp),id)
        if(create&&(!login||!pwd))fail(400,'Войдите в кабинет Интеграма')
        try{
          result=await (create?buildIntegram:syncIntegram)({state,ownerId:id,checkpoint,save,env,admin:create?{login,pwd}:undefined})
        }catch(e){fail(502,e.message)}
      }
      if(create){
        result.recovery=secret()
        store.prepare('UPDATE copies SET recovery=? WHERE id=?').run(hash(result.recovery),id)
      }
      store.prepare('UPDATE copies SET data=?,rev=rev+1 WHERE id=?').run(JSON.stringify(state),id)
      send({...result,revision:(row?.rev||0)+1})
    }catch(e){send({error:e.status?e.message:'Запрос не выполнен'},e.status||400)}
    finally{if(lock)active.delete(lock)}
  })
  server.on('close',()=>store.close())
  return server
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const port=Number(process.env.PORT||4316)
  const origin=process.env.HARADA_ORIGIN||'http://127.0.0.1:'+port
  if(!process.env.HARADA_STORE)throw Error('Задайте HARADA_STORE вне каталога сайта')
  process.umask(0o077)
  application({origin,file:process.env.HARADA_STORE}).listen(port,'127.0.0.1',()=>console.log(origin+'/harada/'))
}
