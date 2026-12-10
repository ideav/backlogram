import { test } from 'node:test'
import assert from 'node:assert/strict'

import { probeName } from '../scripts/direct-probes.mjs'
import { addFinds, cellOf, cellsOf, harvest, judge, planRotation, render, toPhrase } from '../scripts/direct-probes-rotate.mjs'

const goals = [{ name: 'peek', id: 1, rub: 1 }, { name: 'lead', id: 2, rub: 150 }]
const M = {
  landings: { a: { title: 'А', cabinet: 'c', goals }, b: { title: 'Б', cabinet: 'other', goals } },
  kits: { x: { title: 'икс', keywords: ['раз'] }, y: { title: 'игрек', keywords: ['два три'] } },
  slots: { s: { title: 'поиск', place: 'search' }, n: { title: 'сети', place: 'network' } },
}
const item = (name, extra = {}) => ({ name, verdict: 'пробы', shownDays: 2, impressions: 10, clicks: 1, cost: 0, conv: { peek: 0, lead: 0 }, state: 'ON', ...extra })

test('ячейки кабинета и поколение по имени кампании', () => {
  const cells = cellsOf('c', M)
  assert.equal(cells.length, 4)
  assert.equal(probeName(M.landings.a, M.kits.x, M.slots.s, 2), 'Зонд А икс поиск #2')
  assert.equal(cellOf('Зонд А икс поиск #2', cells).generation, 2)
  assert.equal(cellOf('Зонд А икс поиск', cells).key, 'a/x/s')
  assert.equal(cellOf('Зонд А икс поиск копия', cells), null)
})

test('решение: заявка → растёт, мёртвый → стоп, дорогое действие → стоп, остановленный не трогаем', () => {
  const a = M.landings.a
  assert.equal(judge(item('z', { conv: { peek: 0, lead: 1 }, cost: 180 }), a).action, 'grow')
  assert.equal(judge(item('z', { verdict: 'мёртвый' }), a).action, 'stop')
  assert.equal(judge(item('z', { cost: 40, conv: { peek: 2, lead: 0 } }), a).action, 'stop')
  assert.equal(judge(item('z', { cost: 12, conv: { peek: 9, lead: 0 } }), a).action, 'wait')
  assert.equal(judge(item('z', { verdict: 'стабильно', conv: { peek: 3, lead: 0 } }), a).action, 'grow')
  assert.equal(judge(item('z', { verdict: 'мёртвый', state: 'SUSPENDED' }), a).action, 'off')
})

test('план: соседи удачного первыми, мёртвый — новой кампанией до maxGen', () => {
  const plan = planRotation([
    item('Зонд А икс поиск', { conv: { peek: 1, lead: 1 } }),
    item('Зонд А игрек сети #3', { verdict: 'мёртвый' }),
  ], 'c', { matrix: M, maxGen: 3 })
  assert.deepEqual(plan.create.map(q => q.name), ['Зонд А икс сети', 'Зонд А игрек поиск'])
  assert.match(plan.create[0].why, /сосед/)
  const again = planRotation([item('Зонд А игрек сети', { verdict: 'мёртвый' })], 'c', { matrix: M, maxNew: 10 })
  assert.equal(again.create.at(-1).name, 'Зонд А игрек сети #2')
  assert.equal(planRotation([item('Зонд А икс поиск', { conv: { peek: 1, lead: 1 } })], 'c', { matrix: M, maxNew: 1 }).waiting.length, 2)
})

test('находки: запросы с действиями, без известных фраз, в свой набор посадки', () => {
  assert.equal(toPhrase('Табель «учёта» скачать!'), 'табель учёта скачать')
  assert.equal(toPhrase('а б в г д е ж з'), '')
  const tsv = ['CampaignName\tQuery\tClicks\tConversions_1_AUTO\tConversions_2_AUTO',
    'Зонд А икс поиск\tскачать табель\t3\t2\t--',
    'Зонд А икс поиск\tраз\t5\t4\t0',
    'Зонд А икс поиск\tпусто\t9\t0\t0',
    'чужая\tскачать табель\t1\t1\t0'].join('\n')
  const cells = cellsOf('c', M)
  const finds = harvest(tsv, goals, new Map([['Зонд А икс поиск', cellOf('Зонд А икс поиск', cells)]]), new Set(['раз']))
  assert.deepEqual(finds, [{ landing: 'a', phrase: 'скачать табель', clicks: 3, actions: 2 }])
  const m = structuredClone(M)
  assert.deepEqual(addFinds(m, finds, new Date('2026-12-11T10:00:00Z')), ['finds-a-20261211'])
  assert.deepEqual(m.kits['finds-a-20261211'].landings, ['a'])
  assert.equal(m.kits['finds-a-20261211'].title, 'находки 11.12')
  assert.equal(cellsOf('c', m).length, 6)
  assert.equal(cellsOf('other', m).length, 4)
  const plan = planRotation([], 'c', { matrix: m, maxNew: 1 })
  assert.equal(plan.create[0].cell.kit, 'finds-a-20261211')
  assert.match(render({ cabinet: 'c', days: 7, plan, finds }), /скачать табель \(2\/3\)/)
})
