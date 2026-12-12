#!/usr/bin/env node
/**
 * #1157: главная excel-to-app.ru — готовая страница владельца (один HTML со
 * встроенными base64-картинками, ~1,8 МБ). Импорт выносит картинки в файлы
 * `site-excel/public/img/home/<хеш>.<ext>` (кэшируются браузером, HTML ~120 КБ)
 * и кладёт страницу в `site-excel/home/index.html`. Сборку главной из неё
 * делает scripts/prerender-site-excel.mjs (Метрика, canonical, ссылки сайта).
 *
 *   node scripts/import-excel-home.mjs <путь к HTML владельца>
 *
 * Новую версию страницы — тем же вызовом: старые картинки, на которые никто
 * больше не ссылается, удаляются.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const imgDir = resolve(root, 'site-excel/public/img/home')
const outDir = resolve(root, 'site-excel/home')
const src = process.argv[2]
if (!src) {
  console.error('usage: node scripts/import-excel-home.mjs <file.html>')
  process.exit(1)
}

mkdirSync(imgDir, { recursive: true })
mkdirSync(outDir, { recursive: true })
const EXT = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/svg+xml': 'svg', 'image/gif': 'gif' }
const used = new Set()
const html = readFileSync(src, 'utf8').replace(
  /data:(image\/[a-z+]+);base64,([A-Za-z0-9+/=]+)/g,
  (m, mime, b64) => {
    const ext = EXT[mime]
    if (!ext) return m
    const buf = Buffer.from(b64, 'base64')
    const name = `${createHash('sha256').update(buf).digest('hex').slice(0, 12)}.${ext}`
    if (!used.has(name)) writeFileSync(resolve(imgDir, name), buf)
    used.add(name)
    return `/img/home/${name}`
  },
)
for (const f of readdirSync(imgDir)) if (!used.has(f)) rmSync(resolve(imgDir, f))
writeFileSync(resolve(outDir, 'index.html'), html.replace(/\r\n/g, '\n'))
console.log(`✓ site-excel/home/index.html — ${html.length} символов, картинок: ${used.size}`)
