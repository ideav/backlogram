// Выбор на главной (#1157, #1252).
// Plain ESM: читают React (src/components/HomeRoutes.tsx) и пререндер главной
// (scripts/prerender-landing.mjs). Типы — в homeRoutes.d.ts.

import { EXCEL_APP_TARGET, EXCEL_APP_URL } from './nav.mjs'

export const HOME_ROUTES = [
  {
    id: 'excel',
    title: 'Выросли из Excel?',
    text: 'Превратите привычные Excel-таблицы в собственное бизнес-приложение. Проверьте результат на примере своих данных.',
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
    id: 'startup',
    title: 'Хотите превратить идею в продукт?',
    text: 'Загрузите файлы, поделитесь наработками или просто опишите свою идею. Интеграм создаст приложение и предоставит среду для его запуска и развития.',
    image: { src: '/home-route-startup.webp', width: 662, height: 264, alt: 'Идея и материалы стартапа превращаются в приложение Интеграм' },
    features: [
      { icon: 'wand', text: 'Без программирования' },
      { icon: 'growth', text: 'От идеи до масштабирования' },
    ],
    cta: 'Реализовать идею',
    href: '/mvp.html',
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
  cta: 'Записаться на бесплатное демо',
  title: 'Бесплатное демо на ваших данных',
  text: 'На созвоне мы покажем похожие решения и соберём демо. Вместе посмотрим, как оно работает.',
  badge: '45 минут · 0 ₽',
}
