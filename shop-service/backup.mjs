import { backup, DatabaseSync } from 'node:sqlite'
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { constants, createReadStream, createWriteStream } from 'node:fs'
import { appendFile, chmod, copyFile, link, lstat, mkdir, mkdtemp, open, realpath, rm, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'

const magic = Buffer.from('SHOPDB01')
const nonceSize = 12
const tagSize = 16
const maxSize = 8 * 1024 ** 3
const data = join(import.meta.dirname, 'data')
const privateFile = { mode: 0o600, flags: 'wx' }

class BackupError extends Error {}
function check(ok, message) {
  if (!ok) throw new BackupError(message)
}

async function absent(path) {
  try {
    await lstat(path)
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  throw new BackupError('Файл уже существует. Выберите новое имя.')
}

async function checkTarget(path) {
  for (const suffix of ['', '-wal', '-shm', '-journal']) await absent(path + suffix)
}

function validate(path) {
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false })
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;')
    const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row => row.name))
    check(['orders', 'products', 'pages'].every(name => tables.has(name)), 'Ожидается база магазина.')
    const rows = db.prepare('PRAGMA integrity_check').all()
    check(rows.length === 1 && rows[0].integrity_check === 'ok' && !db.prepare('PRAGMA foreign_key_check').get(),
      'Ошибка целостности базы или внешних ключей.')
    return Object.fromEntries(['orders', 'products', 'pages'].map(table =>
      [table, db.prepare('SELECT count(*) AS n FROM ' + table).get().n]))
  } finally {
    db.close()
  }
}

async function createSnapshot(source, temp, archive, key) {
  const db = new DatabaseSync(source, { readOnly: true })
  try {
    db.exec('PRAGMA busy_timeout=5000')
    await backup(db, temp)
  } finally {
    db.close()
  }
  check((await stat(temp)).size + magic.length + nonceSize + tagSize <= maxSize, 'Снимок превышает 8 ГиБ.')
  const iv = randomBytes(nonceSize)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(magic)
  const output = createWriteStream(archive, privateFile)
  output.write(Buffer.concat([magic, iv]))
  await pipeline(createReadStream(temp), cipher, output)
  await appendFile(archive, cipher.getAuthTag())
}

// SQLite only sees the private staging file after authentication of the entire encrypted stream.
async function verify(archive, target, key) {
  const input = await open(archive, 'r')
  try {
    const { size } = await input.stat()
    const header = Buffer.alloc(magic.length + nonceSize)
    const tag = Buffer.alloc(tagSize)
    check(size > header.length + tagSize && size <= maxSize, 'Недопустимый размер архива.')
    await input.read(header, 0, header.length, 0)
    await input.read(tag, 0, tagSize, size - tagSize)
    check(header.subarray(0, magic.length).equals(magic), 'Неизвестный формат архива.')
    const cipher = createDecipheriv('aes-256-gcm', key, header.subarray(magic.length))
    cipher.setAAD(magic)
    cipher.setAuthTag(tag)
    const stream = input.createReadStream({ start: header.length, end: size - tagSize - 1, autoClose: false })
    await pipeline(stream, cipher, createWriteStream(target, privateFile))
  } finally {
    await input.close()
  }
  return validate(target)
}

async function cloud(action, file, name, env, send) {
  const { SHOP_WEBDAV_URL: root, SHOP_WEBDAV_USER: user, SHOP_WEBDAV_PASSWORD: password } = env
  const url = URL.parse(root)
  check(url?.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash &&
    url.pathname.endsWith('/') && user && !user.includes(':') && password, 'Проверьте параметры SHOP_WEBDAV.')
  const remote = new URL(name, url)
  const headers = { Authorization: 'Basic ' + Buffer.from(user + ':' + password).toString('base64') }
  const options = { redirect: 'error', signal: AbortSignal.timeout(120000), headers }
  if (action === 'download') {
    const response = await send(remote, { ...options, method: 'GET' })
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel()
      throw new BackupError('WebDAV не вернул архив.')
    }
    let total = 0
    await pipeline(response.body, async function* (chunks) {
      for await (const chunk of chunks) {
        total += chunk.length
        check(total <= maxSize, 'Архив превышает 8 ГиБ.')
        yield chunk
      }
    }, createWriteStream(file, privateFile))
    return
  }
  const previous = await send(remote, { ...options, method: 'HEAD' })
  await previous.body?.cancel()
  check(previous.status === 404, 'WebDAV не подтвердил, что имя свободно.')
  const body = createReadStream(file)
  try {
    const response = await send(remote, {
      ...options, method: 'PUT', duplex: 'half', body,
      headers: { ...headers, 'If-None-Match': '*', 'Content-Type': 'application/octet-stream',
        'Content-Length': String((await stat(file)).size) },
    })
    await response.body?.cancel()
    check(response.status === 201, 'WebDAV не подтвердил создание нового файла.')
  } finally {
    body.destroy()
  }
}

