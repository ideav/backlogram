#!/usr/bin/env node
/**
 * Post-build prerender рекламных лендингов «Автоматизация по вашим правилам»
 * (backlogram#1062): по файлу dist/<slug>.html на вариант из
 * src/data/adLandings.mjs. Снапшот — тексты блоков в порядке варианта; React
 * монтируется поверх (createRoot, без гидратации). Страницы рекламные:
 * robots noindex, nofollow, в sitemap и llms.txt не входят.
 *
 * Запускать ДО prerender-landing.mjs (читает чистый dist/index.html).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AD_APPROACH, AD_BADGES, AD_DIRECTIONS, AD_FAQ, AD_LANDINGS, AD_QDM, AD_RESULTS, AD_SITE, AD_TASKS, adLandingById,
} from '../src/data/adLandings.mjs'
import { EMPTY_ROOT, rootWithMain } from './lib/root-main.mjs'

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c])
const li = (items) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`

const STYLE = `
<style>
  #ad-prerender { max-width: 64rem; margin: 0 auto; padding: 4rem 1rem 2rem;
    font-family: ui-sans-serif, system-ui, sans-serif; color: #1e293b; }
  #ad-prerender h1 { font-size: 2.2rem; line-height: 1.12; margin: 0.5rem 0 1rem; }
  #ad-prerender h2 { font-size: 1.4rem; margin: 2.25rem 0 0.75rem; }
  #ad-prerender p, #ad-prerender li { line-height: 1.6; }
  #ad-prerender .ad-eyebrow { text-transform: uppercase; letter-spacing: 0.1em; font-size: 0.72rem; color: #3b82f6; font-weight: 700; margin: 0; }
  .dark #ad-prerender { color: #e2e8f0; }
</style>`

const BLOCKS = {
  directions: () => `<section><h2>Два направления</h2><ul>${AD_DIRECTIONS.map((d) => {
    const t = adLandingById(d.id)
    return `<li><a href="/${esc(t?.slug)}.html">${esc(d.title)}</a>: ${esc(d.text)}</li>`
  }).join('')}</ul></section>`,
  approach: () => `<section><h2>${esc(AD_APPROACH.title.join(' '))}</h2><p>${esc(AD_APPROACH.text)}</p>` +
    `<h3>${esc(AD_APPROACH.traditional.title)}</h3><p>${esc(AD_APPROACH.traditional.sub)}</p>` +
    li([...AD_APPROACH.traditional.steps, `${AD_APPROACH.traditional.result.title}: ${AD_APPROACH.traditional.result.text}`]) +
    `<h3>${esc(AD_APPROACH.integram.title)}</h3><p>${esc(AD_APPROACH.integram.sub)}</p>` +
    li([AD_APPROACH.integram.first, `${AD_APPROACH.integram.demo.value}: ${AD_APPROACH.integram.demo.text}`, ...AD_APPROACH.integram.steps]) +
    `</section>`,
  tasks: () => `<section><h2>${esc(AD_TASKS.title)}</h2><p>${esc(AD_TASKS.text)}</p>` +
    li(AD_TASKS.items.map((t) => `${t.title}: ${t.text}`)) + `</section>`,
  results: () => `<section><h2>${esc(AD_RESULTS.title)}</h2><p>${esc(AD_RESULTS.text)}</p>` +
    AD_RESULTS.cases.map((c) => `<h3>${esc(c.tag)}: ${esc(c.title)}</h3>` + li(c.facts.map((f) => `${f.value} — ${f.text}`))).join('') +
    `</section>`,
  qdm: () => `<section><h2>${esc(AD_QDM.title.join(' '))}</h2>${li(AD_QDM.items.map((q) => q.text))}</section>`,
  faq: () => `<section><h2>Частые вопросы</h2>${AD_FAQ.items.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('')}</section>`,
}

function body(lp) {
  return `
<article id="ad-prerender">
  <header>
    <p class="ad-eyebrow">${esc(lp.kicker)}</p>
    <h1>${esc(lp.h1[0])} ${esc(lp.h1[1])}</h1>
    <p>${esc(lp.lead)}</p>
    ${lp.hooks ? li(lp.hooks) : ''}
    ${li(AD_BADGES.map((b) => (b.nowrap ? `${b.text} ${b.nowrap.replace(/ /g, '\u00a0')}` : b.text)))}
    <p><a href="#lead">Получить демо за 45 минут</a></p>
  </header>
  ${lp.blocks.map((b) => BLOCKS[b]()).join('\n  ')}
  <footer><p><a href="/">На главную</a></p></footer>
</article>${STYLE}`
}

const source = readFileSync(resolve(dist, 'index.html'), 'utf8')
if (source.includes('id="lp-prerender"')) {
  console.error('✗ prerender-ad-landings: dist/index.html уже содержит снапшот главной — запускать ДО prerender-landing.mjs')
  process.exit(1)
}
if (!source.includes(EMPTY_ROOT)) {
  console.error('✗ prerender-ad-landings: <div id="root"></div> не найден в dist/index.html')
  process.exit(1)
}
for (const lp of AD_LANDINGS) {
  const html = source
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(lp.seoTitle)}</title>`)
    .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${esc(lp.metaDescription)}" />`)
    // Один тег robots: дописанный рядом с index, follow противоречил бы ему.
    .replace(/<meta name="robots"[^>]*>/, () => '<meta name="robots" content="noindex, nofollow" />')
    .replace('</head>', () => `    <link rel="canonical" href="${esc(`${AD_SITE}/${lp.slug}.html`)}" />\n  </head>`)
    .replace(EMPTY_ROOT, rootWithMain(body(lp)))
  if (!html.includes('noindex, nofollow')) {
    console.error(`✗ prerender-ad-landings: в dist/index.html нет meta robots — noindex для ${lp.slug} не поставлен`)
    process.exit(1)
  }
  writeFileSync(resolve(dist, `${lp.slug}.html`), html)
}
console.log(`✓ ad landings prerendered → ${AD_LANDINGS.map((l) => `dist/${l.slug}.html`).join(', ')} (noindex)`)
