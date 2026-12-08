#!/usr/bin/env node
/**
 * Документы эпика ideav/crm#5942 (backlogram #1128, #1129): docs/bitrix24/*.md →
 * public/bitrix24/<slug>.html — статичная страница-документ с печатной вёрсткой.
 * PDF: `node scripts/build-b24-docs.mjs --pdf` (headless Chrome/Edge, --print-to-pdf).
 * Markdown-подмножество: заголовки, абзацы, списки, таблицы, цитаты, **жирный**, *курсив*, `код`, [ссылки](url).
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { nbspHtml } from '../src/lib/typography.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export const DOCS = [
  {
    slug: 'tipovoe-tz',
    short: 'Типовое ТЗ',
    date: '08.12.2026',
    md: 'docs/bitrix24/tipovoe-tz.md',
    title: 'Типовое ТЗ: система, которую в Битрикс24 не сделать',
    description: 'Типовое техническое задание на учётную систему со своими сущностями, связями, правами на поля и миллионами записей. К каждому требованию указано, какое ограничение Битрикс24 оно задевает.',
  },
  {
    slug: 'pochemu-nelzya',
    short: 'Почему нельзя в Битрикс24',
    date: '08.12.2026',
    md: 'docs/bitrix24/pochemu-nelzya-v-bitrix24.md',
    title: 'Почему такое ТЗ не сделать в Битрикс24: разбор',
    description: 'Объёмы, архитектура, безопасность, обновления, ограничения облака и коробки, стоимость доработки. Факты со ссылками на источники и честный разбор возражений.',
  },
]

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

export function inline(s) {
  const codes = []
  let t = esc(s).replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`)
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, txt, href) => {
    const ext = /^https?:/.test(href)
    return `<a href="${href}"${ext ? ' target="_blank" rel="noopener"' : ''}>${txt}</a>`
  })
  t = t.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:])/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`)
}

const slugify = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^0-9a-zа-яё]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60)

export function mdToHtml(md) {
  const lines = md.replace(/\r/g, '').split('\n')
  const out = []
  const toc = []
  let i = 0
  const isBlockStart = (l) => /^(#{1,6}\s|[-*]\s|\d+[.)]\s|>|\|)/.test(l) || /^---+\s*$/.test(l)
  while (i < lines.length) {
    const l = lines[i]
    if (!l.trim()) { i++; continue }
    let m
    if ((m = l.match(/^(#{1,6})\s+(.*)$/))) {
      const lvl = m[1].length, html = inline(m[2]), id = slugify(m[2])
      if (lvl === 2 || lvl === 3) toc.push({ lvl, id, html })
      out.push(`<h${lvl} id="${id}">${html}</h${lvl}>`); i++; continue
    }
    if (/^---+\s*$/.test(l)) { out.push('<hr>'); i++; continue }
    if (l.startsWith('|')) {
      const rows = []
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++])
      const cells = (r) => r.replace(/^\||\|\s*$/g, '').split('|').map((c) => c.trim())
      const hasHead = rows[1] && /^\|?\s*:?-{2,}/.test(rows[1])
      const head = hasHead ? `<thead><tr>${cells(rows[0]).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>` : ''
      const body = rows.slice(hasHead ? 2 : 0).map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')
      out.push(`<div class="tbl"><table>${head}<tbody>${body}</tbody></table></div>`); continue
    }
    if (l.startsWith('>')) {
      const buf = []
      while (i < lines.length && lines[i].startsWith('>')) buf.push(lines[i++].replace(/^>\s?/, ''))
      out.push(`<blockquote>${mdToHtml(buf.join('\n')).html}</blockquote>`); continue
    }
    if (/^\s*([-*]|\d+[.)])\s/.test(l)) {
      const ordered = /^\s*\d/.test(l)
      const items = []
      while (i < lines.length && /^\s*([-*]|\d+[.)])\s/.test(lines[i])) {
        const indent = lines[i].match(/^\s*/)[0].length
        let text = lines[i++].replace(/^\s*([-*]|\d+[.)])\s+/, '')
        while (i < lines.length && lines[i].trim() && !/^\s*([-*]|\d+[.)])\s/.test(lines[i]) && !isBlockStart(lines[i])) text += ' ' + lines[i++].trim()
        items.push({ indent, text })
      }
      const base = items[0].indent
      let html = '', open = false
      for (const it of items) {
        if (it.indent > base) { html += `${open ? '' : '<ul>'}<li>${inline(it.text)}</li>`; open = true }
        else { if (open) { html += '</ul>'; open = false } html += (html ? '</li>' : '') + `<li>${inline(it.text)}` }
      }
      if (open) html += '</ul>'
      const tag = ordered ? 'ol' : 'ul'
      out.push(`<${tag}>${html}</li></${tag}>`); continue
    }
    const buf = [l.trim()]; i++
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) buf.push(lines[i++].trim())
    out.push(`<p>${inline(buf.join(' '))}</p>`)
  }
  return { html: out.join('\n'), toc }
}

