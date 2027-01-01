import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { htmlDocument, chunks, collectDocuments } from '../scripts/lib/site-search-index.mjs'
import { prepareSiteSearch, searchSite, missingVectors, siteVectorHash, siteVectorText, mergeVectorCaches, SITE_SEARCH_MODEL, SITE_SEARCH_DIMS, SITE_EMBED_ENDPOINT, fetchSiteQueryVector } from '../src/lib/siteSearch.mjs'
import { packVector, embedText, textHash } from '../src/lib/helpVectors.mjs'
import { headerMoreLinks, headerNavLinks } from '../src/data/nav.mjs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
test('индекс берёт основной текст, канонический адрес и видимый заголовок без меню и скриптов', () => {
  const html = '<link rel="canonical" href="https://ideav.ru/topic.html"><title>SEO</title><nav>Меню</nav><main><h1>Тема &amp; ответ</h1><p>Полезный текст</p><script>секрет</script><footer>Подвал</footer><span hidden>скрыто</span></main>'
  const doc = htmlDocument(html, '/alias/index.html')
  assert.equal(doc.url, '/topic.html')
  assert.equal(doc.title, 'Тема & ответ')
  assert.equal(doc.body, 'Тема & ответ Полезный текст')
  assert.equal(htmlDocument('<meta name="robots" content="noindex,follow">' + html, '/'), null)
  assert.equal(htmlDocument(html.replace('https://ideav.ru/', 'https://example.org/'), '/'), null)
})
test('разбиение длинного текста сохраняет конец, ограничивает размер и перекрывает границы', () => {
  const input = Array.from({ length: 1000 }, (_, i) => `слово${i}`).join(' ')
  const parts = chunks(input)
  assert.ok(parts.length > 1)
  assert.ok(parts.every((p) => p.length <= 1800))
  assert.ok(parts.at(-1).endsWith('слово999'))
  for (const word of input.split(' ')) assert.ok(parts.some((p) => p.split(' ').includes(word)), word)
})
const docs = [
  { id: 'a0', url: '/a.html', title: 'Импорт Excel', summary: 'Загрузка таблицы' },
  { id: 'a1', url: '/a.html', title: 'Импорт Excel', summary: 'Перенос строк' },
  { id: 'b0', url: '/b.html', title: 'Доступ', summary: 'Права сотрудников' },
  ...Array.from({ length: 12 }, (_, i) => ({ id: `noise${i}`, url: `/noise${i}.html`, title: 'Производство', summary: 'План станков' })),
]
const vec = (x, y) => [x, y, ...Array(382).fill(0)]
function fixture() {
  const items = Object.fromEntries(docs.map((a) => [a.id, [siteVectorHash(a), packVector(a.id.startsWith('a') ? vec(1, 0) : vec(0, 1))]]))
  return { model: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', dims: 384, documents: docs, items }
}
test('лексический резерв, пустой запрос и один результат на адрес', () => {
  const index = prepareSiteSearch(fixture())
  assert.deepEqual(searchSite(index, '   '), [])
  assert.equal(searchSite(index, 'Excel')[0].article.url, '/a.html')
  const hits = searchSite(index, 'Excel')
  assert.equal(hits.filter((h) => h.article.url === '/a.html').length, 1)
  for (const queryVector of [{ model: 'other', vec: vec(1, 0) }, { model: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', vec: [1] }, { model: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', vec: [NaN, 0] }]) assert.deepEqual(searchSite(index, 'Excel', queryVector), hits)
})
test('совместимый вектор находит перефразировку без общих слов; устаревший вектор исключается', () => {
  const json = fixture()
  const index = prepareSiteSearch(json)
  assert.deepEqual(searchSite(index, 'абракадабра'), [])
  assert.equal(searchSite(index, 'абракадабра', { model: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', vec: vec(1, 0) })[0].article.url, '/a.html')
  json.documents = json.documents.map((a) => a.id === 'a0' ? { ...a, summary: 'Обновлено' } : a)
  assert.equal(prepareSiteSearch(json).vectors.has('a0'), false)
  assert.deepEqual(missingVectors(json).map((a) => a.id), ['a0'])
  json.items.a1[1] = packVector([1, 0, 0])
  assert.equal(prepareSiteSearch(json).vectors.has('a1'), false)
  assert.deepEqual(missingVectors(json).map((a) => a.id), ['a0', 'a1'])
  json.model = 'other'
  assert.equal(missingVectors(json).length, docs.length)
})
test('поиск после «Ещё», в шапке нет «Больше CRM» (#1325) и «Базы знаний»', () => {
  const links = [...headerNavLinks, ...headerMoreLinks]
  assert.ok(!links.some((a) => a.name === 'Больше CRM' || a.href === '/sravnenie-s-bitrix-amocrm.html'))
  assert.ok(!headerNavLinks.some((a) => a.href === '/knowledge-base.html'))
  const header = readFileSync(new URL('../src/components/Header.tsx', import.meta.url), 'utf8')
  assert.ok(header.indexOf('aria-label="Поиск по сайту"') > header.indexOf('Ещё\n'))
})
test('поставляемый индекс покрывает страницы, блог и справку с якорями; все ID уникальны', () => {
  const dir = mkdtempSync(join(root, '.tmp-site-search-'))
  let documents
  try {
    writeFileSync(join(dir, 'topic.html'), '<link rel="canonical" href="https://ideav.ru/topic.html"><main><h1>Тема</h1>Текст</main>')
    writeFileSync(join(dir, 'copy.html'), '<link rel="canonical" href="https://ideav.ru/topic.html"><main><h1>Тема</h1>Текст</main>')
    documents = collectDocuments(root, dir)
  } finally { rmSync(dir, { recursive: true, force: true }) }
  assert.equal(new Set(documents.map((d) => d.id)).size, documents.length)
  for (const prefix of ['/topic.html', '/blog/posts/', '/help/']) assert.ok(documents.some((d) => d.url.startsWith(prefix)), prefix)
  assert.equal(documents.filter((d) => d.url === '/topic.html').length, 1)
  assert.ok(documents.filter((d) => d.url.startsWith('/help/')).every((d) => d.url.includes('#' + d.id)))
  assert.ok(documents.every((d) => d.url.startsWith('/') && !d.url.startsWith('//')))
})
test('сжатый вход модели включает начало, середину и конец; формат входит в метку', () => {
  const article = { id: 'compact', title: 'Раздел', summary: 'Начало ' + 'а'.repeat(300) + ' Середина ' + 'б'.repeat(300) + ' Конец' }
  const input = siteVectorText(article)
  assert.ok(input.length <= 300)
  for (const word of ['Начало', 'Середина', 'Конец']) assert.ok(input.includes(word), word)
  assert.notEqual(siteVectorHash(article), textHash(embedText(article)))
})
test('точное название раздела обгоняет длинные документы со случайными совпадениями', () => {
  const json = fixture()
  json.documents.push({ id: 'kb', title: 'Интеграм в сравнении с другими инструментами учёта', tags: ['База знаний'], summary: 'каталог', url: '/knowledge-base.html' })
  assert.equal(searchSite(prepareSiteSearch(json), 'База знаний')[0].article.url, '/knowledge-base.html')
})
test('устаревшая справка не перекрывает её пересчитанный вектор в кэше', () => {
  const article = { id: 'help', url: '/help/topic.html#help', title: 'Новая редакция', summary: 'Новый текст' }
  const fresh = { model: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', dims: 384, items: { help: [siteVectorHash(article), packVector(vec(1, 0))] } }
  const stale = { ...fresh, items: { help: [textHash('Старая редакция'), packVector(vec(0, 1))] } }
  const json = mergeVectorCaches([article], [fresh, stale])
  assert.deepEqual(missingVectors(json), [])
  assert.deepEqual(json.items.help, fresh.items.help)
})
test('переход на MiniLM исключает весь кэш bge-m3 и чужую размерность', () => {
  const old = fixture()
  old.model = 'Xenova/bge-m3'
  old.dims = 1024
  const json = mergeVectorCaches(docs, [old])
  assert.equal(json.model, SITE_SEARCH_MODEL)
  assert.equal(json.dims, SITE_SEARCH_DIMS)
  assert.deepEqual(json.items, {})
  assert.equal(missingVectors(json).length, docs.length)
  const corrupt = fixture()
  corrupt.dims = 1024
  assert.equal(prepareSiteSearch(corrupt).vectors.size, 0)
})
test('запрос посетителя использует endpoint MiniLM; неверный ответ даёт текстовый резерв', async () => {
  let calls = 0
  const good = { model: SITE_SEARCH_MODEL, vec: vec(1, 0) }
  const fetchImpl = async (url, options) => {
    calls++
    assert.equal(url, SITE_EMBED_ENDPOINT)
    assert.equal(options.headers['Content-Type'], 'text/plain')
    assert.deepEqual(JSON.parse(options.body), { q: 'перенос таблицы' })
    return { ok: true, json: async () => good }
  }
  assert.deepEqual(await fetchSiteQueryVector('перенос таблицы', { fetchImpl }), good)
  assert.equal(await fetchSiteQueryVector('', { fetchImpl }), null)
  assert.equal(await fetchSiteQueryVector('а'.repeat(301), { fetchImpl }), null)
  assert.equal(calls, 1)
  for (const result of [{ model: 'Xenova/bge-m3', vec: vec(1, 0) }, { ...good, vec: [1, 0] }, { ...good, vec: Array(384).fill(0) }, { ...good, vec: [...Array(383).fill(0), NaN] }]) {
    assert.equal(await fetchSiteQueryVector('вопрос', { fetchImpl: async () => ({ ok: true, json: async () => result }) }), null)
  }
})
test('метка учитывает точный вход модели при одинаковом нормализованном тексте', () => {
  const first = { title: 'test', ask: ['Подсказка 1', 'Подсказка 2', 'Подсказка 3'], summary: 'Как восстановить файл' }
  const second = { title: 'test', ask: ['Подсказка 1', 'Подсказка 2'], summary: 'Подсказка 3. Как восстановить файл' }
  assert.equal(embedText(first), embedText(second))
  assert.notEqual(siteVectorText(first), siteVectorText(second))
  assert.notEqual(siteVectorHash(first), siteVectorHash(second))
})
