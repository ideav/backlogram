import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { MATRIX, matrixProblems, probesFor, scheduleRows, campaignPayload } from '../scripts/direct-probes.mjs'
import { summarize } from '../scripts/direct-probes-report.mjs'
import { pick, rawBody } from '../scripts/direct-probes-launch.mjs'
import { AD_PEEK_GOAL } from '../src/data/adLandings.mjs'

test('матрица зондов: тексты в лимитах Директа, у всех целей есть id', () => {
  assert.deepEqual(matrixProblems(MATRIX, {}), [])
})

test('у каждой посадки первая цель самая дешёвая, заявка — последняя и дороже', () => {
  for (const landing of Object.values(MATRIX.landings)) {
    const rub = landing.goals.map(g => g.rub)
    assert.ok(rub[0] <= 1, `${landing.title}: частая цель ≤ 1 ₽`)
    assert.deepEqual([...rub].sort((a, b) => a - b), rub)
  }
})

test('ячейки: посадка × набор × слот, кабинеты не смешиваются', () => {
  const cells = probesFor({ landings: 'tabel' })
  assert.equal(cells.length, Object.keys(MATRIX.kits).length * Object.keys(MATRIX.slots).length)
  assert.equal(new Set(cells.map(c => c.utm)).size, cells.length)
  assert.throws(() => probesFor({ landings: 'tabel,lp' }), /разных кабинетов/)
})

test('«окна»: будни ночью и вечером, выходные целиком', () => {
  const rows = scheduleRows(MATRIX.slots['search-gaps']).map(r => r.split(',').map(Number))
  const monday = rows[0].slice(1)
  assert.equal(monday[3], 100)
  assert.equal(monday[12], 0)
  assert.equal(monday[22], 100)
  assert.ok(rows[5].slice(1).every(h => h === 100))
})

test('стратегия: оплата по нескольким целям только на своей площадке', () => {
  const { landing, kit, slot } = probesFor({ landings: 'lp', kits: 'auto', slots: 'network-all' })[0]
  const tc = campaignPayload(landing, kit, slot, { env: {} }).TextCampaign
  assert.equal(tc.BiddingStrategy.Network.BiddingStrategyType, 'PAY_FOR_CONVERSION_MULTIPLE_GOALS')
  assert.equal(tc.BiddingStrategy.Search.BiddingStrategyType, 'SERVING_OFF')
  assert.equal(tc.PriorityGoals.Items[0].Value, 1_000_000)
})

test('отчёт: «стабильно» 5 из 7, «мёртвый» без показов 5+ дней, «новый» — моложе', () => {
  const goals = [{ name: 'g', id: 1 }]
  const days = ['01', '02', '03', '04', '05'].map(d => `2026-12-${d}\tЗонд а\t3\t1\t0.5\t1`)
  const tsv = ['Date\tCampaignName\tImpressions\tClicks\tCost\tConversions_1_AUTO', ...days, '2026-12-01\tЧужая\t9\t9\t9\t9'].join('\n')
  const starts = { 'Зонд б': '2026-11-20', 'Зонд в': '2026-12-08' }
  const items = summarize(tsv, goals, 7, ['Зонд а', 'Зонд б', 'Зонд в'], starts, '2026-12-09')
  assert.deepEqual(items.map(i => [i.name, i.verdict, i.conv.g]), [['Зонд а', 'стабильно', 5], ['Зонд б', 'мёртвый', 0], ['Зонд в', 'новый', 0]])
})

test('запуск: 19-значные Id не округляются', () => {
  const text = '{"result":{"Ads":[{"Id":17000000000123456789,"Status":"DRAFT"}]}}'
  assert.deepEqual(pick(text, 'Status'), [{ id: '17000000000123456789', value: 'DRAFT' }])
  assert.match(rawBody('moderate', { SelectionCriteria: { Ids: '__IDS__' } }, ['17000000000123456789']), /\[17000000000123456789\]/)
})

test('лендинг шлёт частую цель ad_lp_peek через проверку на человека', () => {
  assert.equal(AD_PEEK_GOAL, 'ad_lp_peek')
  const src = readFileSync(new URL('../src/pages/AdLanding.tsx', import.meta.url), 'utf8')
  assert.match(src, /reachHumanGoal\(AD_PEEK_GOAL/)
  assert.match(src, /onToggle=/)
  assert.match(src, /onPeek\('zoom'\)/)
})
