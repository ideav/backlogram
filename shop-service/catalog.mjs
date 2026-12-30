import { createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const max = 256 * 1024
const week = 7 * 86400000

export function publish(key, releases) {
  if (!Array.isArray(releases) || !releases.length || releases.length > 100)
    throw new Error('Нужно от 1 до 100 версий.')
  const payload = JSON.stringify({format:'shop-catalog-1', expires:Date.now()+week, releases})
  const envelope = JSON.stringify({payload, signature:sign(null, Buffer.from(payload),key).toString('base64')})
  if (Buffer.byteLength(envelope)>max) throw new Error('Каталог больше 256 КиБ.')
  return envelope
}

export function catalog(env) {
  if (!env.SHOP_CATALOG_URL && !env.SHOP_CATALOG_KEY) return null
  const url = new URL(env.SHOP_CATALOG_URL)
  const key = createPublicKey({key:Buffer.from(env.SHOP_CATALOG_KEY,'base64'),type:'spki',format:'der'})
  if (key.asymmetricKeyType !== 'ed25519' || url.protocol !== 'https:' || url.username || url.password)
    throw new Error('Проверьте адрес и открытый ключ каталога.')
  return async () => {
    const response = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)})
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error('HTTP')
    }
    const chunks = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.length
      if (size > max) throw new Error('Size')
      chunks.push(chunk)
    }
    const {payload, signature} = JSON.parse(Buffer.concat(chunks).toString())
    if (typeof payload !== 'string' || typeof signature !== 'string' ||
        !verify(null,Buffer.from(payload),key,Buffer.from(signature,'base64'))) throw new Error('Signature')
    const {format, expires, releases} = JSON.parse(payload)
    if (format !== 'shop-catalog-1' || !Number.isSafeInteger(expires) || expires <= Date.now() ||
        !Array.isArray(releases) || !releases.length || releases.length>100) throw new Error('Format')
    return releases
  }
}

if (import.meta.main) {
  const [command,path,output,...files] = process.argv.slice(2)
  if (command === 'init' && path) {
    const {privateKey,publicKey} = generateKeyPairSync('ed25519')
    writeFileSync(path,privateKey.export({type:'pkcs8',format:'pem'}),{flag:'wx',mode:0o600})
    console.log(publicKey.export({type:'spki',format:'der'}).toString('base64'))
  } else if (command === 'publish' && files.length) {
    const data = files.map(file=>JSON.parse(readFileSync(file,'utf8')))
    writeFileSync(output,publish(readFileSync(path),data),{flag:'wx'})
  } else throw new Error('Укажите init KEY или publish KEY OUTPUT FILE ...')
}
