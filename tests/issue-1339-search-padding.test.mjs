import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

test('#1339: у текста и крестика очистки есть боковые отступы', () => {
  const ui = readFileSync(new URL('../src/components/SiteSearch.tsx', import.meta.url), 'utf8')
  const classes = ui.match(/<input\b.*?id="site-search-input".*?className="([^"]+)"/s)?.[1] ?? ''
  assert.match(classes, /(?:^|\s)px?-3(?:\s|$)/)
})
