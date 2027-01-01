import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { PARTNER_DOCS } from '../src/data/partner-docs.mjs'
import { TERMS_CLAUSES } from '../src/data/terms.mjs'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')

test('#1324. Ограничения агента и самостоятельная работа адепта', () => {
  const sections = PARTNER_DOCS['partner-offer'].sections
  for (const n of [8, 13]) {
    const section = sections.find(s => s.h.startsWith(n + '.'))
    assert.match(JSON.stringify(section.blocks), /Telegram[^"]*YouTube/)
  }
  assert.match(JSON.stringify(sections[0]), /ИП на НПД, не могут быть агентами/)
  assert.match(JSON.stringify(sections[6]), /страховые взносы/)
  assert.match(JSON.stringify(PARTNER_DOCS['adept-offer']), /самозанятым/)
  assert.doesNotMatch(JSON.stringify(TERMS_CLAUSES), /без объяснения причин|integram\.io/)
})

test('#1324. Регистрация на эфир требует отдельного согласия до отправки', () => {
  const page = read('public/ai-transform/efir.html')
  assert.match(page, /name="consent" required/)
  for (const path of ['/soglasie.html', '/privacy.html']) assert.ok(page.includes(path))
  assert.match(page, /if \(!form.elements.namedItem\('consent'\).checked\)[^}]*return;[\s\S]*var payload/)
})

for (const file of [
  'index.html', 'start.html', 'public/acct.html', 'public/ai-transform/efir.html',
  'public/bitrix24-demo/index.html', 'public/bitrix24-demo/kak-eto-rabotaet.html',
  'public/bitrix24/tipovoe-tz.html', 'public/bitrix24/pochemu-nelzya.html',
]) {
  test('#1324. Метрика только по отдельному согласию — ' + file, () => {
    const page = read(file)
    assert.doesNotMatch(page, /mc\.yandex\.ru\/watch|webvisor:\s*true/)
    const scripts = [...page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
      .filter(m => m[1].includes('mc.yandex.ru/metrika'))
    assert.equal(scripts.length, 1)
    for (const initial of [null, 'no', '1', 'blocked', 'yes']) {
      let choice = initial
      let loads = 0
      let start, storage
      let reloads = 0
      const ctx = {
        localStorage: { getItem(key) {
          if (choice === 'blocked') throw Error()
          return key === 'ideav_analytics_v1' ? choice : '1'
        } },
        document: {
          scripts: [], createElement: () => ({}),
          getElementsByTagName: () => [{ parentNode: { insertBefore() { loads++ } } }],
        },
        location: { reload() { reloads++ }, href: 'https://ideav.ru/' },
        addEventListener(event, listener) { if (event === 'ideav-analytics') start = listener; if (event === 'storage') storage = listener },
      }
      ctx.window = ctx
      runInNewContext(scripts[0][1], ctx)
      assert.equal(loads, 0)
      assert.ok(page.includes('/analytics-consent.js'))
      runInNewContext(read('public/analytics-consent.js'), ctx)
      assert.equal(loads, initial === 'yes' ? 1 : 0)
      if (file === 'index.html' || file === 'start.html') {
        choice = 'yes'
        start()
        start()
        assert.equal(loads, 1)
        assert.equal(ctx.ym.a[0][2].webvisor, false)
        choice = 'no'
        storage({ key: 'ideav_analytics_v1' })
        assert.equal(reloads, 1)
      }
    }
  })
}
