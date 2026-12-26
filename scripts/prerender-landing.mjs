#!/usr/bin/env node
/**
 * Post-build prerender for the landing page (the SPA index route `/`).
 *
 * The site is a client-side React SPA: the built dist/index.html ships an
 * empty <div id="root"></div>, so search engines (especially Yandex, whose
 * JS rendering is limited) and no-JS clients see a page with no content.
 * The knowledge base already solves this via scripts/prerender-knowledge-base.mjs;
 * this script does the same for the home page.
 *
 * It rewrites dist/index.html, injecting a fully-rendered static snapshot of
 * the landing into #root. When React boots, createRoot().render(<App/>)
 * replaces #root with the live SPA, so the static fallback disappears for
 * real visitors but stays in the HTTP response for crawlers.
 *
 * Must run AFTER prerender-knowledge-base.mjs, because that script uses the
 * clean dist/index.html as its template — we overwrite the home page last.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { USE_CASES } from '../src/data/usecases.mjs'
import { BLOG_URL, visibleBlogPosts } from '../src/data/blogPosts.mjs'
import { AD_FAQ, adLandingBySlug } from '../src/data/adLandings.mjs'
import { HOME_FREE, HOME_ROUTES } from '../src/data/homeRoutes.mjs'
import { adLandingBody } from './lib/ad-landing-html.mjs'
import { HOME_CASE_SCREENSHOTS } from '../src/data/home-cases.mjs'
import { EMPTY_ROOT, rootWithMain } from './lib/root-main.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const dist = resolve(root, 'dist')
const SITE = 'https://ideav.ru'
const PUBLISHER = 'Интеграм'
// Вариант лендинга на главной — тот же, что HOME_LANDING_SLUG в src/pages/AdLanding.tsx.
const HOME_LANDING_SLUG = 'avtomatizaciya-po-vashim-pravilam'

function escape(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]))
}

// ───────────────────────────────────────────────────────────────────────────
//  Static snapshot of the landing — #1157: главная = лендинг «Автоматизация по
//  вашим правилам» (src/pages/AdLanding.tsx в режиме home), тот же снапшот, что у
//  рекламного варианта (scripts/lib/ad-landing-html.mjs), плюс выбор
//  «Excel / автоматизация» под шапкой, блог и ссылки разделов в подвале.
//  H1 снапшота совпадает с живым (issue #495) — его берёт тот же вариант.
// ───────────────────────────────────────────────────────────────────────────
const lp = adLandingBySlug(HOME_LANDING_SLUG)
if (!lp) {
  console.error(`✗ prerender-landing: нет варианта ${HOME_LANDING_SLUG} в src/data/adLandings.mjs`)
  process.exit(1)
}

// Выбор под hero (#1157) — как src/components/HomeRoutes.tsx.
const routesHtml = `
  <nav class="lp-prerender__routes" aria-label="Выберите, что вам нужно">
    ${HOME_ROUTES.map((r) => `<section>
      <h2>${escape(r.title)}</h2>
      <p>${escape(r.text)}</p>
      <ul>${r.features.map((f) => `<li>${escape(f.text)}</li>`).join('')}</ul>
      <p><a href="${escape(r.href)}"${r.target ? ` target="${escape(r.target)}" rel="noopener"` : ''}>${escape(r.cta)}</a></p>
    </section>`).join('\n    ')}
    <p><a href="#cta"><strong>${escape(HOME_FREE.title)}</strong></a>. ${escape(HOME_FREE.text)} ${escape(HOME_FREE.badge)}</p>
  </nav>`

// ───────────────────────────────────────────────────────────────────────────
//  Свежие статьи блога (issue #512). Зеркалит слайдер из src/components/
//  BlogSlider.tsx: в SPA карточки рисует React, а в статичном снапшоте это
//  единственный способ показать краулерам и клиентам без JS, что у сайта есть
//  живой блог, и передать на ideav.ru/blog ссылочный вес с главной.
// ───────────────────────────────────────────────────────────────────────────
const blogHtml = `
  <section class="lp-prerender__group" aria-labelledby="lp-blog-title">
    <h2 id="lp-blog-title">Свежее в блоге</h2>
    <p>Разборы проектов, кейсы заказчиков и то, как устроена платформа изнутри.</p>
    <ul class="lp-prerender__posts">
      ${visibleBlogPosts().map(
        (post) => `<li>
        <a href="${escape(post.url)}">${escape(post.title)}</a>
        <span class="lp-prerender__post-meta">${escape(post.category)} · <time datetime="${escape(post.date)}">${escape(post.dateLabel)}</time></span>
      </li>`
      ).join('\n      ')}
    </ul>
    <p><a href="${escape(BLOG_URL)}/">Перейти в блог</a></p>
  </section>`

// Ссылки на все страницы-решения — чтобы краулеры видели их в статичном
// снапшоте главной, а не только после загрузки SPA (issue #436).
const useCaseLinksHtml = USE_CASES
  .map((u) => `<a href="/${u.slug}.html">${escape(u.badge.replace(/ на Интеграме$/, ''))}</a>`)
  .join(' ·\n      ')

const footerHtml = `<footer class="lp-prerender__footer">
    <p class="lp-prerender__registry">
      <span>В реестре отечественного ПО</span>
      <strong>Реестровая запись №30872</strong>
    </p>
    <nav class="lp-prerender__links" aria-label="Разделы сайта">
      <a href="/avtomatizaciya-biznesa.html">Автоматизация бизнеса</a> ·
      <a href="/razrabotchikam.html">Разработчикам</a> ·
      <a href="https://excel-to-app.ru/">Загрузить Excel — получить приложение</a> ·
      <a href="/informatsionnaya-sistema.html">Что такое информационная система</a> ·
      <a href="/avtomatizaciya-biznesa-s-ii.html">Автоматизация бизнеса с ИИ</a> ·
      <a href="/agent-platforms.html">Интеграм против low-code и ИИ-агентов</a> ·
      <a href="/catalog-matching.html">Сопоставление каталогов и прайсов</a> ·
      <a href="/knowledge-base.html">База знаний</a>
    </nav>
    <nav class="lp-prerender__links" aria-label="Решения вместо Excel">
      <a href="/konstruktor-prilozhenij.html">Конструктор вместо Excel</a> ·
      <a href="/resheniya.html">Все решения вместо Excel</a> ·
      ${useCaseLinksHtml} ·
      <a href="/tokens.html">Токены — как считается стоимость</a>
    </nav>
  </footer>`

const bodyHtml = `
<article id="lp-prerender">${adLandingBody(lp, { afterHero: routesHtml, beforeFooter: blogHtml, leadId: 'cta', cta: HOME_FREE.cta, footer: footerHtml })}</article>
<style>
  #lp-prerender .lp-prerender__posts { margin: 0.75rem 0 0; padding: 0; list-style: none; }
  #lp-prerender .lp-prerender__post-meta { display: block; font-size: 0.85rem; color: #64748b; }
  #lp-prerender .lp-prerender__footer { margin-top: 3rem; padding-top: 1.5rem;
    border-top: 1px solid #e2e8f0; font-size: 0.92rem; color: #475569; }
  #lp-prerender .lp-prerender__registry span,
  #lp-prerender .lp-prerender__registry strong { display: block; }
  #lp-prerender .lp-prerender__links { line-height: 1.9; margin: 0.75rem 0 0; }
  /* Тёмная тема — по классу .dark на <html>, не по prefers-color-scheme (issue #325). */
  .dark #lp-prerender .lp-prerender__footer { color: #94a3b8; }
