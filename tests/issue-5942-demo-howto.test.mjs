// crm#5942: страница «Как работает демо переезда с Битрикс24» — по шагам, со скриншотами.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const PAGE = 'public/bitrix24-demo/kak-eto-rabotaet.html'
const URL_ = 'https://ideav.ru/bitrix24-demo/kak-eto-rabotaet.html'

test('страница есть, с canonical и описанием', () => {
  const html = read(PAGE)
  assert.match(html, new RegExp(`<link rel="canonical" href="${URL_.replace(/\./g, '\\.')}">`))
  assert.match(html, /<meta name="description" content="[^"]{80,}">/)
  assert.equal((html.match(/<h1>/g) || []).length, 1)
  assert.ok(!html.includes('{{'), 'незаменённый шаблон')
})

test('все скриншоты на месте, у картинок есть размеры и alt', () => {
  const html = read(PAGE)
  const imgs = [...html.matchAll(/<img [^>]*src="kak\/[^>]*>/g)].map((m) => m[0])
  assert.ok(imgs.length >= 10)
  for (const tag of imgs) {
    const src = tag.match(/src="([^"]+)"/)[1]
    assert.ok(existsSync(new URL('../public/bitrix24-demo/' + src, import.meta.url)), src)
    assert.match(tag, /width="\d+" height="\d+"/, src)
    assert.match(tag, /alt="[^"]{10,}"/, src)
  }
})

test('страница говорит, что данные на скриншотах обезличены и не уходят на наш сервер', () => {
  const html = read(PAGE)
  assert.match(html, /заменены вымышленными/)
  assert.match(html, /на наш сервер не попадают/)
  assert.match(html, /webvisor:false/)
})

test('страница в карте сайта и llms.txt, демо ссылается на неё', () => {
  assert.ok(read('public/sitemap.xml').includes(`<loc>${URL_}</loc>`))
  assert.ok(read('public/llms.txt').includes(`](${URL_})`))
  assert.ok(read('public/bitrix24-demo/index.html').includes('href="kak-eto-rabotaet.html"'))
})
