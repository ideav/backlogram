export type AdBlock = 'directions' | 'approach' | 'tasks' | 'results' | 'qdm' | 'faq'

export const AD_SITE: string
export const AD_DEMO_URL: string
export const AD_CASES_URL: string
export const AD_GOAL: string
export const AD_PEEK_GOAL: string
export const AD_BLOCKS: AdBlock[]

export interface AdIconText { icon: string; text: string }
/** `nowrap` — хвост бейджа, который не переносится по строкам. */
export const AD_BADGES: (AdIconText & { nowrap?: string })[]
export const AD_DIRECTIONS: { id: string; icon: string; title: string; text: string }[]

export const AD_APPROACH: {
  title: [string, string]
  text: string
  cta: string
  traditional: { title: string; sub: string; steps: string[]; result: { title: string; text: string } }
  integram: { title: string; sub: string; first: string; demo: { value: string; text: string }; steps: string[] }
}

export const AD_TASKS: { title: string; text: string; items: { icon: string; title: string; text: string }[] }

export interface AdCase {
  tag: string
  title: string
  image: string
  width: number
  height: number
  /** Картинка демонстрационная, а не экран клиента. */
  illustrative: boolean
  facts: { icon: string; value: string; text: string }[]
}
export const AD_RESULTS: { title: string; text: string; cta: string; cases: AdCase[] }

export const AD_QDM: { title: [string, string]; items: AdIconText[] }
export const AD_FAQ: { title: string; text: string; items: { q: string; a: string }[] }

export interface AdLanding {
  id: string
  slug: string
  seoTitle: string
  metaDescription: string
  kicker: string
  h1: [string, string]
  lead: string
  /** Короткие «крючки» под лидом (триггерные фразы, python2node#1547). */
  hooks?: string[]
  shot: { image: string; width: number; height: number; title: string }
  blocks: AdBlock[]
}
export const AD_LANDINGS: AdLanding[]
export function adLandingBySlug(slug: string): AdLanding | undefined
export function adLandingById(id: string): AdLanding | undefined
