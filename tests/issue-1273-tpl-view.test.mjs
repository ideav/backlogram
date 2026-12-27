import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const src = readFileSync(new URL('../scripts/prerender-site-excel.mjs', import.meta.url), 'utf8')
const functions = ['pageHtml', 'tplScript', 'tplCaptureScript'].map(name => {
  const start = src.indexOf('function ' + name + '(')
  assert.notEqual(start, -1)
  return src.slice(start, src.indexOf('\n}', start) + 2)
}).join('\n')

function run(id) {
  const pageHtml = vm.runInNewContext(functions + '\npageHtml', {
    METRIKA_ID: id, CANONICAL: 'https://excel-to-app.ru/', BASE: '/', styles: [],
    escapeAttr: String, tplPromise: () => '',
    metrikaBlock: id ? '<script>window.ym = (...args) => calls.push(args); ym(112716451, "init")</script>' : '',
  })
  const html = pageHtml({ dir: 'tabel', tpl: 'tabel', body: '', jsonLd: '' })
  const calls = []
  const events = new EventTarget()
  const browser = vm.createContext({
    calls, URLSearchParams, location: { search: '' }, addEventListener: events.addEventListener.bind(events),
    document: { querySelectorAll: () => [], querySelector: () => null },
  })
  browser.window = browser
  for (const [, code] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) {
    vm.runInContext(code, browser)
  }
  events.dispatchEvent(new Event('DOMContentLoaded'))
  events.dispatchEvent(new Event('DOMContentLoaded'))
  return JSON.parse(JSON.stringify(calls))
}

test('#1273: загрузка шаблона ставит один tpl_view в очередь после init', () => {
  assert.deepEqual(run('112716451'), [
    [112716451, 'init'],
    [112716451, 'reachGoal', 'tpl_view', { page: 'tabel' }],
  ])
})

test('#1273: без счётчика страница запускается без целей', () => {
  assert.deepEqual(run(''), [])
})
