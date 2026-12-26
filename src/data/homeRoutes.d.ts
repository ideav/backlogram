// Типы для src/data/homeRoutes.mjs.
export interface HomeRoute {
  id: string
  title: string
  text: string
  image: { src: string; width: number; height: number; alt: string }
  features: { icon: 'layers' | 'gauge' | 'puzzle' | 'link' | 'wand' | 'growth'; text: string }[]
  cta: string
  href: string
  /** Имя вкладки для внешней ссылки (excel2app). */
  target?: string
}
export const HOME_ROUTES: HomeRoute[]
export const HOME_FREE: { cta: string; title: string; text: string; badge: string }