</style>`

// ───────────────────────────────────────────────────────────────────────────
//  Structured data: WebSite + Organization + SoftwareApplication
// ───────────────────────────────────────────────────────────────────────────
const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${SITE}/#website`,
      url: `${SITE}/`,
      name: PUBLISHER,
      // alternateName зеркалит Organization: связывает имя сайта с «Integram» и
      // «Конструктор Интеграм», помогая Google не путать домен с «Инстаграм» при
      // автодополнении (issue #395). SearchAction не добавляем — у сайта нет
      // URL-адресуемого поиска (?q=…), а Google требует рабочий target.
      alternateName: ['Integram', 'Конструктор Интеграм'],
      inLanguage: 'ru',
      publisher: { '@id': `${SITE}/#organization` },
    },
    {
      '@type': 'Organization',
      '@id': `${SITE}/#organization`,
      name: PUBLISHER,
      legalName: 'АО «Интеграм»',
      // alternateName + description помогают поисковику распознать «Интеграм»
      // как самостоятельный бренд и не «исправлять» запрос на «инстаграм» (issue #387).
      alternateName: ['Конструктор Интеграм', 'Integram'],
      description:
        'Интеграм — российский no-code конструктор приложений и баз данных (не социальная сеть). Из Excel — рабочее веб-приложение с формами, правами доступа и отчётами.',
      url: `${SITE}/`,
      logo: { '@type': 'ImageObject', url: `${SITE}/logos/integram-og.png` },
      // sameAs — авторитетные профили бренда: они «замыкают контур» сущности для
      // Knowledge Graph. После создания элемента Wikidata добавить его URL сюда
      // (см. docs/issue-387-konstruktor-integram-rf.md, раздел D2).
      sameAs: [
        'https://integram.io',
        'https://reestr.digital.gov.ru/reestr/4638631/',
        'https://rutube.ru/channel/41204904/videos/',
        'https://ideav.ru/blog/',
      ],
    },
    {
      '@type': 'SoftwareApplication',
      '@id': `${SITE}/#app`,
      name: 'Интеграм — конструктор приложений и баз данных',
      alternateName: ['Integram', 'Конструктор Интеграм'],
      applicationCategory: 'BusinessApplication',
      applicationSubCategory: 'No-code платформа для внутренних бизнес-приложений',
      operatingSystem: 'Web',
      url: `${SITE}/`,
      inLanguage: 'ru',
      description:
        'Российский no-code конструктор для создания внутренних приложений, баз данных, форм и отчётов без программирования. Аналог Airtable, замена Excel и Google Sheets.',
      // featureList — возможности, о которых прямо говорят блоки страницы
      // (af.md, блоки 2/5/9). Ничего сверх того, что заявлено в тексте.
      featureList: [
        'Конвертация Excel-таблицы в веб-приложение за ~45 минут',
        'Реляционные данные: связи, рекурсия и вложенные запросы без кодирования',
        'Права доступа на уровне строк, столбцов и таблиц',
        'Формы, отчёты и дашборды без релизов — настраивают бизнес-аналитики',
        'Импорт и экспорт Excel, JSON, интеграции по API',
        'Локальное размещение (on-premise) в контуре заказчика',
      ],
      // screenshot — все три скриншота кейсов как ImageObject с подписями и
      // размерами (issue #557). Раньше здесь был один голый URL: поиск получал
      // картинку без описания, а две остальные не были размечены вовсе.
      screenshot: Object.values(HOME_CASE_SCREENSHOTS).map((shot) => ({
        '@type': 'ImageObject',
        contentUrl: `${SITE}/${shot.file}`,
        url: `${SITE}/${shot.file}`,
        width: shot.width,
        height: shot.height,
        caption: shot.caption,
        description: shot.alt,
      })),
      softwareHelp: { '@type': 'CreativeWork', url: `${SITE}/knowledge-base` },
      // offers — бесплатный тариф «Знакомство» (см. секцию «Тарифы» выше). Закрывает
      // non-critical замечание Google «Missing field offers» и даёт цену в rich snippet
      // (issue #395). aggregateRating сознательно НЕ добавляем — нет реальных отзывов,
      // фиктивный рейтинг нарушает правила Google по разметке отзывов.
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'RUB',
        description: 'Пробный тариф «Знакомство»',
      },
      publisher: { '@id': `${SITE}/#organization` },
    },
    {
      '@type': 'FAQPage',
      '@id': `${SITE}/#faq`,
      inLanguage: 'ru',
      // #1157: на главной теперь FAQ лендинга (AD_FAQ) — разметка совпадает с видимым.
      mainEntity: AD_FAQ.items.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
      })),
    },
  ],
}

