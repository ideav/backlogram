import { readFileSync, writeFileSync } from 'node:fs'
import { shop } from '../src/data/shop.mjs'
import { EMPTY_ROOT, rootWithMain } from './lib/root-main.mjs'

const template = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8')
if (!template.includes(EMPTY_ROOT)) throw new Error('Run prerender-shop before prerender-landing')
const esc = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
const body = `<article style="max-width:48rem;margin:auto;padding:6rem 1rem">
<h1>${esc(shop.heading)}</h1><p>${esc(shop.lead)}</p>
${shop.plans.map(([name, detail], i) =>
  `<h2>${esc(name)} — ${i ? 'по смете' : esc(shop.price)}</h2><p>${esc(detail)}</p>`).join('')}
<p>${esc(shop.limits)}</p><p><a href="/internet-magazin/perenos.html">Как перенести товары и страницы из 1С-Битрикс</a></p><h2>Обсудить запуск</h2><p>${esc(shop.prompt)}</p></article>`
const html = template
  .replace(/<title>.*?<\/title>/, () => `<title>${esc(shop.title)}</title>`)
  .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${esc(shop.lead)}" />`)
  .replace('</head>', '<link rel="canonical" href="https://ideav.ru/internet-magazin.html" />\n</head>')
  .replace(EMPTY_ROOT, rootWithMain(body))
writeFileSync(new URL('../dist/internet-magazin.html', import.meta.url), html)
