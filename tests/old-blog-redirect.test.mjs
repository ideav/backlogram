import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { isPublished } from '../blog-v2/src/lib/published.mjs'
import { tagSlug } from '../blog-v2/src/lib/tag-slug.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const POSTS_DIR = join(__dirname, '..', 'blog-v2', 'src', 'content', 'posts')
const HTACCESS = join(__dirname, '..', 'old-blog-redirect', '.htaccess')

/**
 * Regression coverage for https://github.com/ideav/backlogram/issues/373
 *
 * The old blog (blog.ideav.online, HTMLy) is decommissioned in favour of
 * ideav.ru/blog (Astro). `old-blog-redirect/.htaccess` 301s every old URL to
 * the new domain to transfer SEO weight. This test guards the invariants that
 * keep the map correct as content changes:
 *
 *  - every migrated post's old /YYYY/MM/<slug> resolves to an existing
 *    /posts/<slug>/ on the new blog (no 301 -> 404);
 *  - every category/tag the new blog actually serves is covered by the rules,
 *    so taxonomy links keep their weight instead of falling through to home.
 *
 * The redirect simulator mirrors the rule order in the .htaccess. The "serve
 * real file" rule (RewriteCond %{REQUEST_FILENAME} -f) is approximated by an
 * asset-path/extension heuristic — Apache decides it for real, we only assert
 * that asset-looking requests are never turned into redirects.
 */