const CSS = `
:root{--ground:#F4F6F8;--surface:#fff;--ink:#17202B;--muted:#5B6775;--rule:#DCE2E9;--accent:#B26A15;--wash:#F6E9D6}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--ground);color:var(--ink);font:16px/1.6 "IBM Plex Sans",system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
.bar{display:flex;flex-wrap:wrap;gap:.5rem 1rem;align-items:center;justify-content:space-between;max-width:900px;margin:0 auto;padding:1rem 1.25rem}
.bar a{color:var(--muted);text-decoration:none;font-size:.95rem}.bar a:hover{color:var(--accent)}
.bar .act{display:flex;flex-wrap:wrap;gap:.5rem}
.btn{display:inline-block;padding:.5rem .9rem;border-radius:8px;border:1px solid var(--rule);background:var(--surface);color:var(--ink)!important}
.btn.main{background:var(--accent);border-color:var(--accent);color:#fff!important}
main{max-width:900px;margin:0 auto 3rem;padding:2rem 1.25rem;background:var(--surface);border:1px solid var(--rule);border-radius:12px}
@media(min-width:700px){main{padding:2.5rem 3rem}}@media(max-width:600px){body{font-size:15px}h1{font-size:1.5rem}main{border-radius:0;border-left:0;border-right:0;padding:1.5rem 1rem}th,td{padding:.35rem .4rem}}
h1{font-size:1.9rem;line-height:1.25;margin:0 0 1rem}h2{font-size:1.4rem;margin:2.2rem 0 .8rem;padding-top:.6rem;border-top:1px solid var(--rule)}
h3{font-size:1.12rem;margin:1.6rem 0 .5rem}h4{font-size:1rem;margin:1.2rem 0 .4rem}
a{color:var(--accent)}main,main *{overflow-wrap:anywhere;min-width:0}li{margin:.25rem 0}
.tbl{overflow-x:auto;margin:1rem 0}table{border-collapse:collapse;width:100%;font-size:.92rem}
th,td{border:1px solid var(--rule);padding:.45rem .6rem;text-align:left;vertical-align:top}th{background:var(--ground)}
blockquote{margin:1rem 0;padding:.6rem 1rem;background:var(--wash);border-left:4px solid var(--accent);border-radius:4px}
code{font:.9em "IBM Plex Mono",Consolas,monospace;background:var(--ground);padding:0 .25em;border-radius:3px}
nav.toc{margin:1rem 0 2rem;padding:1rem 1.25rem;background:var(--ground);border-radius:8px;font-size:.95rem}
nav.toc ol{margin:.4rem 0 0;padding:0;list-style:none}nav.toc .l3{margin-left:1.2rem;font-size:.92em}
.foot{max-width:900px;margin:0 auto 3rem;padding:0 1.25rem;color:var(--muted);font-size:.9rem}
@media print{body{background:#fff;font-size:11pt}.bar,.foot .act,nav.toc{display:none}main{border:0;padding:0;margin:0;max-width:none}
h2{break-after:avoid}h3{break-after:avoid}tr,blockquote{break-inside:avoid}a{color:var(--ink)}@page{margin:16mm 14mm}}
`

