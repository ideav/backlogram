// Журнал подтверждаемых заявок (ideav/crm#5989): Директ платит только за подтверждённые владельцем заявки.
// Каждая рекламная страница на ideav.ru копирует заявку в «Заявка» базы solutions там же, где засчитывает цель.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('index.html подключает ledger.js с версией', () => {
  assert.match(read('index.html'), /<script src="\/download\/solutions\/ledger\.js\?v=\d+" defer><\/script>/)
})

test('LeadForm отдаёт данные заявки в onSent', () => {
  const f = read('src/components/LeadForm.tsx')
  assert.match(f, /onSent\?: \(lead: LeadInfo\) => void/)
  assert.match(f, /onSent\?\.\(\{ name:/)
})

test('лендинги пишут в журнал только на человеческой ветке', () => {
  const ad = read('src/pages/AdLanding.tsx')
  // #1157: тот же шаблон на главной пишет в журнал как 'home'.
  assert.match(ad, /if \(human\) pushLedger\(home \? 'home' : `landing:\$\{lp\.slug\}`, lead\)/)
  const focus = read('src/pages/FocusLanding.tsx')
  assert.match(focus, /if \(human\) pushLedger\(`focus:\$\{focus\?\.id \?\? 'hub'\}`, lead\)/)
})

test('ERP и Переезд с Б24 — источник в журнале', () => {
  assert.match(read('src/pages/ErpSistema.tsx'), /pushLedger\('erp', \{/)
  assert.match(read('src/pages/PereezdBitrix24.tsx'), /pushLedger\('pereezd-b24', lead\)/)
})

test('pushLedger не бросает без скрипта', async () => {
  const src = read('src/lib/ledger.ts')
  assert.match(src, /window\.IdeavLedger\?\.push/)
  assert.match(src, /catch/)
})
