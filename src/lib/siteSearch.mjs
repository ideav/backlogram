import { buildIndex, normalize } from './helpSearch.mjs'
import { hybridSearch, loadVectors, embedText, textHash, fetchQueryVector } from './helpVectors.mjs'

export const SITE_SEARCH_URL = '/site-search.json'
export const SITE_SEARCH_MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2'
export const SITE_SEARCH_DIMS = 384
export const SITE_EMBED_ENDPOINT = 'https://ai2o.ru/site-search/embed'
export function siteVectorHash(a) { return textHash('site-minilm-compact-v2\n' + JSON.stringify([embedText(a), siteVectorText(a)])) }
export function siteVectorText(a) {
  if (a.ask?.length) return [a.title, ...a.ask.slice(0, 2), a.summary].join('. ').slice(0, 300)
  const s = a.summary ?? ''
  // Представление всего фрагмента: начало, середина и конец, а не только лид.
  return [a.title.slice(0, 90), s.slice(0, 70), s.slice(Math.max(0, Math.floor(s.length / 2) - 30), Math.floor(s.length / 2) + 30), s.slice(-70)].join('. ').slice(0, 300)
}
export function validSiteVector(json, a) {
  const item = json.items?.[a.id]
  if (json.model !== SITE_SEARCH_MODEL || json.dims !== SITE_SEARCH_DIMS) return false
  if (!item || item[0] !== siteVectorHash(a)) return false
  if (typeof item[1] !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(item[1])) return false
  if (/^A+={0,2}$/.test(item[1])) return false
  const bytes = item[1].length * 3 / 4 - (item[1].endsWith('==') ? 2 : item[1].endsWith('=') ? 1 : 0)
  return bytes === json.dims
}
export function mergeVectorCaches(documents, caches) {
  const json = { model: SITE_SEARCH_MODEL, dims: SITE_SEARCH_DIMS, documents, items: {} }
  for (const cache of caches) {
    if (cache.model !== json.model || cache.dims !== json.dims) continue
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
export function resourceType(url) {
  const section = url.split(/[/?#]/, 2)[1]?.replace(/\.html$/, '')
  switch (section) {
    case 'blog':
    case 'knowledge-base':
    case 'help':
    case 'solutions':
    case 'kurs':
    case 'slovar-terminov':
      return section
    default:
      return 'page'
  }
}

// Типы и фильтры учитывают все совпадения до ограничения размера выдачи.
export function siteResults(hits, selected, pages = 1) {
  const counts = new Map()
  const filtered = hits.filter(({ article }) => {
    const type = resourceType(article.url)
    counts.set(type, (counts.get(type) ?? 0) + 1)
    return !selected.length || selected.includes(type)
  })
  return { counts, visible: filtered.slice(0, 20 * pages), total: filtered.length }
}

export function searchSite(data, query, vector = null, limit = 20) {
  if (!query.trim()) return []
  const valid = vector && vector.model === data.model && Array.isArray(vector.vec) && vector.vec.length === data.dims && vector.vec.every(Number.isFinite) && vector.vec.some((x) => x !== 0)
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
export async function fetchSiteQueryVector(query, options = {}) {
  if (!query.trim() || query.length > 300) return null
  const result = await fetchQueryVector(query, { endpoint: SITE_EMBED_ENDPOINT, timeoutMs: 5000, ...options })
  return result?.model === SITE_SEARCH_MODEL && result.vec.length === SITE_SEARCH_DIMS && result.vec.every(Number.isFinite) && result.vec.some((x) => x !== 0) ? result : null
}