const METRIKA = `<script>(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};m[i].l=1*new Date();for(var j=0;j<document.scripts.length;j++){if(document.scripts[j].src===r){return;}}k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})(window,document,'script','https://mc.yandex.ru/metrika/tag.js?id=108758829','ym');ym(108758829,'init',{ssr:true,webvisor:false,clickmap:true,trackLinks:true,accurateTrackBounce:true});</script><noscript><div><img src="https://mc.yandex.ru/watch/108758829" style="position:absolute;left:-9999px" alt=""></div></noscript>`

const LABELS = ['Объёмы', 'Архитектура', 'Безопасность', 'Обновления', 'Ограничения', 'Стоимость']

function page(doc, body, toc, other) {
  const url = `https://ideav.ru/bitrix24/${doc.slug}.html`
  const tocHtml = toc.length > 3
    ? `<nav class="toc"><strong>Содержание</strong><ol>${toc.map((t) => `<li class="l${t.lvl}"><a href="#${t.id}">${t.html.replace(/<a [^>]*>|<\/a>/g, '')}</a></li>`).join('')}</ol></nav>`
    : ''
  const firstH1 = body.indexOf('</h1>')
  const main = firstH1 > 0 ? body.slice(0, firstH1 + 5) + tocHtml + body.slice(firstH1 + 5) : tocHtml + body
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(doc.title)} | Интеграм</title>
<meta name="description" content="${esc(doc.description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article"><meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(doc.title)}"><meta property="og:description" content="${esc(doc.description)}">
<meta property="og:image" content="https://ideav.ru/og/sravnenie-s-bitrix-amocrm.png">
<style>${CSS}</style>
</head>
<body>
<div class="bar"><a href="/pereezd-s-bitrix24.html">← Переезд с Битрикс24</a>
<span class="act"><a class="btn" href="/bitrix24/${doc.slug}.pdf" download>Скачать PDF</a><a class="btn" href="/bitrix24/${other.slug}.html">${esc(other.short)}</a><a class="btn main" href="/pereezd-s-bitrix24.html#zayavka">Обсудить проект</a></span></div>
<main>
${main}
</main>
<div class="foot"><p>Документ подготовлен командой Интеграма, ${doc.date}. Ссылки на источники указаны в тексте; цены и лимиты Битрикс24 — на дату подготовки.</p>
<p class="act"><a href="/bitrix24-demo/">Демо переезда с Битрикс24</a> · <a href="/bitrix24/${other.slug}.html">${esc(other.title)}</a> · <a href="/pereezd-s-bitrix24.html">Калькулятор экономии</a></p></div>
${METRIKA}
</body>
</html>
`
}

const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
]

export function build({ pdf = false } = {}) {
  const parsed = DOCS.map((d) => ({ d, ...mdToHtml(readFileSync(resolve(root, d.md), 'utf8')) }))
  const why = parsed.find((p) => p.d.slug === 'pochemu-nelzya')
  for (const { d, html, toc } of parsed) {
    let body = html.replace(/href="(?:\.\/)?tipovoe-tz\.md/g, 'href="/bitrix24/tipovoe-tz.html')
      .replace(/href="(?:\.\/)?pochemu-nelzya-v-bitrix24\.md/g, 'href="/bitrix24/pochemu-nelzya.html')
    if (d.slug === 'tipovoe-tz') {
      // Метки [Объёмы] и т.п. ведут на раздел разбора с тем же названием.
      body = body.replace(new RegExp(`\\[(${LABELS.join('|')})\\]`, 'g'), (all, label) => {
        const sec = why.toc.find((t) => t.lvl === 2 && t.html.includes(label))
        return sec ? `<a class="lbl" href="/bitrix24/pochemu-nelzya.html#${sec.id}">[${label}]</a>` : all
      })
    }
    const other = DOCS.find((x) => x !== d)
    const out = resolve(root, 'public/bitrix24', `${d.slug}.html`)
    writeFileSync(out, nbspHtml(page(d, body, toc, other)))
    console.log('written', out)
    if (pdf) {
      const exe = BROWSERS.find((b) => existsSync(b))
      if (!exe) throw new Error('нет Chrome/Edge для PDF')
      const target = resolve(root, 'public/bitrix24', `${d.slug}.pdf`)
      execFileSync(exe, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${target}`, pathToFileURL(out).href], { stdio: 'ignore' })
      console.log('written', target)
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) build({ pdf: process.argv.includes('--pdf') })
