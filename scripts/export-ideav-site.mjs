#!/usr/bin/env node
// Переносит собранный dist корня ideav.ru в каталог site/ клона ideav/ideav-site —
// тем же путём, что у подрядчика: мерж в ideav-site → кнопка «Выложить» на
// https://ideav.ru/site-deploy.php (crm#6215). Правила отбора — как в
// site-deploy (crm deploy/site-deploy/app/lib.php): PHP, .htaccess и прочие
// файлы с точкой, а также расширения вне списка статики туда не кладутся.
// PHP-формы и .htaccess корня выкладываются по-прежнему отдельно (ssh).
//
// Использование: node scripts/export-ideav-site.mjs <dist> <клон ideav-site>
// Каталог site/ зеркалируется: файлы, которых нет в dist, удаляются.
import { readdirSync, statSync, mkdirSync, copyFileSync, rmSync, existsSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const ALLOWED_EXT = new Set([
  'html', 'htm', 'css', 'js', 'mjs', 'map', 'json', 'xml', 'txt', 'md',
  'svg', 'png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'ico', 'bmp',
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'pdf', 'webmanifest',
  'mp4', 'webm', 'mp3', 'ogg', 'wav', 'csv', 'xlsx', 'docx', 'pptx', 'zip',
  'pf_fragment', 'pf_index', 'pf_meta', 'pagefind',
])
const EXEC_PARTS = new Set(['php', 'php3', 'php4', 'php5', 'php7', 'php8', 'phtml',
  'phar', 'pht', 'phps', 'cgi', 'pl', 'py', 'sh', 'shtml', 'shtm', 'asp', 'aspx', 'jsp'])
const MAX_FILE = 25 * 1024 * 1024

export function skipReason(rel, size = 0) {
  if (size > MAX_FILE) return 'больше 25 МБ'
  if (!/^[A-Za-z0-9._~@+-]+(\/[A-Za-z0-9._~@+-]+)*$/.test(rel)) return 'недопустимые символы'
  for (const p of rel.split('/')) {
    if (p.startsWith('.')) return 'имя с точкой'
    if (p.toLowerCase().split('.').slice(1).some((x) => EXEC_PARTS.has(x))) return 'исполняемое'
  }
  const name = rel.split('/').pop()
  const dot = name.lastIndexOf('.')
  const ext = dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
  if (!ALLOWED_EXT.has(ext)) return `расширение .${ext || '(нет)'}`
  return null
}

function walk(dir, root = dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) walk(p, root, out)
    else out.push(relative(root, p).split(sep).join('/'))
  }
  return out
}

function main() {
  const [dist, repo] = process.argv.slice(2)
  if (!dist || !repo) {
    console.error('использование: node scripts/export-ideav-site.mjs <dist> <клон ideav-site>')
    process.exit(1)
  }
  if (!existsSync(join(dist, 'index.html'))) { console.error(`не похоже на dist: ${dist}`); process.exit(1) }
  if (!existsSync(join(repo, 'README.md'))) { console.error(`не похоже на клон ideav-site: ${repo}`); process.exit(1) }
  const site = join(repo, 'site')
  rmSync(site, { recursive: true, force: true })
  const skipped = []
  let copied = 0
  for (const rel of walk(dist)) {
    const why = skipReason(rel, statSync(join(dist, rel)).size)
    if (why) { skipped.push(`${rel} — ${why}`); continue }
    const to = join(site, rel)
    mkdirSync(join(to, '..'), { recursive: true })
    copyFileSync(join(dist, rel), to)
    copied++
  }
  console.log(`✓ export-ideav-site: ${copied} файлов в ${site}; пропущено ${skipped.length}`)
  for (const s of skipped) console.log(`  пропущен ${s}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
