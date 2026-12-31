import test from 'node:test'
import assert from 'node:assert/strict'
import { buildIntegram, syncIntegram } from '../harada-service/integram.mjs'
import { schema } from '../harada-service/integram-schema.mjs'

function fixture() {
  const dirs = Array.from({ length: 8 }, (_, i) => ({
    id: String(i), name: 'Тема ' + i,
    actions: Array.from({ length: 8 }, (_, j) => ({
      id: i + '-' + j, text: 'Шаг ' + j, days: [1, 3, 5], focus: !j,
    })),
  }))
  const state = { dirs, created: '2026-12-31', goal: { title: 'Цель', start: 0, target: 1, unit: 'км', metric: 'Путь', date: '2027-01-15' },
    marks: {}, measurements: {}, reviews: {}, archive: [], view: 'grid', palette: 0 }
  const tables = {}
  let serial = 1000
  function collect(t) {
    tables[t.name] = { id: ++serial, fields: { 'Ключ Харады': ++serial } }
    t.children.forEach(collect)
  }
  schema.tables.forEach(collect)
  const roles = Object.fromEntries(schema.roles.map(r => [r.name, { id: ++serial }]))
  const reports = Object.fromEntries(schema.reports.map(r => [r.name, { id: ++serial }]))
  const records = new Map()
  const users = new Map([['server', 'admin']])
  const batches = []
  const options = {
    state, ownerId: 'owner', db: 'training', admin: { token: 'server' },
    env: { HARADA_INTEGRAM_URL: 'https://example.invalid' },
    save(cp) { options.checkpoint = cp },
    batches,
    async fetchImpl(url, { headers, body }) {
      const actor = users.get(headers['X-Authorization'])
      const { pathname, searchParams } = new URL(url)
      const path = pathname.split('/').slice(2).join('/')
      const json = Response.json
      const deny = () => new Response('', { status: 403 })
      if (path === 'xsrf') return json({ role: actor, user: actor, _xsrf: 'xsrf-' + actor })
      if (body) assert.equal(body.get('_xsrf'), 'xsrf-' + actor)
      if (path === '_d_schema') return json({ ok: true, tables, reports, roles })
      if (path === '_m_batch') {
        const ops = JSON.parse(body.get('ops'))
        batches.push(ops)
        const results = []
        ops.forEach(({op, up, fields, id}, n) => {
          if (options.fail && n === 3) return results.push({ n, op, ok: false })
          if (op === 'new') {
            id = ++serial
            if (String(up).startsWith(':id')) up = results[+up.slice(3)].id
            records.set(fields['Ключ Харады'], { id, up, ...fields })
          }
          results.push({ op, n, id, ok: true })
        })
        if (options.lost) throw new Error('secret')
        return json({ results })
      }
      if (path === 'object/18/') return actor === 'admin' ? json([]) : deny()
      if (path === 'object/151/') return json([])
      if (path.startsWith('object/')) {
        const key = [...searchParams.values()].at(-1)
        return json(records.has(key) ? [records.get(key)] : [])
      }
      if (path === '_m_new/18') {
        users.set(body.get('t125'), body.get('t18'))
        return json({ id: ++serial })
      }
      if (path === '_m_new/151') return json({ id: ++serial })
      if (path === 'dir_admin/') return json({ ok: true, action: 'upload' })
      if (path.startsWith('harada_')) return new Response('<section data-harada="' + path.slice(7) + '">')
      if (path === 'report/harada_map')
        return json([...records.keys()].filter(k => k.startsWith('action-')).map(k => ({ 'Действие — Ключ Харады': k })))
      if (path.startsWith('report/')) return json([])
      if (path.startsWith('_m_set/'))
        return actor === 'harada_mentor' && !options.excess ? deny() : json({ obj: +path.split('/')[1] })
      throw new Error('unexpected ' + path)
    },
  }
  return options
}

test('#1316. Вход через кабинет создаёт одну базу без пароля',async()=>{
  const options=fixture()
  delete options.db
  options.admin={cabinet:'cabinet-session'}
  const original=options.fetchImpl
  let databases=0
  options.fetchImpl=async(url,opts)=>{
    const request=new URL(url)
    if(request.pathname==='/my/xsrf')return Response.json({_xsrf:'cabinet-xsrf'})
    if(request.pathname==='/my/_new_db/'){
      assert.equal(opts.body.get('_xsrf'),'cabinet-xsrf')
      assert.equal(request.searchParams.get('template'),'RU')
      databases++
      return Response.json({status:'Ok',id:123})
    }
    if(opts.headers.Cookie==='idb_my=cabinet-session'){
      assert.equal(request.pathname,'/'+options.checkpoint.db+'/')
      assert.equal(request.search,'')
      return new Response('',{headers:{'set-cookie':'idb_'+options.checkpoint.db+'=session-for-owner-123456; HttpOnly'}})
    }
    if(opts.headers['X-Authorization']==='session-for-owner-123456')opts.headers['X-Authorization']='server'
    return original(url,opts)
  }
  await buildIntegram(options)
  await syncIntegram(options)
  assert.equal(databases,1)
  assert.ok(!JSON.stringify(options.checkpoint).includes('cabinet-session'))
})

test('#1316. Карта, частичный отказ, повтор только одной операции и одна отметка за дату', async () => {
  const options = fixture()
  options.fail = true
  await assert.rejects(buildIntegram(options), /Данные/)
  assert.equal(options.batches[0].length, 74)
  assert.equal(options.batches[0][2].up, ':id1')
  options.fail = false
  const result = await buildIntegram(options)
  assert.equal(options.batches[1].length, 1)
  assert.equal(options.batches[1][0].up, options.checkpoint.rows['dir-0'].id)
  assert.equal(result.stages.at(-1), 'Проверка ролей')
  await buildIntegram(options)
  assert.equal(options.batches.length, 2)
  delete options.admin
  options.state.marks['0-0:2026-12-31'] = { done: true }
  await syncIntegram(options)
  options.state.marks['0-0:2026-12-31'].done = false
  await syncIntegram(options)
  assert.deepEqual(options.batches.slice(-2).map(batch => batch[0].op), ['new', 'set'])
  assert.equal(options.batches.at(-1)[0].fields.Выполнено, '0')
  delete options.state.marks['0-0:2026-12-31']
  await syncIntegram(options)
  assert.equal(options.batches.at(-1)[0].op, 'del')
  await assert.rejects(syncIntegram({ ...options, ownerId: 'other' }), /Проверка карты/)
})

test('#1316. Потеря ответа после записи не приводит к повторному созданию', async () => {
  const options = fixture()
  options.lost = true
  await assert.rejects(buildIntegram(options), /Данные/)
  options.lost = false
  await buildIntegram(options)
  assert.equal(options.batches[1].length, 74)
  assert.ok(options.batches[1].every(op => op.op === 'set'))
})

test('#1316. Запись для наставника блокирует выдачу ссылки', async () => {
  const options = fixture()
  options.excess = true
  await assert.rejects(buildIntegram(options), /Проверка ролей/)
  assert.ok(!options.checkpoint.stages.includes('Проверка ролей'))
  assert.ok(schema.roles[1].grants.every(g => g.level === 'READ'))
})

test('#1316. Подмена базы и потеря прав не допускают записи', async () => {
  const options = fixture()
  await buildIntegram(options)
  await assert.rejects(syncIntegram({ ...options, db: 'other' }), /Проверка карты/)
  options.checkpoint.accounts.owner.token = 'server'
  await assert.rejects(syncIntegram(options), /Данные/)
  assert.equal(options.batches.length, 1)
})
