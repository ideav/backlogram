import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const read = path => readFileSync(new URL('../' + path, import.meta.url))
const index = read('integram.io/index.html').toString()

test('На витрине заявки ведут к форме с отдельным согласием', () => {
  assert.equal(index.match(/href="https:\/\/ideav\.ru\/#cta"/g)?.length, 11)
  assert.doesNotMatch(index, /reqModal|_req-form|парсинг|не жалко|снизить расходы|30 минут|третьим лицам/i)
  assert.match(index, /href="https:\/\/app\.integram\.io#reg"/)
  assert.match(index, /href="#order:/)
})

test('При регистрации доступны оферта и политика', () => {
  for (const html of [index, read('integram.io/login.html').toString()]) {
    const form = html.match(/<form class="(?:auth-form _reg|reg)"[\s\S]*?<\/form>/)?.[0]
    assert.ok(form)
    assert.ok(form.includes('href="https://integram.io/OfferOJSC.pdf"'))
    assert.ok(form.includes('href="https://ideav.ru/privacy.html"'))
  }
})

test('Действующая оферта едина, архив сохранён дословно и доступен отдельно', () => {
  assert.match(index, /href="\/OfferOJSC.pdf"[^>]*>\s*Публичная оферта\s*<\/a>/)
  assert.ok(index.includes('href="/OfferOJSC-2024-12-15.pdf"'))
  const current = read('integram.io/OfferOJSC.pdf')
  const archive = read('integram.io/OfferOJSC-2024-12-15.pdf')
  assert.deepEqual(current, read('public/OfferOJSC.pdf'))
  assert.ok(!current.equals(archive))
  assert.equal(createHash('sha256').update(archive).digest('hex'),
    '6d44501e9d4385770e68244a0aa9a6beaf7d1d3ddb78595489440cdd47875cbb')
})
