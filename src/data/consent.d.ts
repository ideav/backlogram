// Типы для src/data/consent.mjs (issue #1173). Разделы — тот же формат, что у политики.
import type { PrivacyMeta, PrivacySection } from './privacy'

export interface ConsentMeta extends PrivacyMeta {
  /** Заголовок страницы (H1). */
  h1: string
}

export const CONSENT_META: ConsentMeta
export const CONSENT_INTRO: string
export const CONSENT_SECTIONS: PrivacySection[]