const canonical = `${SITE}/`
// #1157: главная — про автоматизацию бизнеса, замена Excel живёт на excel-to-app.ru.
const ogTitle = 'Интеграм — автоматизация бизнеса по вашим правилам'
const ogDescription =
  'Автоматизируем бизнес-процессы, с которыми 1С, Битрикс и amoCRM не справляются. Демо вашей системы примерно за 45 минут — до договора и разработки.'
const ogImage = `${SITE}/og/home.png`

const headTags = [
  `<link rel="canonical" href="${escape(canonical)}" />`,
  `<meta property="og:type" content="website" />`,
  `<meta property="og:url" content="${escape(canonical)}" />`,
  `<meta property="og:title" content="${escape(ogTitle)}" />`,
  `<meta property="og:description" content="${escape(ogDescription)}" />`,
  `<meta property="og:image" content="${escape(ogImage)}" />`,
  `<meta property="og:image:width" content="1200" />`,
  `<meta property="og:image:height" content="630" />`,
  `<meta property="og:locale" content="ru_RU" />`,
  `<meta property="og:site_name" content="${PUBLISHER}" />`,
  `<meta name="twitter:card" content="summary_large_image" />`,
  `<meta name="twitter:title" content="${escape(ogTitle)}" />`,
  `<meta name="twitter:description" content="${escape(ogDescription)}" />`,
  `<meta name="twitter:image" content="${escape(ogImage)}" />`,
  `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`,
].join('\n    ')

// ───────────────────────────────────────────────────────────────────────────
//  Patch dist/index.html in place
// ───────────────────────────────────────────────────────────────────────────
const indexPath = resolve(dist, 'index.html')
const source = readFileSync(indexPath, 'utf8')

if (source.includes('id="lp-prerender"')) {
  console.log('• landing already prerendered, skipping')
  process.exit(0)
}
if (!source.includes('<div id="root"></div>')) {
  console.error('✗ prerender-landing: <div id="root"></div> not found in dist/index.html')
  process.exit(1)
}

const html = source
  .replace('</head>', `    ${headTags}\n  </head>`)
  .replace(EMPTY_ROOT, rootWithMain(bodyHtml))

writeFileSync(indexPath, html)
console.log(`✓ landing prerendered → dist/index.html (${html.length} bytes)`)
