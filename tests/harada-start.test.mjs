import test from 'node:test'
import assert from 'node:assert/strict'
import {newDraft, selectGoal, example} from '../public/harada/wizard.mjs'
import {catalog} from '../public/harada/catalog.mjs'

test('CRM #6670 — просмотр примера не заполняет личную карту', () => {
  const draft = newDraft()
  const demo = newDraft()
  example(demo)
  assert.equal(demo.dirs.length, 8)
  assert.equal(draft.step, 1)
  assert.deepEqual(draft.goal, {title:'', metric:'', unit:'', start:'', target:'', date:''})
  assert.deepEqual(draft.dirs, [])
  assert.equal(draft.topic, '')
})

test('CRM #6670 — смена шаблона и возврат к своей цели сохраняют оформление', () => {
  for (const entry of catalog.goals) {
    const draft = newDraft()
    example(draft)
    draft.palette = 5
    draft.view = 'flower'
    selectGoal(draft, entry)
    assert.equal(draft.goal.title, entry.title)
    assert.equal(draft.topic, catalog.spheres.find(s => s.code === entry.sphere).name)
    assert.equal(draft.goal.unit, entry.unit)
    assert.deepEqual(draft.dirs, [])
    assert.deepEqual(draft.confirmed, [])
    selectGoal(draft, null, 'Моя тема')
    assert.equal(draft.topic, 'Моя тема')
    assert.equal(draft.template, '')
    assert.deepEqual(draft.goal, newDraft().goal)
    assert.equal(draft.palette, 5)
    assert.equal(draft.view, 'flower')
  }
})
