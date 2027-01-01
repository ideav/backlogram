// #1308: индексируем опубликованный текст, а не меню и метаданные JavaScript.
import { parse } from 'parse5'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readPosts } from '../../blog-v2/src/lib/posts-meta.mjs'
import { HELP_ARTICLES } from '../../src/data/helpCenter.mjs'
import { CATALOG, CATALOG_URL } from '../../src/data/partners.mjs'
import { staticNavLinks } from '../../src/data/nav.mjs'

const SITE = 'https://ideav.ru'
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const attr = (n, key) => n.attrs?.find((a) => a.name === key)?.value
function walk(n, fn) { fn(n); for (const c of n.childNodes ?? []) walk(c, fn) }
function text(n) {
  if (['script', 'style', 'nav', 'footer', 'noscript', 'template', 'svg'].includes(n.tagName) || attr(n, 'aria-hidden') === 'true' || attr(n, 'hidden') !== undefined) return ''
  if (n.nodeName === '#text') return n.value
  return (n.childNodes ?? []).map(text).join(' ')
}

export function htmlDocument(html, fallback) {
  const tree = parse(html)
  let canonical, title, main, bodyNode, robots = ''
  walk(tree, (n) => {
    if (n.tagName === 'link' && attr(n, 'rel') === 'canonical') canonical = attr(n, 'href')
    if (n.tagName === 'meta' && attr(n, 'name')?.toLowerCase() === 'robots') robots = attr(n, 'content') ?? ''
    if (n.tagName === 'title') title = text(n)
    if (n.tagName === 'main' && !main) main = n
    if (n.tagName === 'body') bodyNode = n
  })
  if (/\bnoindex\b/i.test(robots)) return null
  const url = new URL(canonical ?? fallback, SITE)
  if (url.origin !== SITE) return null
  url.search = ''; url.hash = ''
  let heading
  walk(main ?? bodyNode, (n) => { if (n.tagName === 'h1' && !heading) heading = text(n) })
  if (!main && !heading) return null
  const body = clean(text(main ?? bodyNode))
  if (!body) return null
  return { url: url.pathname, title: clean(heading || title), tags: [clean(title)].filter(Boolean), body }
}

export function chunks(body, size = 1800, overlap = 180) {
  const out = []
  let start = 0
  while (start < body.length) {
    let end = Math.min(start + size, body.length)
    if (end < body.length) {
      const space = body.lastIndexOf(' ', end)
      if (space > start + size / 2) end = space
    }
    out.push(body.slice(start, end).trim())
    if (end === body.length) break
    start = end - overlap
    const space = body.indexOf(' ', start)
    if (space >= 0 && space < end) start = space + 1
  }
  return out
}

function files(dir, suffix, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((f) => {
    const rel = prefix + f.name
    return f.isDirectory() ? files(join(dir, f.name), suffix, rel + '/') : f.name.endsWith(suffix) ? [rel] : []
  }).sort()
}

// #1329: сохраняем только публичный текст карточки и адрес из портала решений.
export function solutionDocuments(rows) {
  return rows.flatMap((row) => {
    if (![1, '1', true].includes(row.Опубликовано)) return []
    const slug = clean(row.Адрес)
    const title = clean(row.Решение)
    const body = [row.Кратко, row.Боль, row['Что умеет'], row['Как переезжаем']]
      .map(clean).filter(Boolean).join(' ') || title
    if (!title) return []
    if (/^[a-z0-9][a-z0-9-]{0,60}$/.test(slug)) return [{ url: '/solutions/' + slug, title, body }]
    if (!/^[1-9]\d*$/.test(row.id)) return []
    return [{ url: '/solutions/catalog#/s/' + row.id, title, body }]
  })
}

export function collectDocuments(root, dist = join(root, 'dist'), { posts = readPosts(), help = HELP_ARTICLES } = {}) {
  const pages = new Map()
  for (const file of files(dist, '.html')) {
    const doc = htmlDocument(readFileSync(join(dist, file), 'utf8'), '/' + file)
    if (!doc || pages.has(doc.url)) continue
    if (/^\/excel-to-app(?:\.html)?\/?$/.test(doc.url)) continue // #1157: редирект на другой сайт.
    // Приёмы справки индексируются отдельно с точным якорем и готовыми векторами.
    if (/^\/help\//.test(doc.url)) continue
    pages.set(doc.url, doc)
  }
  for (const { slug } of posts) {
    const raw = readFileSync(join(root, 'blog-v2/src/content/posts', slug + '.md'), 'utf8')
    const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)
    const canonical = /^canonical:\s*["']?(.*?)["']?\s*$/m.exec(fm?.[1] ?? '')?.[1]
    if (canonical && new URL(canonical, SITE).origin !== SITE) continue
    const title = /^title:\s*["']?(.*?)["']?\s*$/m.exec(fm?.[1] ?? '')?.[1] ?? slug
    const body = clean(raw.slice(fm?.[0].length ?? 0).replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, ' ').replace(/[#*`|]/g, ' '))
    const url = '/blog/posts/' + slug + '/'
    pages.set(url, { url, title, body })
  }
  const extraFile = join(root, 'src/data/siteSearchExtra.json')
  if (existsSync(extraFile)) for (const doc of JSON.parse(readFileSync(extraFile, 'utf8'))) {
    if (!pages.has(doc.url)) pages.set(doc.url, doc)
  }
  const catalog = new URL(CATALOG_URL).pathname
  if ([...pages.keys()].some((url) => url.startsWith('/solutions/'))) {
    pages.set(catalog, { url: catalog, title: 'Каталог решений', body: CATALOG.p })
  }
  const docs = []
  const links = staticNavLinks()
  for (const doc of [...pages.values()].sort((a, b) => a.url.localeCompare(b.url))) {
    const tags = [...(doc.tags ?? []), ...links.filter((a) => a.href === doc.url).map((a) => a.name)]
    chunks(doc.body).forEach((summary, i) => docs.push({ id: `${doc.url}:${i}`, url: doc.url, title: doc.title, tags, summary }))
  }
  for (const a of help) docs.push({ ...a, url: `/help/${a.sectionId}.html#${a.id}` })
  return docs
}
