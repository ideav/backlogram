import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PRICE_GUARANTEE } from '../src/data/priceGuarantee.mjs'

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)))
const read = (p) => readFileSync(resolve(repo, p), 'utf8')

test('гарантия обещает «дешевле», без суммы в рублях (#1159)', () => {
  const all = [PRICE_GUARANTEE.title, PRICE_GUARANTEE.motto, PRICE_GUARANTEE.lead, ...PRICE_GUARANTEE.terms].join(' ')
  assert.match(PRICE_GUARANTEE.motto, /Найдёте дешевле — сделаем дешевле/)
  assert.doesNotMatch(all, /1\s*₽|рубл/)
  assert.match(all, /индивидуально/)
  assert.match(all, /ИИ-токены/)
  assert.match(all, /Временные акции/)
})

test('гарантия живёт на /tokens.html (SPA и пререндер), а не в блоках тарифов', () => {
  assert.match(read('src/pages/Tokens.tsx'), /PRICE_GUARANTEE/)
  assert.match(read('scripts/prerender-tokens.mjs'), /PRICE_GUARANTEE/)
  for (const p of ['src/data/siteSections.mjs', 'src/pages/SiteSection.tsx', 'integram.io/index.html']) {
    assert.doesNotMatch(read(p), /Гарантия низкой цены|priceGuarantee/, p)
  }
})
