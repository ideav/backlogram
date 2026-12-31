import { randomBytes, createHash } from 'node:crypto'
import { planRows, roles, schema } from './integram-schema.mjs'
import { assets, screens } from './integram-templates.mjs'
import { validate } from '../public/harada/model.mjs'

const digest = obj => createHash('sha256').update(JSON.stringify(obj)).digest('hex')
const id = n => Number.isSafeInteger(+n) && +n > 0
function check(value) {
  if (!value) throw new Error('Неожиданный ответ Интеграма')
}

function client(origin, db, fetchImpl, token) {
  let xsrf
  async function request(path, data, mode) {
    const headers = token ? { 'X-Authorization': token, Cookie: 'idb_' + db + '=' + token } : {}
    const body = data instanceof FormData ? data : data && new URLSearchParams(data)
    if (body && xsrf) body.set('_xsrf', xsrf)
    const res = await fetchImpl(origin + '/' + db + '/' + path + (path.includes('?') || mode === 'html' ? '' : '?JSON=1'), {
      headers, body, method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(25000),
    })
    if (mode === 'deny') return check(res.status === 403)
    check(res.ok)
    if (mode === 'html') return res.text()
    const json = await res.json()
    check(json && !json.error && !json.errors?.length && !json[0]?.error)
    return json
  }
  return {
    request,
    async enter(credentials, role, user) {
      if (!token) token = (await request('auth', { login: credentials.login, pwd: credentials.pwd })).token
      check(token)
      const who = await request('xsrf')
      check(who._xsrf && (!role || who.role === role) && (!user || who.user === user))
      xsrf = who._xsrf
    },
    async upload({ folder, name, content }) {
      const form = new FormData()
      for (const [key, value] of Object.entries({ token, [folder]: 1, add_path: '/', upload: 'Загрузить', rewrite: 1 }))
        form.append(key, value)
      form.append('userfile', new Blob([content]), name)
      const result = await request('dir_admin/', form)
      check(result.ok === true && result.action === 'upload')
    },
  }
}

async function provisionAccount(api, cp, key, save) {
  const login = 'harada_' + key
  const account = cp.accounts[key] ??= { token: randomBytes(32).toString('hex') }
  if (account.id) return
  await save()
  const users = await api.request('object/18/?JSON_OBJ&F_18=' + login)
  check(Array.isArray(users) && users.length <= 1)
  if (users.length) {
    check(users[0].r[0] === login)
    account.id = users[0].i
  } else {
    const created = await api.request('_m_new/18', {
      up: 1, t18: login, t125: account.token, t115: cp.roles[roles[key]].id,
    })
    check(!created.warnings)
    account.id = created.id
  }
  check(id(account.id))
  await save()
}

// A lost response can hide committed rows. Recover by stable key under the correct parent.
async function reconcile(api, cp, save) {
  for (const row of cp.pending || []) {
    const up = row.parent ? cp.rows[row.parent]?.id : 1
    if (!up) continue
    const query = 'object/' + cp.tables[row.table].id + '/?JSON_OBJ&NAMED&F_U=' + up
      + '&F_' + cp.tables[row.table].fields['Ключ Харады'] + '=' + encodeURIComponent(row.key)
    const found = await api.request(query)
    check(Array.isArray(found) && found.length <= 1)
    if (found.length) {
      check(found[0]['Ключ Харады'] === row.key && id(found[0].id) && +found[0].up === +up)
      cp.rows[row.key] = { ...row, id: found[0].id, hash: null }
    } else if (row.remove) delete cp.rows[row.key]
  }
  cp.pending = []
  await save()
}

