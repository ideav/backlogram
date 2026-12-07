// issue #1104: в блоге (blog-v2, отдельная Astro-сборка) короткие предлоги и
// союзы висели в конце строки — «(И / это лучшее», «что С / ними». Лендинг
// склеивал их с #627/#753, а блог в тот постпроход не попадал.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { nbspHtml } from '../src/lib/typography.mjs'

const pkg = JSON.parse(readFileSync(new URL('../blog-v2/package.json', import.meta.url), 'utf8'))

test('сборка блога заканчивается проходом типографики', () => {
  const steps = pkg.scripts.build.split('&&').map((s) => s.trim())
  assert.equal(steps.at(-1), 'node scripts/apply-typography.mjs')
  // после pagefind: индекс поиска строится по исходному тексту
  assert.ok(steps.findIndex((s) => s.startsWith('pagefind')) < steps.length - 1)
})

test('скрипт блога берёт те же правила, что и лендинг', () => {
  const src = readFileSync(new URL('../blog-v2/scripts/apply-typography.mjs', import.meta.url), 'utf8')
  assert.match(src, /from '\.\.\/\.\.\/src\/lib\/typography\.mjs'/)
})

test('заголовок из issue: предлог после скобки и союз «с» держатся за слово', () => {
  const html = '<h2 class="t">Стартапы приходят к нам умирать (и это лучшее, что с ними случается)</h2>'
  assert.equal(
    nbspHtml(html),
    '<h2 class="t">Стартапы приходят к&nbsp;нам умирать (и&nbsp;это лучшее, что с&nbsp;ними случается)</h2>',
  )
})

test('разметка статьи не портится: атрибуты, код и JSON-LD как были', () => {
  const html =
    '<a href="/blog/posts/a/" title="в работе">в работе</a>' +
    '<pre><code>if (a) в b</code></pre>' +
    '<script type="application/ld+json">{"headline":"с ними"}</script>'
  assert.equal(
    nbspHtml(html),
    '<a href="/blog/posts/a/" title="в работе">в&nbsp;работе</a>' +
      '<pre><code>if (a) в b</code></pre>' +
      '<script type="application/ld+json">{"headline":"с ними"}</script>',
  )
})
