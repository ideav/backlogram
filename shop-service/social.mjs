import { createHash, randomBytes } from 'node:crypto'

const random = () => randomBytes(32).toString('hex')
const cookie = '__Host-shop-oidc'
const safe = url => url?.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash

function login(db, issuer, subject) {
  let buyer = db.prepare('SELECT buyer FROM social WHERE issuer=? AND subject=?').get(issuer, subject)?.buyer
  if (!buyer) {
    // The login contains a reserved character that cannot pass local registration or password login.
    buyer = db.prepare('INSERT INTO buyers(login,salt,verifier) VALUES(?,?,?)')
      .run('@oidc_' + random(), random(), randomBytes(64)).lastInsertRowid
    db.prepare('INSERT INTO social(issuer,subject,buyer) VALUES(?,?,?)').run(issuer, subject, buyer)
  }
  const token = random()
  db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now())
  db.prepare('INSERT INTO sessions(digest,buyer,expires) VALUES(?,?,?)')
    .run(createHash('sha256').update(token).digest('hex'), buyer, Date.now() + 86400000)
  return token
}

export function createSocial({ db, transaction, env = process.env, transport }) {
  const { SHOP_OIDC_ISSUER: issuer, SHOP_OIDC_CLIENT_ID: id, SHOP_OIDC_CLIENT_SECRET: secret, SHOP_URL } = env
  const site = URL.parse(SHOP_URL)
  if (!issuer && !id && !secret) return (req, res, url) => {
    if (req.method !== 'GET' || url.pathname !== '/oidc/info') return false
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ provider: null }))
    return true
  }
  const provider = URL.parse(issuer)
  if (!id || !secret || !safe(site) || site.pathname !== '/' || !safe(provider) ||
      provider.pathname.includes('/.well-known/')) throw new Error('Проверьте SHOP_URL и настройки SHOP_OIDC.')
  const callback = site.origin + '/oidc/callback'
  db.exec(`CREATE TABLE IF NOT EXISTS social (
    issuer TEXT NOT NULL, subject TEXT NOT NULL, buyer INTEGER UNIQUE NOT NULL REFERENCES buyers(id),
    PRIMARY KEY(issuer,subject)
  ) STRICT`)
  const pending = new Map()
  let discovery
  async function discover(client) {
    const options = { timeout: 10, execute: [client.enableNonRepudiationChecks] }
    if (transport) options[client.customFetch] = transport
    const config = await client.discovery(provider, id, { client_secret: secret }, client.ClientSecretBasic(secret), options)
    const metadata = config.serverMetadata()
    if (metadata.issuer !== issuer || ![metadata.authorization_endpoint, metadata.token_endpoint, metadata.jwks_uri]
      .every(endpoint => safe(URL.parse(endpoint)))) throw new Error('Некорректные метаданные OpenID.')
    return config
  }

  return async (req, res, url) => {
    if (req.method !== 'GET' || !['/oidc/info', '/oidc/start', '/oidc/callback'].includes(url.pathname)) return false
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    if (url.pathname === '/oidc/info') {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ provider: provider.hostname }))
      return true
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    for (const [key, info] of pending) if (Date.now() >= info.until) pending.delete(key)
    try {
      const client = await import('openid-client')
      if (url.pathname === '/oidc/start') {
        discovery ??= discover(client).catch(error => { discovery = undefined; throw error })
        const config = await discovery
        const pkceCodeVerifier = client.randomPKCECodeVerifier()
        const expectedNonce = client.randomNonce()
        const expectedState = client.randomState()
        const target = client.buildAuthorizationUrl(config, {
          response_type: 'code', redirect_uri: callback, scope: 'openid',
          state: expectedState, nonce: expectedNonce, code_challenge_method: 'S256',
          code_challenge: await client.calculatePKCECodeChallenge(pkceCodeVerifier),
        })
        const key = random()
        if (pending.size >= 1024) pending.delete(pending.keys().next().value)
        pending.set(key, { pkceCodeVerifier, expectedNonce, expectedState, until: Date.now() + 300000 })
        res.setHeader('Set-Cookie', cookie + '=' + key + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=300')
        res.writeHead(303, { Location: target.href })
        res.end()
        return true
      }
      const key = req.headers.cookie?.match(/(?:^|;\s*)__Host-shop-oidc=([a-f0-9]{64})(?:;|$)/)?.[1]
      const info = pending.get(key)
      if (!info || info.expectedState !== url.searchParams.get('state')) throw new Error()
      pending.delete(key)
      res.setHeader('Set-Cookie', cookie + '=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0')
      const result = await client.authorizationCodeGrant(await discovery, new URL(callback + url.search), info)
      const subject = result.claims()?.sub
      if (typeof subject !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(subject)) throw new Error()
      const token = transaction(db, () => login(db, issuer, subject))
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'")
      res.end(`<!doctype html><html lang="ru"><meta charset="utf-8"><title>Вход</title>
        <meta name="buyer-session" content="${token}"><script defer src="/social.js"></script>
        <body>Завершаем вход…</body></html>`)
    } catch {
      res.statusCode = 400
      res.end('<!doctype html><html lang="ru"><meta charset="utf-8"><title>Вход</title><body>Не удалось войти. <a href="/#account">Вернуться в кабинет</a></body></html>')
    }
    return true
  }
}
