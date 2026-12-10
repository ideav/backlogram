// issue #1149 — отдельная страница «Как развернуть решение в базе клиента»:
// три способа (шаблон в ЛК, свой шаблон, пакет миграции с режимом обновления)
// и ссылка на неё со страницы «Партнёрам».

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PARTNER_DOCS } from '../src/data/partner-docs.mjs'
import * as pt from '../src/data/partners.mjs'
import { staticNavLinks } from '../src/data/nav.mjs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const doc = PARTNER_DOCS['partner-deploy']

test('документ: путь, meta в лимитах, три способа', () => {
  assert.equal(doc.meta.path, '/partner-deploy.html')
  assert.ok(doc.meta.title.length <= 60)
  assert.ok(doc.meta.description.length <= 158)
  const text = JSON.stringify(doc.sections)
  for (const s of ['Создать БД', 'Зафиксировать версию', 'Сформировать JSON', 'Развернуть на этой БД', 'обновление этой базы', 'Откат последнего импорта']) {
    assert.ok(text.includes(s), s)
  }
  assert.match(text, /пароли не переносятся/i)
  assert.doesNotMatch(text, /30%/)
})

test('разводка: роутер, sitemap, llms.txt, статическая навигация', () => {
  assert.match(read('src/router.tsx'), /path: 'partner-deploy\.html', element: <PartnerDoc doc="partner-deploy" \/>/)
  assert.match(read('public/sitemap.xml'), /<loc>https:\/\/ideav\.ru\/partner-deploy\.html<\/loc>/)
  assert.match(read('public/llms.txt'), /\(https:\/\/ideav\.ru\/partner-deploy\.html\)/)
  assert.ok(staticNavLinks().some((l) => l.href === '/partner-deploy.html'))
})

test('ссылка со страницы «Партнёрам»: SPA и пререндер', () => {
  assert.equal(pt.STEPS.link.href, '/partner-deploy.html')
  assert.match(read('src/pages/Partners.tsx'), /STEPS\.link\.href/)
  assert.match(read('scripts/prerender-partners.mjs'), /STEPS\.link\.href/)
})
