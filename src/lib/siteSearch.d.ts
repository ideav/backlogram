import type { HelpFlatArticle } from '../data/helpCenter'
import type { HelpIndex } from './helpSearch'
import type { HelpVectorsJson } from './helpVectors'
export type SiteDocument = HelpFlatArticle & { url: string }
export type SiteSearchJson = HelpVectorsJson & { documents: SiteDocument[] }
export interface SiteIndex { index: HelpIndex; model: string | null; dims: number; vectors: Map<string, Float32Array> }
export const SITE_SEARCH_URL: string
export const SITE_SEARCH_MODEL: string
export const SITE_SEARCH_DIMS: number
export const SITE_EMBED_ENDPOINT: string
export function prepareSiteSearch(json: SiteSearchJson): SiteIndex
export type ResourceType = 'blog' | 'knowledge-base' | 'help' | 'solutions' | 'kurs' | 'slovar-terminov' | 'page'
export function resourceType(url: string): ResourceType
export function searchSite(data: SiteIndex, query: string, vector?: { model: string; vec: number[] } | null, limit?: number): { article: SiteDocument; score: number; z?: number }[]
export function siteResults(hits: ReturnType<typeof searchSite>, selected: ResourceType[], pages?: number): {
  counts: Map<ResourceType, number>; visible: ReturnType<typeof searchSite>; total: number
}
export function missingVectors(json: SiteSearchJson): SiteDocument[]
export function siteVectorText(article: SiteDocument): string
export function siteVectorHash(article: SiteDocument): string
export function validSiteVector(json: SiteSearchJson, article: SiteDocument): boolean
export function mergeVectorCaches(documents: SiteDocument[], caches: HelpVectorsJson[]): SiteSearchJson
export function fetchSiteQueryVector(query: string, options?: {endpoint?: string; timeoutMs?: number; fetchImpl?: typeof fetch}): Promise<{model: string; vec: number[]} | null>
