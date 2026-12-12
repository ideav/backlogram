export interface PriceGuarantee {
  id: string
  title: string
  motto: string
  lead: string
  terms: string[]
  cta: { label: string; href: string }
}

export const PRICE_GUARANTEE: PriceGuarantee
