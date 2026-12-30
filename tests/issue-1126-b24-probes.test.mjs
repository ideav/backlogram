import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { B24_PREFIX } from '../scripts/direct-probes.mjs'
import { isProbe } from '../scripts/direct-probes-launch.mjs'

const MATRIX = JSON.parse(readFileSync(new URL('../docs/marketing/direct-probes-b24.json', import.meta.url), 'utf8'))
const adTexts = Object.values(MATRIX.kits).flatMap(k => Object.values(k.ads ?? {}).flat()).map(a => `${a.Title} ${a.Title2} ${a.Text}`)

test('зонды Б24: у каждого набора тексты для обеих посадок и ключи', () => {
  for (const [name, kit] of Object.entries(MATRIX.kits)) {
    if (kit.landings) continue // наборы-находки (ротация #1153) — фразы даёт harvest, тексты берутся у своей посадки
    assert.ok(kit.keywords.length >= 8, name)
    for (const l of Object.keys(MATRIX.landings)) assert.ok(kit.ads[l]?.length >= 2, `${name}/${l}`)
  }
})

test('зонды Б24: цели посадок — частая 1 ₽ и заявка 150 ₽, id заведены', () => {
  for (const l of Object.values(MATRIX.landings)) {
    assert.deepEqual(l.goals.map(g => g.rub), [1, 150])
    assert.ok(l.goals.every(g => g.id > 0))
  }
})

test('зонды Б24: только утверждённые формулировки (никаких процентов, скидок, повелительного «Увидьте»)', () => {
  for (const t of adTexts) {
    assert.doesNotMatch(t, /%|скидк|акци|Увидьте/i, t)
  }
  assert.ok(adTexts.some(t => /в 2–3 раза/i.test(t)))
})

test('зонды Б24: минус-слова — вакансии, бесплатно скачать, вход, обучение', () => {
  for (const w of ['вакансия', 'работа', 'скачать бесплатно', 'вход', 'войти', 'личный кабинет', 'обучение', 'курсы']) assert.ok(MATRIX.negatives.includes(w), w)
})

test('запуск: без --prefix зонды Б24 не запускаются, с ним — только они', () => {
  assert.equal(isProbe('Зонд лендинг хвосты', ''), true)
  assert.equal(isProbe(`${B24_PREFIX} лендинг цена`, ''), false)
  assert.equal(isProbe(`${B24_PREFIX} лендинг цена`, B24_PREFIX), true)
  assert.equal(isProbe('Зонд табель авто', B24_PREFIX), false)
})
