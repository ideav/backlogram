// Типы для src/data/nav.mjs (plain-ESM данные, общие для React и пререндера).

export interface NavLink {
  name: string
  href: string
  /** Внешний адрес: открывается в новой вкладке, в статический блок не идёт. */
  external?: boolean
  /** Имя вкладки для внешней ссылки (#1157: excel2app) вместо новой каждый раз. */
  target?: string
  /** Пометка рядом с пунктом меню («New»). */
  badge?: string
  /** Иконка у пункта подвала: 'external' — стрелка «ссылка наружу». */
  icon?: 'external'
  /** Пункт подвала свёрнут под «Ещё…» (#820). */
  more?: boolean
  /** Пункт шапки виден только с 1280 px (xl) — на 1024 px не помещается (#823). */
  wideOnly?: boolean
}

export interface NavGroup {
  title: string
  links: NavLink[]
}

export const EXCEL_APP_URL: string
export const EXCEL_APP_TARGET: string
export function externalLinkAttrs(link: NavLink): { target?: string; rel?: string }
export const headerNavLinks: NavLink[]
export const headerMoreLinks: NavLink[]
export const footerNavGroups: NavGroup[]
export const footerLegalLinks: NavLink[]
export const staticExtraLinks: NavLink[]
export function staticNavLinks(): { name: string; href: string }[]
