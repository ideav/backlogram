import { readFileSync, writeFileSync } from 'node:fs'
import { SITE_SEARCH_QUERIES } from '../tests/fixtures/site-search-queries.mjs'
import { SITE_SEARCH_MODEL, SITE_SEARCH_DIMS, prepareSiteSearch, searchSite } from '../src/lib/siteSearch.mjs'
import { packVector } from '../src/lib/helpVectors.mjs'

const fixture = new URL('../tests/fixtures/site-search-query-vectors.json', import.meta.url)
const shimAt = process.argv.indexOf('--shim')
if (shimAt >= 0) {
  const queries = {}
  for (const { q } of SITE_SEARCH_QUERIES) {
    const response = await fetch(process.argv[shimAt + 1].replace(/\/$/, '') + '/embeddings', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: SITE_SEARCH_MODEL, input: [q] }), signal: AbortSignal.timeout(30000),
    })
    if (!response.ok) throw new Error(`Вектор вопроса: HTTP ${response.status}`)
    const result = await response.json()
    const vector = result.data?.[0]?.embedding
    if (result.model !== SITE_SEARCH_MODEL || !Array.isArray(vector) || vector.length !== SITE_SEARCH_DIMS || !vector.every(Number.isFinite)) throw new Error('Несовместимый вектор вопроса')
    queries[q] = packVector(vector)
  }
  writeFileSync(fixture, JSON.stringify({ model: SITE_SEARCH_MODEL, dims: SITE_SEARCH_DIMS, queries }, null, 2) + '\n')
}
const vectors = JSON.parse(readFileSync(fixture, 'utf8'))
if (vectors.model !== SITE_SEARCH_MODEL || vectors.dims !== SITE_SEARCH_DIMS) throw new Error('Пересчитайте вопросы тем же MiniLM')
const json = JSON.parse(readFileSync(new URL('../dist/site-search.json', import.meta.url), 'utf8'))
const data = prepareSiteSearch(json)
if (data.vectors.size !== json.documents.length) throw new Error('Сначала пересчитайте все векторы сайта')
const rows = SITE_SEARCH_QUERIES.map(({ q, urls, exact }) => {
  const vec = Array.from(new Int8Array(Buffer.from(vectors.queries[q], 'base64')))
  if (vec.length !== SITE_SEARCH_DIMS) throw new Error(`Нет вектора: ${q}`)
  const lexical = searchSite(data, q, null, 20)
  const semantic = searchSite(data, q, { model: vectors.model, vec }, 20)
  const rank = (hits) => { const at = hits.findIndex((h) => urls.includes(h.article.url)); return at < 0 ? null : at + 1 }
  return { q, exact: !!exact, lexical: rank(lexical), hybrid: rank(semantic), first: semantic[0]?.article.url }
})
const score = (key, k) => rows.filter((r) => r[key] !== null && r[key] <= k).length
const report = { model: vectors.model, documents: json.documents.length, questions: rows.length, lexicalTop3: score('lexical', 3), hybridTop3: score('hybrid', 3), hybridTop5: score('hybrid', 5), rows }
console.log(JSON.stringify(report, null, 2))
if (rows.some((r) => r.exact && r.hybrid !== 1) || report.hybridTop3 < report.lexicalTop3 || report.hybridTop5 < Math.ceil(rows.length * 0.8)) process.exitCode = 1
