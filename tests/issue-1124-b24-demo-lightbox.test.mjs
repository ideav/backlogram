// #1124: скриншоты на /bitrix24-demo/kak-eto-rabotaet.html открываются в полном размере
// на самой странице (диалог), а не переходом по ссылке на файл.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const html = readFileSync(new URL('../public/bitrix24-demo/kak-eto-rabotaet.html', import.meta.url), 'utf8')

test('каждый скриншот остаётся ссылкой на свой файл (работа без JS)', () => {
  const links = [...html.matchAll(/<a href="(kak\/[^"]+)"><img src="([^"]+)"/g)]
  assert.equal(links.length, 10)
  for (const [, href, src] of links) assert.equal(href, src)
})

test('на странице есть диалог просмотра и перехват клика по скриншоту', () => {
  assert.match(html, /<dialog class="lb" id="lb"/)
  assert.match(html, /querySelectorAll\('figure a\[href\^="kak\/"\]'\)/)
  assert.match(html, /e\.preventDefault\(\);\s*show\(i\);\s*lb\.showModal\(\)/)
})

test('листание стрелками и закрытие', () => {
  assert.match(html, /ArrowLeft/)
  assert.match(html, /ArrowRight/)
  assert.match(html, /class="x" aria-label="Закрыть"/)
})
