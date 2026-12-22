import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('..', import.meta.url))
const tsx = readFileSync(resolve(repo, 'src/components/HomeRoutes.tsx'), 'utf8')

test('кнопки остаются в карточках без копий у края окна', () => {
  assert.match(tsx, /<article\b[^]*<RouteButton r=\{r\} \/>\s*<\/article>/)
  assert.doesNotMatch(tsx, /data-sticky-routes|home-routes-sticky|\bfixed\b/)
})
