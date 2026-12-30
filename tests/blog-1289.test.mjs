import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = path => readFileSync(new URL('../blog-v2/src/' + path, import.meta.url), 'utf8')
const post = slug => read('content/posts/' + slug + '.md')

test('#1289: dates and primary sources accompany revised guides', () => {
  const geo = post('prikladnoe-geo-optimizaciya-dlya-generativnyh-sistem')
  const crm = post('kak-sokratit-rashody-na-bitrix24')
  for (const text of [geo, crm, post('top-5-self-hosted-alternativ-airtable')]) {
    const published = text.match(/^pubDate: ['"]?([\d-]+)/m)[1]
    const updated = text.match(/^updatedDate: ['"]?([\d-]+)/m)[1]
    assert.ok(updated >= published)
  }
  assert.match(geo, /openai\.com\/policies\//)
  assert.match(geo, /developers\.google\.com\/search\//)
  assert.doesNotMatch(geo, /обучены на верифицированных|гарантированный источник/)
  assert.match(crm, /www\.bitrix24\.ru\/journal\//)
  const rows = [...crm.matchAll(/\| ([\d ]+) ₽ \| ([\d ]+) ₽ \|/g)]
  assert.equal(rows.length, 3)
  for (const [, monthly, annual] of rows) {
    assert.equal(Number(monthly.replaceAll(' ', '')) * 12, Number(annual.replaceAll(' ', '')))
  }
})

test('#1289: project links use the same category name', () => {
  for (const file of ['Header', 'Footer']) {
    assert.match(read('components/' + file + '.astro'), /\/category\/proekty\/[^>]*>Проекты<\/a>/)
  }
})
