import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { B24 } from '../src/data/b24.mjs'
import { leadSummary } from '../src/data/partners.mjs'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')

test('1127: адрес объявления совпадает с роутером и картой сайта', () => {
  assert.ok(read('src/router.tsx').includes("path: '" + B24.path.slice(1) + "'"))
  assert.ok(read('public/sitemap.xml').includes('https://ideav.ru' + B24.path))
  assert.ok(read('scripts/prerender-partners.mjs').includes('B24.path.slice(1)'))
})

test('1127: публичные ставки и три возражения', () => {
  assert.deepEqual(JSON.stringify(B24).match(/\d+%/g), ['15%', '40%'])
  for (const topic of ['вайбкодинг', 'D7', '/local']) {
    assert.ok(B24.faq.some(([q, a]) => q.includes(topic) && a.length > 50))
  }
})

test('1127: отличаем заявки от общей программы, сохраняем контакты', () => {
  const lead = leadSummary({ bitrix: true, email: 'a@example.org', comment: 'склад' })
  assert.ok(lead.includes(B24.path))
  assert.ok(lead.includes('a@example.org'))
  assert.ok(lead.includes('склад'))
  assert.ok(leadSummary().includes('/partners.html'))
})