async function privateDirectory(path) {
  check(!path.split(/[\\/]/).some(part => /^(public|dist)$/i.test(part)), 'Используйте закрытый каталог.')
  await mkdir(path, { recursive: true, mode: 0o700 })
  const dir = await realpath(path)
  check(!dir.split(/[\\/]/).some(part => /^(public|dist)$/i.test(part)), 'Используйте закрытый каталог.')
  return dir
}

export async function runBackup(action, env = process.env, send = fetch) {
  check(['create', 'verify', 'restore', 'upload', 'download'].includes(action), 'Выберите create, verify, restore, upload или download.')
  const key = Buffer.from(env.SHOP_BACKUP_KEY ?? '', 'base64')
  check(key.length === 32 && key.toString('base64') === env.SHOP_BACKUP_KEY, 'SHOP_BACKUP_KEY должен содержать 32 байта в Base64.')
  const name = env.SHOP_BACKUP_FILE || (action === 'create' ? 'shop-' + randomUUID() + '.shopbak' : '')
  check(/^[A-Za-z0-9][A-Za-z0-9_-]{0,100}\.shopbak$/.test(name) && basename(name) === name, 'Проверьте SHOP_BACKUP_FILE.')
  const root = await privateDirectory(resolve(env.SHOP_BACKUP_DIR || join(data, 'backups')))
  const archive = join(root, name)
  const restore = action === 'restore'
  const create = action === 'create' || action === 'download'
  if (restore) check(/\.sqlite$/i.test(env.SHOP_RESTORE_DB ?? ''), 'Укажите новый файл SHOP_RESTORE_DB с расширением .sqlite.')
  const target = restore ? resolve(env.SHOP_RESTORE_DB) : archive
  if (restore || create) await checkTarget(target)
  if (!create) check((await lstat(archive)).isFile(), 'Нужен обычный файл архива.')
  const staging = await mkdtemp(join(await privateDirectory(dirname(target)), '.shop-'))
  try {
    const file = join(staging, 'encrypted')
    const restored = join(staging, 'restored.sqlite')
    if (action === 'create') {
      await createSnapshot(env.SHOP_DB || join(data, 'shop.sqlite'), join(staging, 'snapshot.sqlite'), file, key)
    } else if (action === 'download') {
      await cloud(action, file, name, env, send)
    } else {
      check((await stat(archive)).size <= maxSize, 'Архив превышает 8 ГиБ.')
      await copyFile(archive, file)
    }
    const counts = await verify(file, restored, key)
    if (restore) {
      const copy = new DatabaseSync(restored)
      try {
        const exists = copy.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
        copy.exec('PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE')
        for (const table of ['sessions','buyer_invites','cml_chunks','cml_sessions','oidc_pending','login_slots','bitrix_pending']) {
          if (exists.get(table)) copy.exec('DELETE FROM '+table)
        }
        if (exists.get('mail_queue')) copy.exec("UPDATE mail_queue SET state='review' WHERE state IN ('queued','sending')")
        copy.exec('COMMIT')
      } finally { copy.close() }
      validate(restored)
    }
    if (action === 'upload') await cloud(action, file, name, env, send)
    if (create || restore) {
      const ready = restore ? restored : file
      await chmod(ready, 0o600)
      await checkTarget(target)
      // link creates a new directory entry atomically and fails if another job won the race.
      try {
        await link(ready, target)
      } catch (error) {
        if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'].includes(error.code)) throw error
        // Windows restricted profiles and some filesystems do not permit hard links.
        await copyFile(ready, target, constants.COPYFILE_EXCL)
      }
    }
    return { action, archive: name, counts }
  } finally {
    await rm(staging, { recursive: true, force: true, maxRetries: 3 })
  }
}

if (import.meta.main) {
  try {
    const result = await runBackup(process.argv[2])
    console.log(JSON.stringify(result))
  } catch (error) {
    console.error(error instanceof BackupError ? error.message : 'Операция не выполнена. Проверьте ключ, архив, доступ к файлам и подключение.')
    process.exitCode = 1
  }
}
