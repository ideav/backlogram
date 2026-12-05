// ideav/backlogram#1073: локальная лицензия допускает до 5 серверов под среды
// кроме прод (dev, uat, ci, cob/bcp, cert, train…), идентичных проду.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SERVICES, LICENSE_SCOPE as L } from '../src/data/services.mjs'

test('условие о серверах сред: до 5, идентичны проду', () => {
  assert.equal(L.environments.max, 5)
  for (const n of ['dev', 'uat', 'ci', 'bcp', 'cert', 'train']) assert.ok(L.environments.names.some((x) => x.includes(n)), n)
  assert.match(L.environments.text, /до 5 серверов/)
  assert.match(L.environments.text, /те же проекты/)
  assert.match(L.environments.text, /нет ничего, чего нет на проде/)
})

test('карточка, окно и FAQ не противоречат условию', () => {
  const lic = SERVICES.find((s) => s.id === L.serviceId)
  // Владелец 06.12: в карточке пункта нет, условие живёт только в окне.
  assert.ok(!lic.features.some((f) => /серверов под среды|коннектор/i.test(f)))
  const testFaq = L.faq.find((f) => /тестовый сервер/.test(f.q))
  assert.match(testFaq.a, /^Нет\./)
  assert.doesNotMatch(L.faq.map((f) => f.a).join(' '), /постоянный второй сервер требует второй лицензии/)
  assert.match(readFileSync(new URL('../src/components/ServiceFeatureText.tsx', import.meta.url), 'utf8'), /L\.environments\.text/)
})

test('помощь и база знаний упоминают серверы сред', () => {
  const help = readFileSync(new URL('../src/data/help/onprem.mjs', import.meta.url), 'utf8')
  assert.match(help, /LICENSE_SCOPE\.environments/)
  const kb = readFileSync(new URL('../src/data/knowledgeBase.ts', import.meta.url), 'utf8')
  assert.match(kb, /до 5 серверов под другие среды/)
})

test('лендинг excel-to-app: в карточке лицензии нет пункта о серверах сред', () => {
  const src = readFileSync(new URL('../site-excel/src/content.ts', import.meta.url), 'utf8')
  const card = src.slice(src.indexOf("title: 'Локальная лицензия (on-premise)'"))
  assert.doesNotMatch(card.slice(0, 800), /серверов под среды|Любые коннекторы/)
})

test('лендинг excel-to-app: «одну установку» в карточке лицензии открывает окно', () => {
  const src = readFileSync(new URL('../site-excel/src/content.ts', import.meta.url), 'utf8')
  const card = src.slice(src.indexOf("title: 'Локальная лицензия (on-premise)'")).slice(0, 800)
  assert.match(card, /'Действует на одну установку'/)
  assert.match(card, /scopeLink: true/)
  const pricing = readFileSync(new URL('../site-excel/src/Pricing.tsx', import.meta.url), 'utf8')
  assert.match(pricing, /plan\.scopeLink \? <LicenseScopeText/)
  const dlg = readFileSync(new URL('../site-excel/src/LicenseScopeDialog.tsx', import.meta.url), 'utf8')
  assert.match(dlg, /src\/data\/services\.mjs/)
  assert.match(dlg, /L\.environments\.text/)
})
