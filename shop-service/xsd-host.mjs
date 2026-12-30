import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { ensure } from './cml-zip.mjs'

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
