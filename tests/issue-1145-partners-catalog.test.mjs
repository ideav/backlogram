// issue #1145 — «Партнёрам» была целиком про один шаблон «Сопоставление
// каталогов». Теперь страница про весь каталог ideav.ru/solutions/catalog:
// категории портала, решения в каждой, ссылка на каталог в шапке и разделе,
// а внедрение, уровни и граница описаны без привязки к одному шаблону.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as pt from '../src/data/partners.mjs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('каталог: ссылка на портал и восемь категорий, как на портале', () => {
  assert.equal(pt.CATALOG_URL, 'https://ideav.ru/solutions/catalog')
  assert.equal(pt.CATALOG.link.href, pt.CATALOG_URL)
  const heads = pt.CATALOG.groups.map((g) => g.h)
  for (const h of ['Продажи и клиенты', 'Люди и кадры', 'Финансы и планирование', 'Закупки и поставщики',
    'Производство и оборудование', 'Сервис и поддержка', 'Проекты и процессы', 'Данные и аналитика']) {
    assert.ok(heads.includes(h), `нет категории «${h}»`)
  }
  const total = pt.CATALOG.groups.reduce((n, g) => n + g.items.length, 0)
  assert.ok(total >= 40, `решений ${total}, а в тексте «больше 40»`)
  assert.match(pt.CATALOG.p, /больше 40/)
})

test('разделы не привязаны к шаблону сопоставления', () => {
  const generic = JSON.stringify([pt.HERO_LEAD, pt.AUDIENCE, pt.STEPS, pt.LEVELS, pt.MONEY, pt.BOUNDARY, pt.PREPARE, pt.JOIN])
  assert.doesNotMatch(generic, /сопоставл|токениз|два Excel|двух файлов|артикул/i)
  assert.doesNotMatch(pt.PARTNERS_META.keywords, /сопоставление/)
  assert.match(pt.STEPS.items[0].p, /каталог/)
})

test('условия партнёра не изменились, 30% нигде нет', () => {
  const all = JSON.stringify(pt)
  assert.doesNotMatch(all, /30%/)
  const money = pt.MONEY.cards.map((c) => `${c.big ?? ''} ${c.p}`).join(' ')
  for (const s of ['15%', '40%', '590 000 ₽', '236 000 ₽']) assert.ok(money.includes(s), s)
})

test('шапка, SPA и пререндер ведут в каталог', () => {
  const tsx = read('src/pages/Partners.tsx')
  assert.match(tsx, /id="katalog"/)
  assert.match(tsx, /CATALOG\.groups\.map/)
  assert.doesNotMatch(tsx, /FIRST_TEMPLATE|NO_PROMISES|не обещаем/)
  const pre = read('scripts/prerender-partners.mjs')
  assert.match(pre, /<section id="katalog">/)
  assert.match(pre, /CATALOG\.link\.href/)
  assert.ok(pt.DECKS.every((d) => !d.primary && /Пример решения/.test(d.label)), 'презентации — пример одного решения')
})
