import { readFileSync, writeFileSync } from 'node:fs'
import { mvp } from '../src/data/mvp.mjs'
import { EMPTY_ROOT, rootWithMain } from './lib/root-main.mjs'

const template = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8')
if (!template.includes(EMPTY_ROOT)) throw new Error('Run prerender-mvp before prerender-landing')
const esc = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
const body = `
<article style="max-width:48rem;margin:auto;padding:6rem 1rem">
  <p>Разработка для стартапов</p>
  <h1>${esc(mvp.heading)}</h1>
  <p>${esc(mvp.lead)}</p>
  <p><strong>${esc(mvp.price)}</strong></p>
  <h2>Что входит в стоимость</h2>
  <ol>${mvp.steps.map(([title, detail]) =>
    `<li><h3>${esc(title)}</h3><p>${esc(detail)}</p></li>`).join('')}</ol>
  <h2>${esc(mvp.formTitle)}</h2>
  <p>${esc(mvp.prompt)}</p>
  <p>${esc(mvp.example)}</p>
</article>`
const html = template
  .replace(/<title>.*?<\/title>/, () => `<title>${esc(mvp.title)}</title>`)
  .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${esc(mvp.lead)}" />`)
  .replace('</head>', '<link rel="canonical" href="https://ideav.ru/mvp.html" />\n</head>')
  .replace(EMPTY_ROOT, rootWithMain(body))
writeFileSync(new URL('../dist/mvp.html', import.meta.url), html)
