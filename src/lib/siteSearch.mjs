import { buildIndex, normalize } from './helpSearch.mjs'
import { hybridSearch, loadVectors, embedText, textHash } from './helpVectors.mjs'

export const SITE_SEARCH_URL = '/site-search.json'
const isHelp = (a) => a.url?.startsWith('/help/')
export function siteVectorHash(a) { return textHash((isHelp(a) ? '' : 'site-compact-v1\n') + embedText(a)) }
export function siteVectorText(a) {
  if (isHelp(a)) return embedText(a)
  const s = a.summary ?? ''
  // Представление всего фрагмента: начало, середина и конец, а не только лид.
  return [a.title.slice(0, 90), s.slice(0, 70), s.slice(Math.max(0, Math.floor(s.length / 2) - 30), Math.floor(s.length / 2) + 30), s.slice(-70)].join('. ').slice(0, 300)
}
export function validSiteVector(json, a) {
  const item = json.items?.[a.id]
  if (json.model !== 'Xenova/bge-m3') return false
  if (!Number.isInteger(json.dims) || json.dims <= 0 || !item || item[0] !== siteVectorHash(a)) return false
  if (typeof item[1] !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(item[1])) return false
  const bytes = item[1].length * 3 / 4 - (item[1].endsWith('==') ? 2 : item[1].endsWith('=') ? 1 : 0)
  return bytes === json.dims
}
export function mergeVectorCaches(documents, caches, dims = 1024) {
  const json = { model: 'Xenova/bge-m3', dims, documents, items: {} }
  for (const cache of caches) {
    if (cache.model !== json.model || cache.dims !== dims) continue
    for (const article of documents) if (validSiteVector(cache, article)) json.items[article.id] = cache.items[article.id]
  }
  return json
}
export function prepareSiteSearch(json) {
  const articles = json.documents
  const items = Object.fromEntries(articles.filter((a) => validSiteVector(json, a)).map((a) => [a.id, [textHash(embedText(a)), json.items[a.id][1]]]))
  const vectors = loadVectors({ ...json, items }, articles)
  // Нельзя смешивать размерности и пропускать нечисловые значения в косинус.
  for (const [id, v] of vectors.vectors) if (v.length !== json.dims || !v.every(Number.isFinite)) vectors.vectors.delete(id)
  return { index: buildIndex(articles), ...vectors, dims: json.dims }
}
export function searchSite(data, query, vector = null, limit = 20) {
  if (!query.trim()) return []
  const valid = vector?.model === data.model && vector.vec.length === data.dims && vector.vec.every(Number.isFinite)
  const hits = hybridSearch(data.index, query, valid ? vector.vec : null, data.vectors, data.index.N)
  const top = hits[0]?.score ?? 0
  const phrase = normalize(query).trim()
  for (const hit of hits) if ([hit.article.title, ...(hit.article.tags ?? [])].some((s) => normalize(s).includes(phrase))) hit.score += top
  hits.sort((a, b) => b.score - a.score)
  const seen = new Set()
  return hits.filter(({ article }) => {
    if (seen.has(article.url)) return false
    seen.add(article.url)
    return true
  }).slice(0, limit)
}
export function missingVectors(json) {
  return json.documents.filter((a) => !validSiteVector(json, a))
}
