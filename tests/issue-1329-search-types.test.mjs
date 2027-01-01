import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { prepareSiteSearch, searchSite, resourceType, siteResults } from '../src/lib/siteSearch.mjs'
import { collectDocuments, solutionDocuments } from '../scripts/lib/site-search-index.mjs'

test('#1329: раздел определяется по адресу, включая оглавления и якоря', () => {
  for (const [url, expected] of Object.entries({
    '/blog/posts/example/': 'blog', '/help.html': 'help', '/help/data.html#load': 'help',
    '/knowledge-base.html': 'knowledge-base', '/knowledge-base/excel.html': 'knowledge-base',
    '/solutions/wfm': 'solutions', '/kurs/': 'kurs', '/slovar-terminov.html#id': 'slovar-terminov',
    '/catalog-matching.html': 'page', '/help-other.html': 'page', '/': 'page',
  })) assert.equal(resourceType(url), expected)
})

test('#1329: фильтр объединяет типы до отсечения первых 20 и сохраняет порядок', () => {
  const hit = (url) => ({ article: { url } })
  const first = Array.from({ length: 20 }, (_, i) => hit('/blog/posts/' + i))
  const rest = [hit('/help/a.html#x'), hit('/solutions/wfm'), hit('/help/a.html#y')]
  const hits = [...first, ...rest]
  const counts = new Map([['blog', 20], ['help', 2], ['solutions', 1]])
  assert.deepEqual(siteResults(hits, []), { counts, visible: first, total: 23 })
  assert.deepEqual(siteResults(hits, ['solutions', 'help']), { counts, visible: rest, total: 3 })
  assert.deepEqual(siteResults(hits, ['solutions']).visible, [rest[1]])
  assert.deepEqual(siteResults(first, []).counts, new Map([['blog', 20]]))
  assert.deepEqual(siteResults([], []), { counts: new Map(), visible: [], total: 0 })
})

test('#1329: из каталога берём только публичные поля опубликованных карточек', () => {
  const row = { id: '42', Решение: 'Графики смен', Адрес: 'wfm', Кратко: 'Табель', Опубликовано: '1', Схема: 'file' }
  assert.deepEqual(solutionDocuments([row, { ...row, Опубликовано: '0' }]), [
    { url: '/solutions/wfm', title: 'Графики смен', body: 'Табель' },
  ])
  assert.equal(solutionDocuments([{ ...row, Адрес: '../' }])[0].url, '/solutions/catalog#/s/42')
})

test('#1329: находятся каталог и решения по подробному описанию со скриншота', () => {
  const documents = collectDocuments(process.cwd(), 'tests/fixtures', { posts: [], help: [] })
    .filter((doc) => resourceType(doc.url) === 'solutions')
  const index = prepareSiteSearch({ documents, items: {} })
  assert.equal(searchSite(index, 'каталог решений')[0].article.url, '/solutions/catalog')
  const found = searchSite(index, 'сопоставление').map(({ article }) => article.url)
  for (const slug of ['mdm', 'data-prep', 'sverka']) assert.ok(found.includes('/solutions/' + slug))
})

test('#1329: короткие подписи только в горизонтальном ряду фильтров', () => {
  const ui = readFileSync(new URL('../src/components/SiteSearch.tsx', import.meta.url), 'utf8')
  assert.match(ui, /page: 'Сайт'/)
  assert.match(ui, /solutions: 'Решения'/)
  const group = ui.match(/<div role="group"[^>]*>([\s\S]*?)<\/div>/)?.[0] ?? ''
  assert.ok(group.includes('[[null, hits.length], ...counts]'))
  assert.ok(group.includes('({count})'))
  assert.match(group, /overflow-x-auto/)
  assert.doesNotMatch(group, /flex-wrap/)
  assert.match(group, /<ResourceLabel type=\{type\} compact/)
  assert.match(ui, /<ResourceLabel type=\{resourceType\(article.url\)\} \/>/)
})
