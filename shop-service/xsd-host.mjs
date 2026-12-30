import { spawn } from 'node:child_process'
import { join, dirname } from 'node:path'
import { createRequire } from 'node:module'
import { realpathSync, readFileSync } from 'node:fs'
import { ensure } from './cml-zip.mjs'

// Both known exchange plans use 3.1, but only one declares product dimensions.
// Inspect structural fields, never the original file's whitespace, prefix or BOM.
export function dimensions31(directory) {
  try {
    const root = realpathSync(directory)
    const file = realpathSync(join(root,'3.1.xsd'))
    ensure(dirname(file) === root)
    const { SaxesParser } = createRequire(import.meta.url)('saxes')
    const parser = new SaxesParser({xmlns:true})
    const namespace = 'http://www.w3.org/2001/XMLSchema'
    const fields = new Set()
    const stack = []
    parser.on('doctype',()=>ensure(false))
    parser.on('opentag',tag=>{
      const kind = tag.uri === namespace && tag.local
      const name = tag.attributes.name?.value
      if (kind==='element' && stack.length===3 && stack[0]==='schema' &&
          stack[1]==='complexType:Товар' && stack[2]==='sequence') fields.add(name)
      stack.push(kind==='complexType' ? kind+':'+name : kind)
    })
    parser.on('closetag',()=>stack.pop())
    parser.write(readFileSync(file,'utf8')).close()
    return ['КодГруппыТоваров','Ширина','Длина','Высота'].every(key=>fields.has(key))
  } catch {
    ensure(false,'Проверьте файл XSD версии 3.1 и зависимости обмена.')
  }
}

let running = 0
const max = 16 * 1024 * 1024 + 64 * 4
export async function validateBatch(directory, input) {
  if (running >= 4 || input.length > max) return 'busy'
  running++
  try {
    return await new Promise(resolve => {
      const python = process.platform === 'win32' ? 'python' : 'python3'
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        /^(PATH|SYSTEMROOT|WINDIR|USERPROFILE|APPDATA|LOCALAPPDATA|HOME|LANG)$/i.test(key)))
      const child = spawn(python,['-E','-P',join(import.meta.dirname,'xsd.py'),directory],{
        windowsHide:true, stdio:['pipe','pipe','ignore'], env, timeout:15000, killSignal:'SIGKILL'
      })
      let reply = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data',part => { reply += part })
      child.on('error',()=>resolve('runtime'))
      child.on('close',code=>resolve(code === 0 ? reply.trim() : 'runtime'))
      child.stdin.on('error',()=>{}) // A schema error can end the reader early.
      child.stdin.end(input)
    })
  } finally {
    running--
  }
}

// A store may request validation against its own schema directory only.
// Never grant the store child-process privileges or accept command-line options over IPC.
export function attachXsd(child, cwd) {
  child.on('message', async ({xsd, batch}) => {
    if (!Number.isSafeInteger(xsd) || typeof batch !== 'string' || batch.length > Math.ceil(max / 3) * 4) return
    const result = await validateBatch(join(cwd,'schemas'),Buffer.from(batch,'base64')).catch(()=>'runtime')
    if (child.connected) child.send({xsd,result},()=>{})
  })
}

let sequence = 0
function hosted(input) {
  return new Promise(resolve => {
    const xsd = ++sequence
    const timer = setTimeout(()=>finish('runtime'),20000)
    const finish = result => {
      clearTimeout(timer)
      process.off('message',listener)
      resolve(result)
    }
    const listener = msg => { if (msg.xsd === xsd) finish(msg.result) }
    process.on('message',listener)
    process.send({xsd,batch:input.toString('base64')},error=>{ if (error) finish('runtime') })
  })
}

export function validator(directory) {
  return async docs => {
    if (directory == null) return
    ensure(directory.trim(), 'Укажите каталог XSD.')
    const chunks = []
    let bytes = 0
    for (const {data} of docs) {
      const size = Buffer.byteLength(data)
      bytes += size
      ensure(bytes <= max - 256,'Пакет для проверки XSD превышает 16 МиБ.')
      const header = Buffer.alloc(4)
      header.writeUInt32BE(size)
      chunks.push(header, Buffer.from(data))
    }
    const input = Buffer.concat(chunks)
    const result = process.permission && process.send ? await hosted(input) : await validateBatch(directory,input)
    const error = /^xml (\d+) (\d+)$/.exec(result)
    ensure(!error, error && 'Ошибка XSD. Документ №' + error[1] + ', строка ' + error[2] + '.')
    ensure(result !== 'schema','Проверьте наличие, версию и содержимое локальных схем XSD.')
    ensure(result !== 'busy','Валидатор XSD занят. Повторите запрос.')
    ensure(result === 'ok','Валидатор XSD недоступен. Проверьте Python и lxml.')
  }
}
