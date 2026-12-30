import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { createSocial } from './social.mjs'

const hash = value => createHash('sha256').update(value)
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
const issuer = 'https://oidc.example'
const env = {
  SHOP_URL: 'https://shop.example', SHOP_OIDC_CLIENT_ID: 'local-test',
  SHOP_OIDC_CLIENT_SECRET: 'synthetic-test-only', SHOP_OIDC_ISSUER: issuer,
}

function setup(t, requestScoped = false) {
  const dir = requestScoped && mkdtempSync(join(tmpdir(), 'shop-oidc-'))
  const database = dir ? join(dir, 'shop.sqlite') : ':memory:'
  const db = new DatabaseSync(database)
  t.after(() => {
    db.close()
    if (dir) rmSync(dir, { recursive: true, force: true })
  })
  db.exec(`CREATE TABLE buyers(id INTEGER PRIMARY KEY, login TEXT UNIQUE, salt TEXT, verifier BLOB);
    CREATE TABLE sessions(digest TEXT PRIMARY KEY, buyer INTEGER REFERENCES buyers(id), expires INTEGER);
    INSERT INTO buyers(login) VALUES ('existing');`)
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'local', alg: 'RS256' }
  const state = { calls: 0 }
  async function transport(url, options) {
    const path = new URL(url).pathname
    if (path === '/.well-known/openid-configuration') return Response.json({
      issuer, authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token',
      jwks_uri: issuer + '/keys', id_token_signing_alg_values_supported: ['RS256'],
    })
    if (path === '/keys') return Response.json({ keys: [jwk] })
    assert.equal(path, '/token')
    state.calls++
    const params = new URLSearchParams(options.body)
    assert.equal(params.get('redirect_uri'), env.SHOP_URL + '/oidc/callback')
    assert.equal(hash(params.get('code_verifier')).digest('base64url'), state.challenge)
    const now = Math.floor(Date.now() / 1000)
    const claims = { iss: issuer, sub: 'existing', preferred_username: 'existing', aud: 'local-test',
      exp: now + 100, iat: now, nonce: state.nonce, ...state.override }
    const input = encode({ alg: 'RS256', kid: 'local' }) + '.' + encode(claims)
    const signature = sign('RSA-SHA256', Buffer.from(input), pair.privateKey).toString('base64url')
    return Response.json({ access_token: 'unused', token_type: 'Bearer',
      id_token: input + '.' + (state.badSignature ? 'fake' : signature) })
  }
  const options = { env, transport, requestScoped, transaction: (_, work) => work() }
  const handle = !requestScoped && createSocial({ db, ...options })
  async function call(path, cookie) {
    const res = {
      headers: {}, status: 200,
      setHeader(name, value) { this.headers[name] = value },
      writeHead(code, headers) { this.status = code; Object.assign(this.headers, headers) },
      end(body) { this.body = body },
    }
    const connection = requestScoped && new DatabaseSync(database)
    try {
      const route = handle || createSocial({ db: connection, ...options })
      await route({ method: 'GET', headers: { cookie } }, res, new URL(path, env.SHOP_URL))
    } finally {
      if (connection) connection.close()
    }
    return res
  }
  async function start() {
    const result = await call('/oidc/start')
    assert.equal(result.status, 303)
    const params = new URL(result.headers.Location).searchParams
    assert.equal(params.get('code_challenge_method'), 'S256')
    assert.equal(params.get('scope'), 'openid')
    assert.match(result.headers['Set-Cookie'], /Secure; HttpOnly; SameSite=Lax/)
    state.nonce = params.get('nonce')
    state.challenge = params.get('code_challenge')
    const cookie = result.headers['Set-Cookie'].split(';')[0]
    const path = '/oidc/callback?code=test&state=' + params.get('state')
    return { cookie, path }
  }
  return { db, start, call, state }
}

test('#1278 — OIDC после переоткрытия SQLite проверяет срок и однократно принимает callback', async t => {
  const { db, start, call, state } = setup(t, true)
  const expired = await start()
  db.exec('UPDATE oidc_pending SET expires=0')
  assert.equal((await call(expired.path, expired.cookie)).statusCode, 400)
  const { path, cookie } = await start()
  assert.equal(db.prepare('SELECT count(*) n FROM oidc_pending').get().n, 1)
  assert.equal((await call(path + 'x', cookie)).statusCode, 400)
  assert.match((await call(path, cookie)).body, /buyer-session/)
  assert.equal((await call(path, cookie)).statusCode, 400)
  assert.equal(state.calls, 1)
})

test('#1278 — OIDC использует отдельный кабинет, одноразовый state и обычную сессию покупателя', async t => {
  const { db, start, call, state } = setup(t)
  for (let i = 0; i < 2; i++) {
    const { path, cookie } = await start()
    assert.equal((await call(path)).statusCode, 400)
    assert.equal((await call(path + 'x', cookie)).statusCode, 400)
    const result = await call(path, cookie)
    assert.equal(result.statusCode, undefined)
    assert.equal(result.headers['Cache-Control'], 'no-store')
    const token = result.body.match(/content="([a-f0-9]{64})"/)[1]
    assert.equal(db.prepare('SELECT buyer FROM sessions WHERE digest=?').get(hash(token).digest('hex')).buyer, 2)
    assert.equal((await call(path, cookie)).statusCode, 400)
  }
  assert.equal(db.prepare('SELECT count(*) n FROM buyers').get().n, 2)
  assert.equal(state.calls, 2)
})

test('#1278 — неверные nonce, issuer, audience и подпись не создают сессию', async t => {
  const { db, start, call, state } = setup(t)
  for (const override of [{ nonce: 'other' }, { iss: 'https://other.example' }, { aud: 'other' }, null]) {
    const { path, cookie } = await start()
    state.override = override
    state.badSignature = !override
    assert.equal((await call(path, cookie)).statusCode, 400)
  }
  assert.equal(state.calls, 4)
  assert.equal(db.prepare('SELECT count(*) n FROM sessions').get().n, 0)
  assert.equal(db.prepare('SELECT count(*) n FROM social').get().n, 0)
  const disabled = createSocial({ env: {} })
  assert.equal(disabled({ method: 'GET' }, {}, { pathname: '/oidc/start' }), false)
  const response = { setHeader() {}, end(body) { this.json = JSON.parse(body) } }
  assert.equal(disabled({ method: 'GET' }, response, { pathname: '/oidc/info' }), true)
  assert.deepEqual(response.json, { provider: null })
  assert.throws(() => createSocial({ env: { ...env, SHOP_OIDC_ISSUER: 'http://insecure.example' } }))
})
