// #1308: публичные страницы ideav.ru из других репозиториев, например /kurs/.
// Обновление снимка — отдельный явный шаг, обычная сборка не требует сети.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { collectDocuments, htmlDocument, solutionDocuments } from './lib/site-search-index.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const known = new Set(collectDocuments(root).map((d) => d.url.split('#')[0]))
const sitemap = readFileSync(join(root, 'public/sitemap.xml'), 'utf8')
const paths = [...sitemap.matchAll(/<loc>https:\/\/ideav\.ru([^<]*)<\/loc>/g)].map((m) => m[1] || '/')
// Снимок обновляется и для уже известных внешних страниц.
const extraFile = join(root, 'src/data/siteSearchExtra.json')
const { existsSync } = await import('node:fs')
const previous = existsSync(extraFile) ? JSON.parse(readFileSync(extraFile, 'utf8')) : []
const extraPaths = new Set(previous.map((d) => d.url))
const catalog = await fetch('https://ideav.ru/solutions/object/Решение/?JSON_OBJ&NAMED&LIMIT=0,500', {
  headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000),
})
if (!catalog.ok) throw new Error('Каталог решений: HTTP ' + catalog.status)
const out = solutionDocuments(await catalog.json())
if (!out.length) throw new Error('В каталоге нет опубликованных решений')
for (const path of paths.filter((p) => !known.has(p) || extraPaths.has(p))) {
  if (path.startsWith('/solutions/')) continue
  const response = await fetch('https://ideav.ru' + path, { signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
  if (new URL(response.url).origin !== 'https://ideav.ru') continue
  const doc = htmlDocument(await response.text(), path)
  if (!doc) { console.log(`Пропущена: ${path} (нет индексируемого текста)`); continue }
  if (!known.has(doc.url) || extraPaths.has(doc.url)) out.push(doc)
}
writeFileSync(extraFile, JSON.stringify(out.sort((a, b) => a.url.localeCompare(b.url)), null, 2) + '\n')
console.log(`Публичные страницы других сборок: ${out.length}`)
