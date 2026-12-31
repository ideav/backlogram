import test from 'node:test'
import assert from 'node:assert/strict'
import { due, monday, percent, planned, shift, streak, tally } from '../public/harada/stats.mjs'

const state = {
  created: '2026-03-02',
  marks: {
    'a:2026-03-02': { done: true },
    'a:2026-03-04': { done: false, comment: 'Дождь' },
    'b:2026-03-08': { done: true },
    'b:2026-03-09': { done: true },
    'c:2026-03-02': { done: true },
  },
}
const a = { id: 'a', days: [1, 3, 5], focus: true }
const b = { id: 'b', days: [7], focus: true }
const c = { id: 'c', days: [1], focus: false }
const dir = { actions: [a, b, c] }

test('#1316 считаются запланированные повторы в фокусе, включая пропуски и отказы', () => {
  assert.deepEqual(tally(state, dir.actions, 7, '2026-03-08'), { done: 2, total: 4, percent: 50 })
  assert.equal(percent(state, dir, '2026-03-08'), 50)
  assert.equal(percent(state, dir, '2026-03-09'), 25)
  assert.equal(percent(state, { actions: [a] }, '2026-03-08'), 33)
  assert.equal(percent(state, { actions: [c] }, '2026-03-08'), 0)
  assert.deepEqual(tally(state, [a], 1, '2026-03-04'), tally(state, [a], 1, '2026-03-06'))
  assert.equal(state.marks['a:2026-03-04'].done, false)
  assert.equal(state.marks['a:2026-03-06'], undefined)
})

test('#1316 создание, смена расписания и архивация не меняют прошедшие дни', () => {
  const changed = { ...a, focus: false, history: [
    { ...a, from: '2026-03-03' },
    { days: [4], focus: true, from: '2026-03-05' },
    { days: [4], focus: false, from: '2026-03-06' },
  ] }
  assert.equal(due(state, a, '2026-02-27'), false)
  assert.equal(due(state, changed, '2026-03-02'), false)
  assert.equal(due(state, changed, '2026-03-04'), true)
  assert.equal(due(state, changed, '2026-03-05'), true)
  assert.equal(due(state, changed, '2026-03-12'), false)
  const archived = { ...dir, until: '2026-03-06' }
  assert.deepEqual(planned(state, archived, '2026-03-04'), [a])
  assert.deepEqual(planned(state, archived, '2026-03-06'), [])
  assert.equal(percent(state, archived, '2026-03-08'), 50)
})

test('#1316 серии учитывают выходные по расписанию, текущий день и явные отказы', () => {
  assert.equal(streak(state, a, '2026-03-04', '2026-03-04'), 0)
  const next = { ...state, marks: { 'a:2026-03-02': { done: true }, 'a:2026-03-04': { done: true } } }
  assert.equal(streak(next, a, '2026-03-06', '2026-03-06'), 2)
  assert.equal(streak(next, a, '2026-03-06', '2026-03-07'), 0)
})

test('#1316 разовые и ежемесячные действия в коротких месяцах', () => {
  const action = { ...a, period: 'monthly', date: '2027-01-31' }
  assert.equal(due(state, action, '2026-12-31'), false)
  assert.equal(due(state, action, '2027-02-28'), true)
  assert.equal(due(state, action, '2028-02-28'), false)
  assert.equal(due(state, action, '2028-02-29'), true)
  assert.equal(due(state, action, '2028-03-31'), true)
  assert.equal(due(state, { ...action, period: 'once' }, action.date), true)
  assert.equal(due(state, { ...action, period: 'once' }, '2027-02-28'), false)
  assert.equal(monday('2027-01-03'), '2026-12-28')
  assert.equal(shift('2026-03-08', 1), '2026-03-09')
})
