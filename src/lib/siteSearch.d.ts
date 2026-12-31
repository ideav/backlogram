import type { HelpFlatArticle } from '../data/helpCenter'
import type { HelpIndex } from './helpSearch'
import type { HelpVectorsJson } from './helpVectors'
export type SiteDocument = HelpFlatArticle & { url: string }
export type SiteSearchJson = HelpVectorsJson & { documents: SiteDocument[] }
export interface SiteIndex { index: HelpIndex; model: string | null; dims: number; vectors: Map<string, Float32Array> }
export const SITE_SEARCH_URL: string
export function prepareSiteSearch(json: SiteSearchJson): SiteIndex
export function searchSite(data: SiteIndex, query: string, vector?: { model: string; vec: number[] } | null, limit?: number): { article: SiteDocument; score: number; z?: number }[]
export function missingVectors(json: SiteSearchJson): SiteDocument[]
export function siteVectorText(article: SiteDocument): string
export function siteVectorHash(article: SiteDocument): string
export function validSiteVector(json: SiteSearchJson, article: SiteDocument): boolean
export function mergeVectorCaches(documents: SiteDocument[], caches: HelpVectorsJson[], dims?: number): SiteSearchJson
