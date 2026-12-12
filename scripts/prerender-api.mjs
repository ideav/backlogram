#!/usr/bin/env node
/**
 * Post-build prerender for the API reference (the SPA route `/api.html`).
 *
 * SPA отдаёт пустой <div id="root"></div>, а справочник команд с примерами
 * должен быть в самом HTTP-ответе: его читают краулеры, клиенты без JS и
 * ИИ-агенты, которые качают страницу curl-ом.
 *
 * Скрипт берёт чистый dist/index.html как шаблон и пишет соседний
 * dist/api.html с <title>, meta description/keywords, self-canonical,
 * Open Graph + Twitter Card, JSON-LD (TechArticle + BreadcrumbList) и полным
 * текстом справочника внутри #root.
 *
 * Текст берётся из src/data/apiDocs.mjs — того же источника, что питает
 * src/pages/ApiDocs.tsx, поэтому снапшот не может разойтись с React-версией.
 *
 * Должен выполняться ПОСЛЕ vite build и ДО prerender-landing.mjs: он читает
 * ещё чистый dist/index.html (пререндер главной перезаписывает index.html
 * последним).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { API_META, API_INTRO, API_SECTIONS } from '../src/data/apiDocs.mjs'
import { docsRingHtml } from '../src/data/docsRing.mjs'
import { escape, inline, tocHtml, sectionsHtml } from '../src/data/apiDocsHtml.mjs'
import { EMPTY_ROOT, rootWithMain } from './lib/root-main.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const dist = resolve(root, 'dist')
const SITE = 'https://ideav.ru'
const PUBLISHER = 'Интеграм'
const PATH = API_META.path

// ───────────────────────────────────────────────────────────────────────────
//  Статический снапшот — тот же текст, что рендерит src/pages/ApiDocs.tsx
// ───────────────────────────────────────────────────────────────────────────

const canonical = `${SITE}${PATH}`

const bodyHtml = `
<article id="api-prerender">
  <header>
    <nav class="api-prerender__crumbs" aria-label="Хлебные крошки">
      <a href="/">Интеграм</a> / <span>API</span>
    </nav>
    <p class="api-prerender__eyebrow">Для разработчиков</p>
    <h1>${escape(API_META.h1)}</h1>
    ${API_INTRO.map((p) => `<p class="api-prerender__lead">${inline(p)}</p>`).join('\n    ')}
    ${docsRingHtml(PATH)}
  </header>
  <nav class="api-prerender__toc" aria-label="Содержание">
    <ol>${tocHtml(API_SECTIONS)}</ol>
  </nav>${sectionsHtml(API_SECTIONS)}
  <footer class="api-prerender__footer">
    <p>
      <a href="/">На главную</a> ·
      <a href="/knowledge-base.html">База знаний</a> ·
      <a href="https://excel-to-app.ru/">Приложение из Excel</a>
    </p>
  </footer>
</article>
<style>
  #api-prerender { max-width: 60rem; margin: 0 auto; padding: 4rem 1rem 2rem;
    font-family: ui-sans-serif, system-ui, sans-serif; color: #1e293b; }
  #api-prerender h1 { font-size: 2.2rem; line-height: 1.15; margin: 0.5rem 0 0.75rem; }
  #api-prerender h2 { font-size: 1.6rem; margin: 2.5rem 0 1rem; }
  #api-prerender h3 { font-size: 1.2rem; margin: 1.75rem 0 0.5rem; }
  #api-prerender p, #api-prerender li { line-height: 1.65; margin: 0.4rem 0; }
  #api-prerender a { color: #2563eb; }
  #api-prerender code { font-family: ui-monospace, monospace; font-size: 0.9em; }
  #api-prerender pre { background: #0f172a; color: #f1f5f9; padding: 1rem; border-radius: 0.75rem;
    overflow-x: auto; font-size: 0.85rem; line-height: 1.5; }
  #api-prerender table { border-collapse: collapse; width: 100%; font-size: 0.9rem; }
  #api-prerender th, #api-prerender td { border: 1px solid #e2e8f0; padding: 0.35rem 0.6rem;
    text-align: left; vertical-align: top; }
  #api-prerender .api-prerender__crumbs { font-size: 0.85rem; color: #94a3b8; margin: 0 0 1rem; }
  #api-prerender .api-prerender__eyebrow { text-transform: uppercase; letter-spacing: 0.1em;
    font-size: 0.72rem; color: #3b82f6; font-weight: 700; margin: 0; }
  #api-prerender .api-prerender__lead { font-size: 1.05rem; color: #475569; }
  #api-prerender .api-prerender__label { font-size: 0.8rem; color: #64748b; margin-bottom: 0; }
  #api-prerender .api-prerender__note { border-left: 3px solid #f59e0b; padding-left: 0.75rem; }
  #api-prerender .docs-see-also { font-size: 0.92rem; margin: 1rem 0 0; }
  #api-prerender .docs-see-also span { color: #64748b; }
  #api-prerender .api-prerender__footer { margin-top: 2rem; padding-top: 1.5rem;
    border-top: 1px solid #e2e8f0; font-size: 0.92rem; color: #475569; }
  /* Тёмная тема идёт от .dark на <html>, как в остальных снапшотах. */
  .dark #api-prerender { color: #e2e8f0; }
  .dark #api-prerender .api-prerender__lead, .dark #api-prerender .api-prerender__footer { color: #94a3b8; }
  .dark #api-prerender th, .dark #api-prerender td { border-color: #334155; }
