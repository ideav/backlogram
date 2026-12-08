// crm#5956: в демо-режиме /bitrix24-demo/ импорт ограничен 500 записями из каждой таблицы.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// bitrix.js — классический скрипт для браузера; в пакете с "type": "module" он грузится как ESM
// и кладёт API в globalThis.B24Client.
await import('../public/bitrix24-demo/bitrix.js')
const B24 = globalThis.B24Client

const TOTAL = 3000
const ENTITIES = ['deals', 'leads', 'contacts', 'companies', 'tasks']
// Сотрудников грузим всех (crm#5942): иначе у сделок вместо имён «Сотрудник №…» — действующие менеджеры с большими ID.
const USERS_CAP = 5000

function page(method, start) {
  const rows = []
  for (let i = start; i < Math.min(start + 50, TOTAL); i++) {
    const id = TOTAL - i
    if (method === 'tasks.task.list') rows.push({ id: String(id), title: 'T' + id, status: '2' })
    else rows.push({ ID: String(id), STAGE_ID: 'NEW', CATEGORY_ID: '0', TITLE: 'X' + id })
  }
  return method === 'tasks.task.list' ? { tasks: rows } : rows
}

function fakeClient() {
  const requested = {}
  const note = (method, start) => { (requested[method] ||= []).push(start) }
  return {
    requested,
    call(method, params) {
      if (method === 'crm.category.list') return Promise.resolve({ result: { categories: [] } })
      note(method, params.start)
      return Promise.resolve({ result: page(method, params.start), total: TOTAL })
    },
    batch(cmds) {
      const out = {}
      for (const [k, cmd] of Object.entries(cmds)) {
        const method = cmd.split('?')[0]
        if (method === 'crm.status.list') {
          out[k] = k === 'src' ? [] : [{ STATUS_ID: 'NEW', NAME: 'Новая', SORT: 10, SEMANTICS: '' }]
          continue
        }
        const start = Number(new URLSearchParams(cmd.split('?')[1]).get('start'))
        note(method, start)
        out[k] = page(method, start)
      }
      return Promise.resolve(out)
    },
  }
}

test('лимит демо — 500 для каждой таблицы', () => {
  assert.equal(B24.DEMO_LIMIT, 500)
  for (const e of ENTITIES) assert.equal(B24.CAPS[e], 500, e)
  assert.equal(B24.CAPS.users, USERS_CAP)
})

test('из большого портала грузится не больше 500 записей каждой таблицы', async () => {
  const client = fakeClient()
  const ds = await B24.loadAll(client, () => {})
  assert.equal(ds.deals.length, 500)
  assert.equal(ds.leads.length, 500)
  assert.equal(Object.keys(ds.contacts).length, 500)
  assert.equal(Object.keys(ds.companies).length, 500)
  assert.equal(ds.managers.length, TOTAL)
  assert.equal(ds.truncated.users, undefined)
  assert.equal(ds.tasks.length, 500)
  for (const e of ENTITIES) assert.deepEqual(ds.truncated[e], { loaded: 500, total: TOTAL }, e)
  // лишних страниц не запрашиваем: 500 / 50 = 10 страниц на метод
  for (const [method, starts] of Object.entries(client.requested)) {
    if (method === 'user.get') continue
    assert.ok(starts.length <= 10, method + ': ' + starts.length + ' страниц')
    assert.ok(Math.max(...starts) < 500, method)
  }
})

test('подпись демо говорит о 500 записях, bitrix.js с новой версией против годового кэша', () => {
  const html = readFileSync(new URL('../public/bitrix24-demo/index.html', import.meta.url), 'utf8')
  assert.match(html, /не больше 500 последних записей из каждого раздела, сотрудников — всех/)
  assert.doesNotMatch(html, /5 000 сделок/)
  assert.match(html, /<script src="bitrix\.js\?v=\d+"><\/script>/)
})
