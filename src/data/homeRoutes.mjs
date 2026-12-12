// Блок выбора под hero главной (#1157): две карточки — «Выросли из Excel?» и
// «Мне нужна автоматизация бизнеса» — и плашка «Первая версия бесплатно».
// Макет — скриншот в issue #1157; иллюстрации вырезаны из него
// (public/home-route-*.webp, логотип 1С переведён в ч/б).
//
// Plain ESM: читают React (src/components/HomeRoutes.tsx) и пререндер главной
// (scripts/prerender-landing.mjs). Типы — в homeRoutes.d.ts.

import { EXCEL_APP_TARGET, EXCEL_APP_URL } from './nav.mjs'

export const HOME_ROUTES = [
  {
    id: 'excel',
    title: 'Выросли из Excel?',
    text: 'Превратите привычные Excel-таблицы в собственное бизнес-приложение. Без потери данных и длительной разработки.',
    image: { src: '/home-route-excel.webp', width: 690, height: 270, alt: 'Excel-таблицы превращаются в приложение Интеграм с отчётами и графиками' },
    features: [
      { icon: 'layers', text: 'На основе ваших таблиц' },
      { icon: 'gauge', text: 'Быстрый запуск' },
    ],
    cta: 'Заменить Excel',
    // Отдельный сайт про замену Excel — в своей вкладке excel2app.
    href: EXCEL_APP_URL,
    target: EXCEL_APP_TARGET,
  },
  {
    id: 'business',
    title: 'Мне нужна автоматизация бизнеса',
    text: 'Автоматизируйте нестандартные процессы, объединяйте данные и создавайте решения под специфику вашего бизнеса.',
    image: { src: '/home-route-auto.webp', width: 630, height: 274, alt: '1С, CRM и ERP подключены к Интеграму: общие данные, процессы и отчёты' },
    features: [
      { icon: 'puzzle', text: 'Расширение возможностей' },
      { icon: 'link', text: 'Интеграция с 1С, CRM, ERP и др.' },
    ],
    cta: 'Автоматизировать бизнес',
    href: '/avtomatizaciya-biznesa.html',
  },
]

export const HOME_FREE = {
  title: 'Первая версия на ваших данных — бесплатно',
  text: 'Убедитесь в результате за 45 минут, прежде чем принимать решение.',
  badge: '45 минут · 0 ₽',
}
