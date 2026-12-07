#!/usr/bin/env node
/**
 * Пост-проход типографики по всем страницам блога в blog-v2/dist/.
 *
 * Issue #1104: в карточках и заголовках блога короткие предлоги и союзы
 * оставались в конце строки — «(И / это лучшее», «что С / ними». Лендинг
 * эту проблему решил ещё в #627/#753 (scripts/apply-typography.mjs), но блог
 * собирается отдельно (Astro) и в тот проход не попадал.
 *
 * Правила — тот же модуль src/lib/typography.mjs, что у лендинга, чтобы сайт
 * и блог склеивали одинаково. Модуль plain ESM без зависимостей, поэтому
 * берём его прямо из корня репозитория.
 *
 * Шаг идёт последним, после pagefind: индекс поиска строится по исходному
 * тексту, а склейка меняет только HTML, который видит читатель. Трогаются
 * только текстовые узлы: теги, атрибуты, комментарии, <script>, <style> и
 * <pre>/<code> остаются байт-в-байт (см. nbspHtml).
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { nbspHtml } from '../../src/lib/typography.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const dist = resolve(__dirname, '..', 'dist')

function htmlFiles(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...htmlFiles(full))
    else if (entry.endsWith('.html')) out.push(full)
  }
  return out
}

let changed = 0
let touched = 0
for (const file of htmlFiles(dist)) {
  const before = readFileSync(file, 'utf8')
  const after = nbspHtml(before)
  touched += 1
  if (after !== before) {
    writeFileSync(file, after)
    changed += 1
  }
}

console.log(`✓ blog apply-typography: неразрывные пробелы расставлены в ${changed} из ${touched} страниц dist`)