function extractFrontmatter(source) {
  const m = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  return m ? m[1] : ''
}
function readScalar(fm, key) {
  for (const line of fm.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (m && m[1] === key) return m[2].replace(/^['"]|['"]$/g, '').trim()
  }
  return null
}
function readList(fm, key) {
  const lines = fm.split(/\r?\n/)
  const i = lines.findIndex((l) => l.match(new RegExp(`^${key}:\\s*$`)))
  if (i === -1) return []
  const out = []
  for (let j = i + 1; j < lines.length; j++) {
    const m = lines[j].match(/^\s*-\s*(.*)$/)
    if (!m) break
    out.push(m[1].replace(/^['"]|['"]$/g, '').trim())
  }
  return out
}

const postFiles = readdirSync(POSTS_DIR).filter((f) => f.endsWith('.md'))
const posts = postFiles.map((f) => ({
  slug: f.replace(/\.md$/, ''),
  fm: extractFrontmatter(readFileSync(join(POSTS_DIR, f), 'utf8')),
}))
const published = posts.filter(({ fm }) => isPublished({
  pubDate: readScalar(fm, 'pubDate'),
  draft: readScalar(fm, 'draft'),
}))
const postSlugs = new Set(published.map(({ slug }) => slug))

const htaccess = readFileSync(HTACCESS, 'utf8')
const catRule = htaccess.match(/\^category\/\(([^)]+)\)/)
const tagRule = htaccess.match(/\^tag\/\(([^)]+)\)/)
const htCats = new Set(catRule ? catRule[1].split('|') : [])
const htTags = new Set(tagRule ? tagRule[1].split('|') : [])
const rewriteRules = [...htaccess.matchAll(/^\s*RewriteRule (\S+) (\S+) \[([^\]]+)\]/gm)]
  .filter(([, , target]) => target !== '-') // the conditional asset rule is simulated below
  .map(([, pattern, target, flags]) => ({
    pattern: new RegExp(pattern),
    target,
    redirectFlag: flags.split(',').find((flag) => flag === 'R' || flag.startsWith('R=')),
  }))

// Minimal, order-faithful simulator of the .htaccess.
function isAsset(path) {
  return (
    /^\/(wp-content|themes|content|system|assets|cache)\//.test(path) ||
    /\.(jpe?g|png|gif|webp|svg|ico|css|js|woff2?|ttf|pdf|map)$/.test(path)
  )
}
function redirect(path) {
  const p = path.replace(/^\/+/, '').split('?')[0]
  if (isAsset('/' + p)) return null // served as-is
  for (const { pattern, target, redirectFlag } of rewriteRules) {
    const match = p.match(pattern)
    if (!match) continue
    if (!redirectFlag) return null
    assert.equal(redirectFlag, 'R=301', `/${p} must redirect permanently`)
    return target.replace(/\$(\d)/g, (_, i) => match[i])
  }
}

test('.htaccess exists with the core post + catch-all rules', () => {
  assert.ok(existsSync(HTACCESS), 'old-blog-redirect/.htaccess must exist')
  assert.match(htaccess, /\^\[0-9\]\{4\}\/\[0-9\]\{2\}\/\(\[\^\/\]\+\)\/\?\$ https:\/\/ideav\.ru\/blog\/posts\/\$1\//)
  assert.match(htaccess, /RewriteRule \^ https:\/\/ideav\.ru\/blog\/ \[R=301/)
})

test('every migrated post old URL 301s to an existing /posts/<slug>/ (no 301 -> 404)', () => {
  const offenders = []
  let migrated = 0
  for (const { slug, fm } of posts) {
    const orig = readScalar(fm, 'originalUrl')
    if (!orig || !/blog\.ideav\.online/i.test(orig)) continue
    migrated++
    const path = orig.replace(/^https?:\/\/[^/]+/, '')
    // slug must be preserved 1:1 (this is what makes the generic rule safe)
    if (!new RegExp(`^/\\d{4}/\\d{2}/${slug}/?$`).test(path)) {
      offenders.push(`${slug}: originalUrl path ${path} != /YYYY/MM/${slug}`)
      continue
    }
    const target = redirect(path)
    const expected = `https://ideav.ru/blog/posts/${slug}/`
    if (target !== expected || !postSlugs.has(slug)) {
      offenders.push(`${slug}: ${path} -> ${target} (expected published post ${expected})`)
    }
  }
  assert.ok(migrated >= 40, `expected the migrated post set, saw ${migrated}`)
  assert.equal(offenders.length, 0, offenders.join('\n'))
})

test('category redirects cover exactly the categories the new blog serves', () => {
  const blogCats = new Set(
    published.map((p) => readScalar(p.fm, 'category')).filter(Boolean).map(tagSlug),
  )
  assert.deepEqual(htCats, blogCats)
  for (const category of blogCats) {
    assert.equal(redirect(`/category/${category}`), `https://ideav.ru/blog/category/${category}/`)
  }
})

test('tag redirects cover exactly the tags the new blog serves', () => {
  const blogTags = new Set()
  for (const p of published) for (const t of readList(p.fm, 'tags')) blogTags.add(tagSlug(t))
  assert.deepEqual(htTags, blogTags)
  for (const tag of blogTags) {
    assert.equal(redirect(`/tag/${tag}`), `https://ideav.ru/blog/tag/${tag}/`)
  }
})

test('both old URLs for the retired retail case lead directly to its published replacement', () => {
  const replacement = 'skladskoi-uchet-i-inventarizaciya'
  assert.ok(postSlugs.has(replacement))
  for (const prefix of ['2024/05', 'post']) {
    assert.equal(
      redirect(`/${prefix}/uproshennyi-analog-1c-dlya-riteila`),
      `https://ideav.ru/blog/posts/${replacement}/`,
    )
  }
})

test('the renamed-slug tag points at a tag the new blog actually serves', () => {
  assert.match(htaccess, /\^tag\/yandeks\\\.direkt\/\?\$ https:\/\/ideav\.ru\/blog\/tag\/yandeks-direkt\//)
  assert.ok(htTags.has('yandeks-direkt'), 'yandeks-direkt must be a real new-blog tag')
})

test('representative URLs route as intended', () => {
  const cases = [
    ['/2025/09/predposylki-no-code-konstruktora-integram', 'https://ideav.ru/blog/posts/predposylki-no-code-konstruktora-integram/'],
    ['/post/predposylki-no-code-konstruktora-integram', 'https://ideav.ru/blog/posts/predposylki-no-code-konstruktora-integram/'],
    ['/category/o-platforme', 'https://ideav.ru/blog/category/o-platforme/'],
    ['/tag/yandeks.direkt', 'https://ideav.ru/blog/tag/yandeks-direkt/'],
    ['/tag/integram', 'https://ideav.ru/blog/tag/integram/'],
    ['/feed/rss', 'https://ideav.ru/blog/rss.xml'],
    ['/', 'https://ideav.ru/blog/'],
    ['/category/uncategorized', 'https://ideav.ru/blog/'],
    ['/tag/unknown-tag', 'https://ideav.ru/blog/'],
    ['/archive/2024', 'https://ideav.ru/blog/'],
    ['/category/proekty?page=2', 'https://ideav.ru/blog/category/proekty/'],
  ]
  for (const [url, expected] of cases) {
    assert.equal(redirect(url), expected, `${url} should -> ${expected}`)
  }
})

test('hotlinked assets and admin are never redirected', () => {
  for (const url of [
    '/wp-content/uploads/2024/03/pic.jpg',
    '/themes/quintet/css/style.css',
    '/admin',
    '/login',
    '/robots.txt',
  ]) {
    assert.equal(redirect(url), null, `${url} must be served, not redirected`)
  }
})