async function writeData(api, cp, state, save) {
  if (cp.pending?.length) await reconcile(api, cp, save)
  const rows = planRows(state, cp.rows)
  const changed = rows.filter(r => cp.rows[r.key]?.hash !== digest(r))
  for (let offset = 0; offset < changed.length; offset += 1000) {
    const chunk = changed.slice(offset, offset + 1000)
    const newIds = new Map()
    const ops = chunk.map(({ key, table, parent, fields, remove }, n) => {
      const existing = cp.rows[key]
      check(Object.values(fields).every(s => !/^:id\d*$/.test(s.trim())))
      if (existing) {
        check(existing.parent === parent && existing.table === table)
        if (remove) {
          check(table === 'Отметка')
          return { op: 'del', id: existing.id }
        }
        return { op: 'set', id: existing.id, fields }
      }
      const up = parent ? cp.rows[parent]?.id || newIds.get(parent) : 1
      check(up)
      newIds.set(key, ':id' + n)
      return { op: 'new', id: cp.tables[table].id, up, fields }
    })
    cp.pending = chunk.filter(r => newIds.has(r.key) || r.remove)
      .map(({ key, table, parent, remove }) => ({ key, table, parent, remove }))
    await save()
    const { results } = await api.request('_m_batch', { ops: JSON.stringify(ops) })
    check(results?.length === ops.length && results.every((r, n) =>
      r.n === n && r.op === ops[n].op && typeof r.ok === 'boolean' &&
      (!r.ok || (id(r.id) && (r.op === 'new' || +r.id === +ops[n].id)))))
    results.forEach((result, n) => {
      if (!result.ok) return
      const row = chunk[n]
      if (row.remove) {
        delete cp.rows[row.key]
        return
      }
      cp.rows[row.key] = {
        id: result.id, table: row.table, parent: row.parent,
        hash: result.warnings ? null : digest(row), archived: !!row.archived,
      }
    })
    cp.pending = []
    await save()
    check(results.every(r => r.ok && !r.warnings))
  }
}

async function setupMenu(api, cp) {
  for (const role of Object.values(roles)) {
    const up = cp.roles[role].id
    const old = await api.request('object/151/?JSON_OBJ&F_U=' + up)
    check(Array.isArray(old))
    for (const [page, label] of Object.entries(screens)) {
      if (role === roles.mentor && page === 'settings') continue
      if (old.some(row => row.r[0] === label)) continue
      const result = await api.request('_m_new/151', { up, t151: label, t153: 'harada_' + page })
      check(id(result.id) && !result.warnings)
    }
  }
}

async function verify(api, cp, key) {
  const mentor = key === 'mentor'
  for (const page of Object.keys(screens)) {
    if (mentor && page === 'settings') continue
    const html = await api.request('harada_' + page, null, 'html')
    check(html.includes('data-harada="' + page + '"'))
  }
  for (const { name } of schema.reports) {
    const rows = await api.request('report/' + name + '?JSON_KV=1&LIMIT=1000')
    check(Array.isArray(rows))
    if (name === 'harada_map') {
      const present = new Set(rows.map(r => r['Действие — Ключ Харады']))
      const expected = Object.keys(cp.rows).filter(k => k.startsWith('action-') && !cp.rows[k].archived)
      check(expected.length === 64 && expected.every(k => present.has(k)))
    }
  }
  const path = '_m_set/' + cp.rows.map.id
  const data = { fields: JSON.stringify({ 'Статус цели': 'Активна' }) }
  if (mentor) await api.request(path, data, 'deny')
  else {
    const result = await api.request(path, data)
    check(+result.obj === +cp.rows.map.id && !result.warnings)
  }
  await api.request('object/18/?JSON_OBJ', null, 'deny')
}

