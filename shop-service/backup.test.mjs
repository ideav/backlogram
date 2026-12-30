import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, readFile, readdir, writeFile, rm } from 'node:fs/promises'
import { buffer } from 'node:stream/consumers'
import { runBackup } from './backup.mjs'
import { createShop } from './server.mjs'
import { once } from 'node:events'

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'test-shop-backup-'))
  const env = {
    SHOP_DB: join(dir, 'live.sqlite'), SHOP_RESTORE_DB: join(dir, 'restored.sqlite'),
    SHOP_BACKUP_KEY: randomBytes(32).toString('base64'), SHOP_BACKUP_DIR: join(dir, 'archive'),
    SHOP_BACKUP_FILE: 'one.shopbak', SHOP_WEBDAV_USER: 'tester', SHOP_WEBDAV_PASSWORD: 'example',
    SHOP_WEBDAV_URL: 'https://storage.example.org/dav/shop/',
  }
  const db = new DatabaseSync(env.SHOP_DB)
  t.after(async () => {
    db.close()
    await rm(dir, { recursive: true, force: true })
  })
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE products(id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE orders(id INTEGER PRIMARY KEY, product INTEGER REFERENCES products(id));
    CREATE TABLE pages(id INTEGER PRIMARY KEY);
    INSERT INTO products VALUES(1,'private-test-product');
    INSERT INTO orders VALUES(1,1);`)
  return { db, env, dir, file: join(env.SHOP_BACKUP_DIR, env.SHOP_BACKUP_FILE) }
}

test('#1278 — снимок работающей SQLite, пробное восстановление, запрет замены', async t => {
  const { db, env, file } = await setup(t)
  db.exec("CREATE TABLE sessions(token TEXT); INSERT INTO sessions VALUES('revoked'); CREATE TABLE mail_queue(state TEXT); INSERT INTO mail_queue VALUES('queued'),('sending'),('sent')")
  assert.deepEqual((await runBackup('create', env)).counts, { products: 1, orders: 1, pages: 0 })
  assert.ok(!(await readFile(file)).includes('private-test-product'))
  db.exec('INSERT INTO orders VALUES(2,1)')
  await assert.rejects(runBackup('create', env), /уже существует/)
  assert.equal((await runBackup('verify', env)).counts.orders, 1)
  await assert.rejects(runBackup('restore', { ...env, SHOP_RESTORE_DB: env.SHOP_DB }), /уже существует/)
  await runBackup('restore', env)
  await assert.rejects(runBackup('restore', env), /уже существует/)
  const restored = new DatabaseSync(env.SHOP_RESTORE_DB, { readOnly: true })
  try {
    assert.equal(restored.prepare('SELECT COUNT(*) n FROM orders').get().n, 1)
    assert.equal(restored.prepare('SELECT count(*) n FROM sessions').get().n,0)
    assert.equal(restored.prepare("SELECT count(*) n FROM mail_queue WHERE state='review'").get().n,2)
    assert.equal(restored.prepare('SELECT name FROM products').get().name, 'private-test-product')
    assert.equal(db.prepare('SELECT COUNT(*) n FROM orders').get().n, 2)
  } finally {
    restored.close()
  }
})

test('#1278 — ошибка ключа, повреждение, неверные пути и нарушения связей не публикуют файл', async t => {
  const { env, file, dir, db } = await setup(t)
  await assert.rejects(runBackup('create', { ...env, SHOP_BACKUP_FILE: '../one.shopbak' }))
  await assert.rejects(runBackup('create', { ...env, SHOP_BACKUP_DIR: join(dir, 'public') }))
  await assert.rejects(runBackup('create', { ...env, SHOP_BACKUP_KEY: 'short' }))
  await runBackup('create', env)
  await assert.rejects(runBackup('restore', { ...env, SHOP_BACKUP_KEY: randomBytes(32).toString('base64') }))
  const bytes = await readFile(file)
  bytes[100] ^= 1
  await writeFile(file, bytes)
  await assert.rejects(runBackup('restore', env))
  assert.ok(!(await readdir(dir)).includes('restored.sqlite'))
  db.exec('PRAGMA foreign_keys=OFF; INSERT INTO orders VALUES(2,999)')
  await assert.rejects(runBackup('create', { ...env, SHOP_BACKUP_FILE: 'bad.shopbak' }), /целостности/)
  assert.deepEqual(await readdir(env.SHOP_BACKUP_DIR), ['one.shopbak'])
})

test('#1278 — WebDAV HTTPS, условный PUT, обратная проверка и запрет перезаписи', async t => {
  const { env, file, dir } = await setup(t)
  const remote = { ...env, SHOP_BACKUP_DIR: join(dir, 'download') }
  let data
  let calls = 0
  const send = async (url, options) => {
    calls++
    assert.equal(url.href, env.SHOP_WEBDAV_URL + 'one.shopbak')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.Authorization, 'Basic ' + Buffer.from('tester:example').toString('base64'))
    if (options.method === 'HEAD') return new Response(null, { status: data ? 200 : 404 })
    if (options.method === 'GET') return new Response(data)
    assert.equal(options.method, 'PUT')
    assert.equal(options.headers['If-None-Match'], '*')
    data = await buffer(options.body)
    assert.deepEqual(data, await readFile(file))
    return new Response(null, { status: 201 })
  }
  await runBackup('create', env, send)
  for (const url of ['http://storage.example.org/', 'https://user:secret@storage.example.org/']) {
    await assert.rejects(runBackup('upload', { ...env, SHOP_WEBDAV_URL: url }, send))
  }
  assert.equal(calls, 0)
  await runBackup('upload', env, send)
  await assert.rejects(runBackup('upload', env, send), /свободно/)
  assert.equal(calls, 3)
  await runBackup('download', remote, send)
  assert.equal((await runBackup('restore', remote, send)).counts.orders, 1)
  data[100] ^= 1
  const bad = join(dir, 'broken')
  await assert.rejects(runBackup('download', { ...env, SHOP_BACKUP_DIR: bad }, send))
  assert.deepEqual(await readdir(bad), [])
})

test('#1278 — магазин открывает восстановленный снимок с сохранёнными данными', async t => {
  const { env, dir } = await setup(t)
  env.SHOP_DB = join(dir, 'actual.sqlite')
  const token = 'test-only-local-backup-key-1278'
  async function serve(database, action) {
    const server = createShop({ token, database })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    try {
      await action('http://127.0.0.1:' + server.address().port)
    } finally {
      await new Promise(resolve => server.close(resolve))
    }
  }
  await serve(env.SHOP_DB, async url => {
    const response = await fetch(url + '/api/products', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Проверка', stock: 4, price: 2710 }),
    })
    assert.equal(response.status, 200)
    const results = await Promise.allSettled([runBackup('create', env), runBackup('create', env)])
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  })
  await runBackup('restore', env)
  await serve(env.SHOP_RESTORE_DB, async url => {
    const shop = await (await fetch(url + '/api/shop')).json()
    assert.equal(shop.products[0].name, 'Проверка')
    assert.equal(shop.products[0].price, 2710)
  })
})
