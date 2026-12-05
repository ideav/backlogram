// Типы для src/data/services.mjs (plain-ESM данные, общие для React и пререндера).

export interface ServicesMeta {
  /** Канонический путь страницы на ideav.ru. */
  path: string
  title: string
  description: string
  h1: string
  lead: string
}

export interface ServiceItem {
  id: string
  name: string
  description: string
  /** Цена в рублях — число для JSON-LD Offer.price. */
  price: number
  /** Цена «от» (минимальная в линейке). */
  priceFrom: boolean
  /** Единица рядом с ценой: «₽», «₽/час», «₽/мес», «₽/год». */
  unit: string
  /** Срок оказания, если фиксирован. */
  term: string | null
  /** Куда ведёт кнопка заказа. */
  url: string
  cta: string
  features: string[]
}

export interface OrderStep {
  h: string
  p: string
}

export const SERVICES_META: ServicesMeta
export const SERVICES: ServiceItem[]
export const ORDER_STEPS: OrderStep[]
/** Дата в формате YYYY-MM-DD для JSON-LD Offer.priceValidUntil. */
export const PRICES_VALID_UNTIL: string

export interface LicenseScope {
  serviceId: string
  phrase: string
  title: string
  lead: string
  /** Серверы сред сверх прода (dev, uat, ci…), ideav/backlogram#1073. */
  environments: { max: number; names: string[]; text: string }
  variants: { name: string; points: string[]; fit: string }[]
  faq: { q: string; a: string }[]
}
export const LICENSE_SCOPE: LicenseScope
/** Путь для Offer.url: `/#…` → якорь услуги на /uslugi.html. */
export function offerPath(service: ServiceItem): string
export function formatPrice(price: number): string

export interface CorporateOffer {
  id: string
  source: string
  title: string
  lead: string
  features: string[]
  cta: string
  formTitle: string
  taskPlaceholder: string
  submit: string
  success: string
}
export const CORPORATE_OFFER: CorporateOffer