export async function buildIntegram({
  state, ownerId, checkpoint = {}, save, db, admin, env = process.env, fetchImpl = fetch,
}) {
  const cp = structuredClone(checkpoint || {})
  const persist = () => save(structuredClone(cp))
  let phase = 'Проверка карты'
  async function stage(name, task, repeat = false) {
    phase = name
    if (!repeat && cp.stages.includes(name)) return
    cp.current = name
    await persist()
    await task()
    if (!cp.stages.includes(name)) cp.stages.push(name)
    cp.current = null
    await persist()
  }
  try {
    check(ownerId && (!cp.ownerId || cp.ownerId === ownerId))
    validate(state)
    const ready = !!cp.stages?.includes('Проверка ролей')
    const origin = new URL(env.HARADA_INTEGRAM_URL)
    check(origin.protocol === 'https:' && !origin.username && !origin.password)
    const credentials = admin || { login: env.HARADA_INTEGRAM_LOGIN, pwd: env.HARADA_INTEGRAM_PASSWORD }
    check(ready || credentials.cabinet || credentials.token || (credentials.login && credentials.pwd))
    check(!cp.origin || cp.origin === origin.origin)
    check(!db || !cp.db || cp.db === db)
    if (!cp.db) Object.assign(cp, {
      ownerId, db: db || 'h' + randomBytes(7).toString('hex'), origin: origin.origin,
      stages: [], rows: {}, accounts: {}, external: !!db,
    })
    check(/^[a-z][a-z0-9]{2,14}$/.test(cp.db) && cp.db !== 'my')
    const rows = planRows(state, cp.rows)
    check(new Set(rows.map(r => r.key)).size === rows.length)
    await stage('Проверка карты', async () => {
      check(rows.every(r => Object.values(r.fields).every(s => !/^:id\d*$/.test(s.trim()))))
    })
    const connect = token => client(cp.origin, cp.db, fetchImpl, token)
    let api = connect(credentials.token)
    phase = 'База'
    if (!cp.external && !cp.databaseId) {
      const cabinet = client(cp.origin, 'my', fetchImpl, credentials.cabinet || credentials.token)
      await cabinet.enter(credentials)
      if (cp.creating) {
        const list = await cabinet.request('report/313?JSON_KV=1')
        cp.databaseId = list.find(d => d.DB === cp.db)?.DBID
      }
      if (!cp.databaseId) {
        cp.creating = true
        await persist()
        const created = await cabinet.request('_new_db/?JSON=1&db=' + cp.db + '&template=RU',{descr:'Метод Харады'})
        check(created.status === 'Ok' && id(created.id))
        cp.databaseId = created.id
        await persist()
      }
    }
    if (!ready && credentials.cabinet) {
      // Cabinet SSO is only available on the HTML route, before following reenter.
      const session=await fetchImpl(cp.origin+'/'+cp.db+'/',{
        headers:{Cookie:'idb_my='+credentials.cabinet},redirect:'manual',signal:AbortSignal.timeout(8000)
      })
      const cookie=session.headers.get('set-cookie')||''
      const matched=cookie.match(new RegExp('(?:^|, *)idb_'+cp.db+'=([a-zA-Z0-9._-]{20,256})'))
      check(matched)
      api=connect(matched[1])
    }
    if (!ready) await api.enter(credentials, 'admin')
    await stage('База', async () => check(cp.external || id(cp.databaseId)))
    await stage('Структура и права', async () => {
      const result = await api.request('_d_schema', { json: JSON.stringify(schema) })
      check(result.ok && schema.roles.every(r => id(result.roles[r.name]?.id)))
      check(schema.reports.every(r => id(result.reports[r.name]?.id)))
      for (const row of rows) check(id(result.tables[row.table]?.id))
      const maps = await api.request('object/' + result.tables['Карта'].id + '/?JSON_OBJ&LIMIT=1')
      check(Array.isArray(maps) && !maps.length)
      cp.roles = result.roles
      cp.tables = result.tables
    })
    const user = async key => {
      const actor = connect(cp.accounts[key].token)
      await actor.enter(null, roles[key], 'harada_' + key)
      return actor
    }
    await stage('Данные', async () => writeData(ready ? await user('owner') : api, cp, state, persist), true)
    await stage('Пользователи', async () => {
      for (const key of Object.keys(roles)) await provisionAccount(api, cp, key, persist)
    })
    await stage('Экраны', async () => {
      for (const asset of assets()) await api.upload(asset)
    })
    await stage('Меню', () => setupMenu(api, cp))
    await stage('Проверка ролей', async () => {
      for (const key of Object.keys(roles)) await verify(await user(key), cp, key)
    })
    return { url: cp.origin + '/' + cp.db + '/harada_today', stages: cp.stages }
  } catch {
    throw new Error('Интеграм. Не завершён этап «' + phase + '».')
  }
}

export async function syncIntegram(options) {
  if (!options.checkpoint?.stages?.includes('Проверка ролей')) throw new Error('Сначала завершите сборку.')
  return buildIntegram(options)
}
