// #1163: на десктопе кнопки «Заменить Excel» / «Автоматизировать бизнес»
// приклеены к низу окна, пока настоящие кнопки карточек ниже экрана; когда те
// показались или ушли вверх — копия уезжает. На мобильных копии нет.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('..', import.meta.url))
const tsx = readFileSync(resolve(repo, 'src/components/HomeRoutes.tsx'), 'utf8')

test('копия кнопок только на десктопе (lg) и фиксирована внизу', () => {
  assert.match(tsx, /const DESKTOP = '\(min-width: 1024px\)'/)
  assert.match(tsx, /hidden lg:block fixed inset-x-0 bottom-0/)
  // JS тоже проверяет десктоп — на мобильных состояние всегда «не показывать».
  assert.match(tsx, /if \(!mq\.matches \|\| !btns\?\.length\) return setBelow\(false\)/)
})

test('показ — только пока кнопки карточек ниже окна', () => {
  assert.match(tsx, /setBelow\(bottom > window\.innerHeight\)/)
  assert.match(tsx, /<StickyRouteButtons shown=\{below\} \/>/)
  // Спрятанная копия не ловит клики и фокус.
  assert.match(tsx, /aria-hidden=\{!shown\}/)
  assert.match(tsx, /tabIndex=\{shown \? undefined : -1\}/)
  assert.match(tsx, /shown \? 'translate-y-0' : 'translate-y-full'/)
})

test('копия ведёт туда же, цель Метрики отличается местом клика', () => {
  assert.match(tsx, /<RouteButton r=\{r\} at="home-routes" className=\{`\$\{BTN\} home-route-btn`\} \/>/)
  assert.match(tsx, /<RouteButton key=\{r\.id\} r=\{r\} at="home-routes-sticky"/)
})
