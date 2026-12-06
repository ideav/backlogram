#!/usr/bin/env node
/**
 * Post-build prerender /pereezd-s-bitrix24.html (ideav/crm#5944, эпик #5942).
 * Берёт чистый dist/index.html (поэтому запускается ДО prerender-landing.mjs) и пишет
 * dist/pereezd-s-bitrix24.html: title/description/canonical, OG, JSON-LD (WebPage, FAQPage,
 * BreadcrumbList) и статический снапшот в #root — с расчётом калькулятора для тарифа
 * «Стандартный» по умолчанию. Тексты и цены — из src/data/pereezd.mjs и src/lib/pereezdCalc.mjs.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EMPTY_ROOT, rootWithMain } from './lib/root-main.mjs'
import {
  B24_PRICES_DATE, B24_PRICES_URL, COMPLAINTS, COMPLAINT_SOURCES, FAQ, INCLUDED, MODULES, MODULES_PRICE_NOTE,
  PEREZD_DEMO_URL, PEREZD_PATH, PEREZD_RELATED, PEREZD_SEO, PEREZD_SITE, PEREZD_TIERS, PEREZD_TIERS_NOTE,
} from '../src/data/pereezd.mjs'
import { computePereezd, defaultInput, formatRub, timesLabel } from '../src/lib/pereezdCalc.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const dist = resolve(__dirname, '..', 'dist')
const PUBLISHER = 'Интеграм'

const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// Даты разметки ставятся руками (issue #627): от даты сборки они бы обещали ложную свежесть.
const datePublished = '2026-12-06'
const dateModified = '2026-12-06'

const calc = computePereezd(defaultInput('standard'))
const rowsHtml = (rows) => rows.map((r) => `<li>${escape(r.label)}: ${formatRub(r.value)}</li>`).join('')

const bodyHtml = `
<article id="pz-prerender">
  <header>
    <p class="pz-prerender__eyebrow">${escape(PEREZD_SEO.kicker)}</p>
    <h1>${escape(PEREZD_SEO.h1)}</h1>
    <p class="pz-prerender__lead">${escape(PEREZD_SEO.lead)}</p>
    <p><strong>${escape(PEREZD_SEO.motto)}*</strong></p>
    <p class="pz-prerender__note">${escape(PEREZD_SEO.mottoNote)}</p>
    <p><a href="#kalkulyator">Посчитать экономию</a> · <a href="${PEREZD_DEMO_URL}">Посмотреть на своих данных</a> · <a href="#zayavka">Оставить заявку</a></p>
  </header>
  <section id="kalkulyator">
    <h2>Калькулятор: сколько вы платите и сколько заплатите</h2>
    <p>Пример для тарифа Битрикс24 «${escape(calc.plan.b24)}» (до ${calc.plan.users} пользователей), оплата помесячно, подписка Маркетплейса по умолчанию, без коннекторов и интегратора.</p>
    <h3>Битрикс24</h3><ul>${rowsHtml(calc.b24Rows)}<li><strong>Итого: ${formatRub(calc.b24Total)} в месяц</strong></li></ul>
    <h3>Integram, тариф «${escape(calc.plan.move)}»</h3><ul>${rowsHtml(calc.igRows)}<li><strong>Итого: ${formatRub(calc.igTotal)} в месяц</strong></li></ul>
    <p>Экономия: ${formatRub(calc.saveMonth)} в месяц, ${formatRub(calc.saveYear)} в год, ${formatRub(calc.save3y)} за 3 года (${escape(timesLabel(calc.times))}). Скидка за оплату на год и ваши значения Маркетплейса, коннекторов и интегратора пересчитываются в калькуляторе. Цены Битрикс24 по <a href="${B24_PRICES_URL}">bitrix24.ru/prices</a> на ${B24_PRICES_DATE}.</p>
  </section>
  <section>
    <h2>Что включено и что подключается</h2>
    <h3>Включено в каждый тариф «Переезд»</h3><ul>${INCLUDED.map((x) => `<li>${escape(x)}</li>`).join('')}</ul>
    <h3>Подключается модулями</h3><ul>${MODULES.map((m) => `<li><strong>${escape(m.name)}</strong>: ${escape(m.note)}</li>`).join('')}</ul>
    <p>${escape(MODULES_PRICE_NOTE)}</p>
  </section>
  <section>
    <h2>На что жалуются пользователи Битрикс24 и как это у нас</h2>
    ${COMPLAINTS.map((c) => `<h3>${escape(c.t)}</h3><p>${escape(c.b)}</p><p><strong>У нас:</strong> ${escape(c.us)}</p>`).join('')}
    <p>Источники: ${COMPLAINT_SOURCES.map((s) => `<a href="${s.href}">${escape(s.name)}</a>`).join(' · ')}.</p>
  </section>
  <section>
    <h2>Тарифы «Переезд»</h2>
    <ul>${PEREZD_TIERS.map((t) => `<li><strong>${escape(t.name)}</strong>, ${escape(t.users)} пользователей: ${formatRub(t.price)}/мес (Битрикс24 «${escape(t.b24Name)}»: ${formatRub(t.b24)}/мес)</li>`).join('')}</ul>
    <p>${escape(PEREZD_TIERS_NOTE)} Цены Битрикс24 по <a href="${B24_PRICES_URL}">bitrix24.ru/prices</a> на ${B24_PRICES_DATE}.</p>
  </section>
  <section>
    <h2>Посмотрите на своих данных</h2>
    <p>Демо подключается к вашему Битрикс24 по вебхуку и переносит данные прямо в браузере. Они не попадают на наш сервер. <a href="${PEREZD_DEMO_URL}">Открыть демо</a>.</p>
  </section>
  <section>
    <h2>Частые вопросы</h2>
    ${FAQ.map((f) => `<h3>${escape(f.q)}</h3><p>${escape(f.a)}</p>`).join('')}
  </section>
  <section id="zayavka">
    <h2>Оставьте заявку на переезд</h2>
    <p>Форма заявки загружается вместе со страницей. Телефон <a href="tel:+79955060167">+7 995 506-01-67</a>, почта <a href="mailto:care@integram.io">care@integram.io</a>.</p>
  </section>
  <footer class="pz-prerender__footer">
    <p>${PEREZD_RELATED.map((l) => `<a href="${l.href}">${escape(l.name)}</a>`).join(' · ')} · <a href="/">На главную</a></p>
  </footer>
</article>
<style>
  #pz-prerender { max-width: 64rem; margin: 0 auto; padding: 4rem 1rem 2rem; font-family: ui-sans-serif, system-ui, sans-serif; color: #1e293b; }
  #pz-prerender h1 { font-size: 2.4rem; line-height: 1.1; margin: 0.5rem 0 1rem; }
  #pz-prerender h2 { font-size: 1.35rem; margin: 2.25rem 0 0.5rem; }
  #pz-prerender h3 { font-size: 1.05rem; margin: 1.25rem 0 0.25rem; }
  #pz-prerender p, #pz-prerender ul { line-height: 1.6; margin: 0.5rem 0; }
  #pz-prerender ul { padding-left: 1.2rem; }
  #pz-prerender .pz-prerender__eyebrow { text-transform: uppercase; letter-spacing: 0.1em; font-size: 0.72rem; color: #3b82f6; font-weight: 700; margin: 0; }
  #pz-prerender .pz-prerender__lead { font-size: 1.1rem; color: #475569; max-width: 50rem; }
  #pz-prerender .pz-prerender__note { font-size: 0.8rem; color: #64748b; }
  #pz-prerender .pz-prerender__footer { margin-top: 3rem; padding-top: 1.5rem; border-top: 1px solid #e2e8f0; font-size: 0.92rem; color: #475569; }
  .dark #pz-prerender { color: #e2e8f0; }
  .dark #pz-prerender .pz-prerender__lead, .dark #pz-prerender .pz-prerender__footer, .dark #pz-prerender .pz-prerender__note { color: #94a3b8; }
</style>`

const canonical = `${PEREZD_SITE}${PEREZD_PATH}`
const ogImage = `${PEREZD_SITE}/og/knowledge-base.png`
const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebPage', '@id': `${canonical}#webpage`, url: canonical, name: PEREZD_SEO.title, description: PEREZD_SEO.description,
      inLanguage: 'ru', datePublished, dateModified, isPartOf: { '@id': `${PEREZD_SITE}/#website` },
    },
    {
      '@type': 'FAQPage', '@id': `${canonical}#faq`,
      mainEntity: FAQ.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
    },
    {
      '@type': 'BreadcrumbList', '@id': `${canonical}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Интеграм', item: `${PEREZD_SITE}/` },
        { '@type': 'ListItem', position: 2, name: 'Переезд с Битрикс24', item: canonical },
      ],
    },
  ],
}

const headTags = [
  `<link rel="canonical" href="${escape(canonical)}" />`,
  `<meta property="og:type" content="website" />`,
  `<meta property="og:url" content="${escape(canonical)}" />`,
  `<meta property="og:title" content="${escape(PEREZD_SEO.title)}" />`,
  `<meta property="og:description" content="${escape(PEREZD_SEO.description)}" />`,
  `<meta property="og:image" content="${escape(ogImage)}" />`,
  `<meta property="og:locale" content="ru_RU" />`,
  `<meta property="og:site_name" content="${PUBLISHER}" />`,
  `<meta name="twitter:card" content="summary_large_image" />`,
  `<meta name="twitter:title" content="${escape(PEREZD_SEO.title)}" />`,
  `<meta name="twitter:description" content="${escape(PEREZD_SEO.description)}" />`,
  `<meta name="twitter:image" content="${escape(ogImage)}" />`,
  `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`,
].join('\n    ')

const source = readFileSync(resolve(dist, 'index.html'), 'utf8')
if (source.includes('id="lp-prerender"')) {
  console.error('✗ prerender-pereezd: dist/index.html уже несёт снапшот лендинга — запускайте ДО prerender-landing.mjs')
  process.exit(1)
}
if (!source.includes(EMPTY_ROOT)) {
  console.error('✗ prerender-pereezd: <div id="root"></div> не найден в dist/index.html')
  process.exit(1)
}
const html = source
  .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escape(PEREZD_SEO.title)}</title>`)
  .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${escape(PEREZD_SEO.description)}" />`)
  .replace('</head>', () => `    ${headTags}\n  </head>`)
  .replace(EMPTY_ROOT, rootWithMain(bodyHtml))
writeFileSync(resolve(dist, 'pereezd-s-bitrix24.html'), html)
console.log(`✓ pereezd prerendered → dist/pereezd-s-bitrix24.html (${html.length} bytes)`)
