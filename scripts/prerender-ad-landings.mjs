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
import { AD_LANDINGS, AD_SITE } from '../src/data/adLandings.mjs'
import { adLandingBody, esc } from './lib/ad-landing-html.mjs'
import { EMPTY_ROOT, rootWithMain } from './lib/root-main.mjs'

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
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
    .replace(EMPTY_ROOT, rootWithMain(adLandingBody(lp)))
  if (!html.includes('noindex, nofollow')) {
    console.error(`✗ prerender-ad-landings: в dist/index.html нет meta robots — noindex для ${lp.slug} не поставлен`)
    process.exit(1)
  }
  writeFileSync(resolve(dist, `${lp.slug}.html`), html)
}
console.log(`✓ ad landings prerendered → ${AD_LANDINGS.map((l) => `dist/${l.slug}.html`).join(', ')} (noindex)`)
