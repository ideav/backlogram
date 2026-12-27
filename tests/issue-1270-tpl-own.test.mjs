import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

// Исполняем тот же inline-скрипт, который получает браузер, без сборки всего сайта.
const source = readFileSync(new URL('../scripts/prerender-site-excel.mjs', import.meta.url), 'utf8')
const fn = source.slice(source.indexOf('function tplScript('), source.indexOf('\n}', source.indexOf('function tplScript(')) + 2)
const render = vm.runInNewContext('(' + fn + ')', { METRIKA_ID: 112716451 })

function visit(storage = new Map(), search = '', webdriver = false) {
  let now = 0
  const goals = [], events = {}, utm = {}, contact = { value: 'test@example.org' }
  const button = { addEventListener(type, cb) { events[type] = cb } }
  const form = {
    ...button, valid: true, checkValidity() { return this.valid },
    querySelector(selector) {
      return { 'input[name=utm]': utm, 'input[name=contact]': contact, 'button[data-tpl-own]': button }[selector]
    },
  }
  vm.runInNewContext(render('tabel', '').slice(8, -9), {
    ...button, Date: { now: () => now }, URLSearchParams, location: { search }, navigator: { webdriver },
    sessionStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    document: { querySelectorAll: () => [], querySelector: () => form },
    ym(id, method, goal) { if (goal === 'tpl_own') goals.push(id) },
  })
  return { form, contact, goals, utm, gesture: () => events.pointerdown({ isTrusted: true }),
    click(ms = 3000) { now = ms; events.click() } }
}

test('#1270: валидная копия один раз за сессию, с проверкой на человека', () => {
  const storage = new Map()
  const v = visit(storage)
  v.click()
  v.gesture()
  v.click(2499)
  v.form.valid = false
  v.click()
  v.form.valid = true
  v.contact.value = '   '
  v.click()
  assert.deepEqual(v.goals, [])
  v.contact.value = 'test@example.org'
  v.click()
  v.click()
  assert.deepEqual(v.goals, [112716451])
  for (const page of [visit(storage), visit(new Map(), '', true)]) {
    page.gesture()
    page.click()
    assert.deepEqual(page.goals, [])
  }
})

test('#1270: источник демо сохраняется вместе с рекламными метками', () => {
  assert.equal(visit(undefined, '?utm_source=test&yclid=123&from=demo471').utm.value,
    'utm_source=test yclid=123 from=demo471')
  assert.equal(visit(undefined, '?from=unknown').utm.value, '')
})
