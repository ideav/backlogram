/**
 * #1180: светлый хедер ideav.ru и кнопки карточек «Сколько стоит» на excel-to-app.ru.
 * Поведение формы и бэкенда — e2e в excel-landing-confirm.test.mjs.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

test('хедер ideav.ru — сплошной белый фон, без полупрозрачной серой полосы', () => {
  const header = read('src/components/Header.tsx')
  const cls = /<header className="([^"]+)"/.exec(header)?.[1] ?? ''
  assert.match(cls, /(^|\s)bg-white(\s|$)/)
  assert.doesNotMatch(cls, /bg-white\/\d+/)
})

test('пререндер находит обе кнопки карточек в HTML владельца', () => {
  const owner = read('site-excel/home/index.html')
  const prerender = read('scripts/prerender-site-excel.mjs')
  const regexes = [...prerender.matchAll(/^\s*re: (\/<a class="btn .*\/),$/gm)].map(([, src]) => {
    const body = src.slice(1, -1)
    return new RegExp(body)
  })
  assert.equal(regexes.length, 2)
  for (const re of regexes) assert.match(owner, re)
  assert.match(prerender, /data-plan="app"/)
  assert.match(prerender, /data-plan="team"/)
})

test('форма главной переключается на заявку пакета (kind=buy) по data-plan', () => {
  const order = read('site-excel/src/home-order.tsx')
  assert.match(order, /kind="buy"/)
  assert.match(order, /getAttribute\('data-plan'\)/)
  const php = read('site-excel/public/order.php')
  assert.match(php, /'buy'\s*=> 'Заявка на покупку/)
})
