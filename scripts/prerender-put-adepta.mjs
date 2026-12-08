#!/usr/bin/env node
/**
 * Post-build prerender for «Путь адепта Интеграм» (/put-adepta.html, issue #765).
 *
 * Шаги, два проекта с бюджетами и часами и самопроверка обязаны быть в самом
 * HTTP-ответе: SPA отдаёт пустой <div id="root"></div>, а JS у Яндекса и
 * клиентов без JS ограничен. Форма заявки интерактивна и живёт в React.
 *
 * Тексты — из src/data/adeptPath.mjs, того же источника, что питает
 * src/pages/AdeptPath.tsx, поэтому снапшот не может разойтись со страницей.
 *
 * Must run AFTER vite build and BEFORE prerender-landing.mjs: it reads the
 * still-clean dist/index.html (prerender-landing overwrites the home page
 * last, injecting its own #lp-prerender content into #root).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EMPTY_ROOT, rootWithMain } from './lib/root-main.mjs'
import {
  ADEPT_META,
  CASES,
  COMMUNITY,
  HERO_CHIPS,
  HERO_LEAD,
  HOURS_LESSON,
  LINK_TARGET,
  RATE_NOTE,
  SELF_CHECK,
  STEPS,
} from '../src/data/adeptPath.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const dist = resolve(root, 'dist')
const SITE = 'https://ideav.ru'
const PUBLISHER = 'Интеграм'
const PATH = ADEPT_META.path

function escape(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]))
}

// Разряды — обычным пробелом: неразрывные расставит apply-typography.mjs.
const rub = (n) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₽`

const canonical = `${SITE}${PATH}`
// Карточка рисуется scripts/generate-og-images.mjs (slug put-adepta), 1200×630.
const ogImage = `${SITE}/og/put-adepta.png`

// «Откуда пришёл: клиент прочитал…» — после двоеточия со строчной; на странице
// origin стоит отдельной карточкой и пишется с заглавной.
const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1)

// ───────────────────────────────────────────────────────────────────────────
//  Static snapshot — mirrors src/pages/AdeptPath.tsx section headings.
// ───────────────────────────────────────────────────────────────────────────
const chipsHtml = HERO_CHIPS.map((c) => `<span class="ap-prerender__chip">${escape(c)}</span>`).join(' ')

const a = (href, label) => `<a href="${escape(href)}" target="${LINK_TARGET}">${escape(label)}</a>`

const stepsHtml = STEPS.map(
  (s) => `
      <li><h3>${escape(s.h)}</h3><p>${escape(s.p)}</p>${
        s.cta && !s.cta.href.startsWith('#') ? `<p>${a(s.cta.href, s.cta.label)}</p>` : ''
      }</li>`,
).join('')

const figure = (img) =>
  `<figure><img src="${escape(img.src)}" width="${img.width}" height="${img.height}" alt="${escape(img.alt)}" loading="lazy" /><figcaption>${escape(img.alt)}</figcaption></figure>`

// В снапшоте обе вкладки идут подряд: краулеру и читателю без JS нужны оба проекта.
const casesHtml = CASES.map((c) => {
  const phases = c.phases
    .map((ph, i) => `<li>Фаза ${i + 1}: ${escape(ph.name)}${ph.budget ? ` — ${rub(ph.budget)}` : ''}, ${escape(ph.note)}</li>`)
    .join('')
  const timeline = c.timeline
    .map((step) => {
      const links = step.links ? `<p>${step.links.map((l) => a(l.href, l.label)).join(' · ')}</p>` : ''
      const shot = step.shot ? figure(step.shot) : ''
      return `<li><p>${escape(step.t)}</p>${links}${shot}</li>`
    })
    .join('')
  const lesson = c.key === 'pakline' ? `<aside><h4>Почему мы не торгуемся за часы</h4><p>${escape(HOURS_LESSON)}</p></aside>` : ''
  const r = c.rework
  const rework = r
    ? `<h4>Как делались доработки</h4>
      <p>${escape(r.intro)}</p>
      <ul>${r.wishes.map((w) => `<li>${escape(w)}</li>`).join('')}</ul>
      <p>${escape(r.how)}</p>
      <p>${escape(r.note)}</p>
      ${r.links.length ? `<p>${r.links.map((l) => a(l.href, l.label)).join(' · ')}</p>` : ''}`
    : ''
  return `
    <section class="ap-prerender__group" id="case-${c.key}">
      <h3>История ${escape(c.name)}</h3>
      <p>${escape(c.tagline)}</p>
      <p><strong>Бюджет: ${rub(c.budget)}, работы около ${c.hoursSpent} ч.</strong> Откуда пришёл: ${escape(lowerFirst(c.origin))}.</p>
      <ul>${phases}</ul>
      <h4>Как шёл проект</h4>
      <ol>${timeline}</ol>
      ${lesson}
      ${rework}
      <h4>Что получил заказчик</h4>
      <p>${escape(c.result)}</p>
      ${c.images.map(figure).join('')}
      <p>${a(c.app.href, c.app.label)}</p>
    </section>`
}).join('')

const selfCheckHtml = SELF_CHECK.map((a) => `<li>${escape(a)}</li>`).join('\n        ')

const communityHtml = COMMUNITY.perks.map((p) => `<li><strong>${escape(p.h)}</strong> — ${escape(p.p)}</li>`).join('\n        ')

const bodyHtml = `
<article id="ap-prerender">
  <header>
    <h1>${escape(ADEPT_META.h1)}</h1>
    <p class="ap-prerender__lead">${escape(HERO_LEAD)}</p>
    <p>${chipsHtml}</p>
  </header>
  <section class="ap-prerender__group">
    <h2>Пять шагов пути адепта</h2>
    <ol>${stepsHtml}
    </ol>
  </section>
  <section class="ap-prerender__group">
    <h2>Два проекта: путь от первого письма до работающей системы</h2>
    <p>${escape(RATE_NOTE)}</p>${casesHtml}
  </section>
  <section class="ap-prerender__group">
    <h2>Справитесь ли вы с подобным?</h2>
    <ul>
        ${selfCheckHtml}
    </ul>
  </section>
  <section class="ap-prerender__group">
    <h2>Заявка в команду адептов</h2>
    <p>Имя, Telegram и пара строк об опыте — дальше короткое собеседование. Форма заявки работает в JavaScript-версии страницы; без JS напишите в Telegram <a href="https://t.me/qdmadept" target="${LINK_TARGET}">@qdmadept</a>.</p>
  </section>
  <section class="ap-prerender__group" id="soobshchestvo">
    <h2>${escape(COMMUNITY.h)}</h2>
    <p>${escape(COMMUNITY.lead)}</p>
    <ul>
        ${communityHtml}
    </ul>
    <p>${escape(COMMUNITY.solo)} ${a(COMMUNITY.soloCta.href, COMMUNITY.soloCta.label)}</p>
  </section>
</article>`

// ───────────────────────────────────────────────────────────────────────────
//  JSON-LD: WebPage + Article + HowTo (пять шагов) + BreadcrumbList.
//  Article с датами и автором и HowTo — по SEO-разбору 19.10.2026 (#778).
// ───────────────────────────────────────────────────────────────────────────
const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebPage',
      '@id': `${canonical}#webpage`,
      url: canonical,
      name: ADEPT_META.title,
      description: ADEPT_META.description,
      inLanguage: 'ru',
      isPartOf: { '@id': `${SITE}/#website` },
      publisher: { '@id': `${SITE}/#organization` },
      datePublished: ADEPT_META.publishedAt,
      dateModified: ADEPT_META.updatedAt,
      primaryImageOfPage: { '@id': `${canonical}#primaryimage` },
      mainEntity: { '@id': `${canonical}#article` },
    },
    {
      // Узел организации нужен здесь же: ссылки author/publisher по @id
      // разрешаются внутри графа одной страницы, иначе автор просто теряется.
      '@type': 'Organization',
      '@id': `${SITE}/#organization`,
      name: PUBLISHER,
      url: `${SITE}/`,
      logo: { '@type': 'ImageObject', url: `${SITE}/logos/integram-og.png` },
    },
    {
      '@type': 'Article',
      '@id': `${canonical}#article`,
      headline: ADEPT_META.h1,
      description: ADEPT_META.description,
      url: canonical,
      mainEntityOfPage: { '@id': `${canonical}#webpage` },
      inLanguage: 'ru',
      datePublished: ADEPT_META.publishedAt,
      dateModified: ADEPT_META.updatedAt,
      author: { '@id': `${SITE}/#organization` },
      publisher: { '@id': `${SITE}/#organization` },
      image: { '@id': `${canonical}#primaryimage` },
      keywords: ADEPT_META.keywords,
    },
    {
      '@type': 'HowTo',
      '@id': `${canonical}#howto`,
      name: 'Пять шагов пути адепта',
      inLanguage: 'ru',
      step: STEPS.map((s, i) => ({
        '@type': 'HowToStep',
        position: i + 1,
        name: s.h,
        text: s.p,
        ...(s.cta && !s.cta.href.startsWith('#') ? { url: new URL(s.cta.href, SITE).href } : {}),
      })),
    },
    {
      '@type': 'ImageObject',
      '@id': `${canonical}#primaryimage`,
      url: ogImage,
      contentUrl: ogImage,
      width: 1200,
      height: 630,
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${canonical}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Интеграм', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: 'Путь адепта', item: canonical },
      ],
    },
  ],
}

const headTags = [
  `<link rel="canonical" href="${escape(canonical)}" />`,
  `<meta property="og:type" content="website" />`,
  `<meta property="og:url" content="${escape(canonical)}" />`,
  `<meta property="og:title" content="${escape(ADEPT_META.title)}" />`,
  `<meta property="og:description" content="${escape(ADEPT_META.description)}" />`,
  `<meta property="og:locale" content="ru_RU" />`,
  `<meta property="og:site_name" content="${PUBLISHER}" />`,
  `<meta property="og:image" content="${escape(ogImage)}" />`,
  `<meta property="og:image:width" content="1200" />`,
  `<meta property="og:image:height" content="630" />`,
  `<meta name="twitter:card" content="summary_large_image" />`,
  `<meta name="twitter:image" content="${escape(ogImage)}" />`,
  `<meta name="twitter:title" content="${escape(ADEPT_META.title)}" />`,
  `<meta name="twitter:description" content="${escape(ADEPT_META.description)}" />`,
  `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`,
].join('\n    ')

// ───────────────────────────────────────────────────────────────────────────
//  Write dist/put-adepta.html from the clean SPA shell
// ───────────────────────────────────────────────────────────────────────────
const indexPath = resolve(dist, 'index.html')
const source = readFileSync(indexPath, 'utf8')

if (source.includes('id="lp-prerender"')) {
  console.error(
    '✗ prerender-put-adepta: dist/index.html already carries the landing snapshot — run this BEFORE prerender-landing.mjs',
  )
  process.exit(1)
}
if (!source.includes('<div id="root"></div>')) {
  console.error('✗ prerender-put-adepta: <div id="root"></div> not found in dist/index.html')
  process.exit(1)
}

const html = source
  .replace(/<title>[\s\S]*?<\/title>/, `<title>${escape(ADEPT_META.title)}</title>`)
  .replace(
    /<meta name="description"[^>]*>/,
    `<meta name="description" content="${escape(ADEPT_META.description)}" />`,
  )
  .replace(
    /<meta name="keywords"[^>]*>/,
    `<meta name="keywords" content="${escape(ADEPT_META.keywords)}" />`,
  )
  .replace('</head>', `    ${headTags}\n  </head>`)
  .replace(EMPTY_ROOT, rootWithMain(bodyHtml))

const outPath = resolve(dist, 'put-adepta.html')
writeFileSync(outPath, html)
console.log(`✓ adept path prerendered → dist/put-adepta.html (${html.length} bytes)`)
