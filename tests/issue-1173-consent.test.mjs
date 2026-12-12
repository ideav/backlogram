// Issue #1173: с 01.09.2025 (156-ФЗ, ч. 1 ст. 9 152-ФЗ) согласие на обработку
// персональных данных оформляется ОТДЕЛЬНО от иных документов. Раньше текст
// согласия был разделом 11 политики, а галочки форм вели на /privacy.html.
// Теперь согласие — свой документ /soglasie.html, галочки ведут на него.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, mkdirSync, cpSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(resolve(repo, p), 'utf8')

const FORMS = [
  'src/components/LeadForm.tsx',
  'src/pages/Quiz.tsx',
  'src/pages/ExcelToApp.tsx',
  'src/pages/ExcelConstructor.tsx',
  'src/pages/CatalogMatching.tsx',
  'src/pages/UseCaseLanding.tsx',
  'src/pages/AdeptPath.tsx',
  'src/pages/Partners.tsx',
  'src/pages/ErpSistema.tsx',
]

test('галочки форм ideav.ru ведут на отдельный документ согласия', () => {
  for (const file of FORMS) {
    const src = read(file)
    assert.match(src, /href="\/soglasie\.html"[^>]*>согласие на обработку персональных данных<\/a>/, file)
    assert.doesNotMatch(src, /Я даю согласие на\{' '\}\s*<a\s+href="\/privacy\.html"/, file)
  }
})

test('галочки форм excel-to-app.ru ведут на отдельный документ согласия', () => {
  assert.match(read('site-excel/src/content.ts'), /CONSENT_URL = 'https:\/\/ideav\.ru\/soglasie\.html'/)
  for (const file of ['site-excel/src/Landing.tsx', 'site-excel/src/pages/TplPage.tsx']) {
    const src = read(file)
    assert.match(src, /href=\{CONSENT_URL\}/, file)
    assert.doesNotMatch(src, /на условиях\{' '\}/, file)
  }
})

test('политика и соглашение не содержат текста согласия', () => {
  const privacy = read('src/data/privacy.mjs')
  assert.doesNotMatch(privacy, /своей волей и в своём интересе/)
  assert.match(privacy, /soglasie\.html/)
  assert.doesNotMatch(read('src/data/terms.mjs'), /выражает свое согласие/)
})

test('маршрут и редирект /soglasie', () => {
  const router = read('src/router.tsx')
  assert.match(router, /path: 'soglasie\.html', element: <Privacy doc="consent" \/>/)
  const htaccess = read('public/.htaccess')
  const redirect = htaccess.search(/^\s*RewriteRule\s+\^soglasie\/\?\$\s+\/soglasie\.html\s+\[R=301,L\]/m)
  assert.notEqual(redirect, -1)
  assert.ok(redirect < htaccess.search(/^\s*RewriteRule \^ index\.php/m), 'редирект выше front controller')
  assert.match(read('public/sitemap.xml'), /<loc>https:\/\/ideav\.ru\/soglasie\.html<\/loc>/)
})

test('пререндер пишет dist/soglasie.html с текстом согласия', () => {
  const work = mkdtempSync(resolve(tmpdir(), 'consent-prerender-'))
  mkdirSync(resolve(work, 'dist'), { recursive: true })
  cpSync(resolve(repo, 'scripts/lib/root-main.mjs'), resolve(work, 'scripts/lib/root-main.mjs'))
  cpSync(resolve(repo, 'scripts/prerender-privacy.mjs'), resolve(work, 'scripts/prerender-privacy.mjs'))
  cpSync(resolve(repo, 'src/data'), resolve(work, 'src/data'), { recursive: true })
  writeFileSync(
    resolve(work, 'dist/index.html'),
    '<!doctype html><html><head><title>x</title><meta name="description" content="x"><meta name="keywords" content="x"></head><body><div id="root"></div></body></html>',
  )
  execFileSync('node', ['scripts/prerender-privacy.mjs'], { cwd: work })
  const out = readFileSync(resolve(work, 'dist/soglasie.html'), 'utf8')
  assert.match(out, /<h1[^>]*>Согласие на обработку персональных данных<\/h1>/)
  assert.match(out, /<link rel="canonical" href="https:\/\/ideav\.ru\/soglasie\.html" \/>/)
  assert.match(out, /АО «Интеграм»/)
  assert.match(out, /ИНН 9716002710/)
  assert.match(out, /Отзыв согласия/)
  assert.match(out, /href="\/privacy\.html"/)
  const title = out.match(/<title>([\s\S]*?)<\/title>/)[1]
  assert.ok(title.length <= 60, `title ${title.length}`)
  const desc = out.match(/<meta name="description" content="([\s\S]*?)"/)[1]
  assert.ok(desc.length <= 158, `description ${desc.length}`)
  // Политика по-прежнему пишется, контакты нумеруются за последним разделом.
  const privacy = readFileSync(resolve(work, 'dist/privacy.html'), 'utf8')
  assert.match(privacy, /<h2 id="kontakty">14\. Контакты оператора<\/h2>/)
})
