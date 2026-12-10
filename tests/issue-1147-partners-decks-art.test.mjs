// issue #1147 — презентации партнёрам про весь каталог решений, а не про
// шаблон «Сопоставление каталогов»; тематическая картинка в шапке /partners.html.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const text = (html) => html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ')

for (const name of ['deck-partner', 'deck-client']) {
  test(`${name}: про каталог решений, сопоставление — не тема колоды`, () => {
    const html = read(`public/partners/${name}.html`)
    const t = text(html)
    assert.match(t, /каталог[а-я]* решений/i)
    assert.ok((t.match(/сопоставл/gi) ?? []).length <= 2, 'сопоставление упоминается больше двух раз')
    assert.doesNotMatch(html, /30\s*%/)
    assert.match(html, /<svg[\s\S]*?<\/svg>/, 'на титуле нет иллюстрации')
  })
}

test('клиентская колода не раскрывает комиссии партнёра', () => {
  const t = text(read('public/partners/deck-client.html'))
  assert.doesNotMatch(t, /комисси|236 000/)
})

test('шапка /partners.html: тематическая картинка', () => {
  const tsx = read('src/pages/Partners.tsx')
  assert.match(tsx, /<PartnersHeroArt /)
  const art = read('src/components/PartnersHeroArt.tsx')
  assert.match(art, /aria-label=/)
  assert.equal((art.match(/label: '/g) ?? []).length, 8, 'плиток должно быть 8 — по категориям каталога')
})