</style>`

// ───────────────────────────────────────────────────────────────────────────
//  Structured data: TechArticle + BreadcrumbList
// ───────────────────────────────────────────────────────────────────────────
const ogImage = `${SITE}/og/api.png`
const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'TechArticle',
      '@id': `${canonical}#article`,
      url: canonical,
      headline: API_META.h1,
      name: API_META.title,
      description: API_META.description,
      inLanguage: 'ru',
      isPartOf: { '@id': `${SITE}/#website` },
      publisher: { '@type': 'Organization', name: PUBLISHER, url: `${SITE}/` },
      keywords: API_META.keywords,
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${canonical}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Интеграм', item: `${SITE}/` },
        { '@type': 'ListItem', position: 2, name: 'API Интеграма', item: canonical },
      ],
    },
  ],
}

const headTags = [
  `<link rel="canonical" href="${escape(canonical)}" />`,
  `<meta property="og:type" content="article" />`,
  `<meta property="og:url" content="${escape(canonical)}" />`,
  `<meta property="og:title" content="${escape(API_META.title)}" />`,
  `<meta property="og:description" content="${escape(API_META.description)}" />`,
  `<meta property="og:image" content="${escape(ogImage)}" />`,
  `<meta property="og:image:width" content="1200" />`,
  `<meta property="og:image:height" content="630" />`,
  `<meta property="og:locale" content="ru_RU" />`,
  `<meta property="og:site_name" content="${PUBLISHER}" />`,
  `<meta name="twitter:card" content="summary_large_image" />`,
  `<meta name="twitter:title" content="${escape(API_META.title)}" />`,
  `<meta name="twitter:description" content="${escape(API_META.description)}" />`,
  `<meta name="twitter:image" content="${escape(ogImage)}" />`,
  `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`,
].join('\n    ')

// ───────────────────────────────────────────────────────────────────────────
//  Write dist/api.html from the clean SPA shell
// ───────────────────────────────────────────────────────────────────────────
const indexPath = resolve(dist, 'index.html')
const source = readFileSync(indexPath, 'utf8')

if (source.includes('id="lp-prerender"')) {
  console.error(
    '✗ prerender-api: dist/index.html already carries the landing snapshot — run this BEFORE prerender-landing.mjs',
  )
  process.exit(1)
}
if (!source.includes('<div id="root"></div>')) {
  console.error('✗ prerender-api: <div id="root"></div> not found in dist/index.html')
  process.exit(1)
}

const html = source
  .replace(/<title>[\s\S]*?<\/title>/, `<title>${escape(API_META.title)}</title>`)
  .replace(
    /<meta name="description"[^>]*>/,
    `<meta name="description" content="${escape(API_META.description)}" />`,
  )
  .replace(
    /<meta name="keywords"[^>]*>/,
    `<meta name="keywords" content="${escape(API_META.keywords)}" />`,
  )
  .replace('</head>', `    ${headTags}\n  </head>`)
  // Функция замены: в тексте справочника есть `$`, который строковая замена
  // прочла бы как ссылку на группу.
  .replace(EMPTY_ROOT, rootWithMain(bodyHtml))

const outPath = resolve(dist, 'api.html')
writeFileSync(outPath, html)
console.log(`✓ api prerendered → dist/api.html (${html.length} bytes)`)
