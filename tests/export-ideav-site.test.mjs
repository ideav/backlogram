import { test } from 'node:test'
import assert from 'node:assert/strict'
import { skipReason } from '../scripts/export-ideav-site.mjs'

test('export-ideav-site: статика проходит', () => {
  for (const p of ['index.html', 'assets/index-a1.js', 'help/x.html', 'og/a.png', 'sitemap.xml', 'llms.txt']) {
    assert.equal(skipReason(p), null, p)
  }
})

test('export-ideav-site: PHP, .htaccess и не-статика отсекаются, как в site-deploy', () => {
  assert.match(skipReason('.htaccess'), /точкой/)
  assert.match(skipReason('efir-mail.php'), /исполняемое/)
  assert.match(skipReason('a.php.html'), /исполняемое/)
  assert.match(skipReason('ai-transform/efir-2026-12-03.ics'), /\.ics/)
  assert.match(skipReason('big.pdf', 26 * 1024 * 1024), /25 МБ/)
})
