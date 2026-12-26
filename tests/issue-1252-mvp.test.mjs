import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mvp } from '../src/data/mvp.mjs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('#1268: успешная заявка MVP попадает в журнал, подтверждение остаётся ручным', () => {
  const page = read('src/pages/StartupMvp.tsx')
  assert.match(page, /onSent=\{lead => pushLedger\('startup-mvp', lead\)\}/)
  assert.doesNotMatch(page, /sol_lead_ok/)
  assert.match(read('src/components/LeadForm.tsx'), /if \(json\.ok\) \{[\s\S]*?onSent\?\.\(/)
})

test('#1252: срок первого показа и состав предложения', () => {
  assert.equal(mvp.heading, 'MVP за 2 часа')
  assert.equal(mvp.price, '37 500 ₽')
  assert.match(mvp.lead, /через два часа после интервью покажем первую рабочую версию/)
  assert.deepEqual(mvp.steps.map(([title]) => title), [
    'Интервью на 30–40 минут', 'Экспресс-анализ', 'Первый показ', 'Доработка и упаковка',
  ])
})

test('#1252: страница с формой доступна в SPA и статической сборке', () => {
  assert.match(read('src/router.tsx'), /path: 'mvp.html', element: <StartupMvp/)
  assert.match(read('src/pages/StartupMvp.tsx'), /<LeadForm source="startup-mvp" serverSource="MVP за 2 часа"/)
  assert.match(read('public/sitemap.xml'), /https:\/\/ideav.ru\/mvp.html/)
  assert.match(JSON.parse(read('package.json')).scripts.build, /prerender-mvp\.mjs.*prerender-landing\.mjs/)
})
