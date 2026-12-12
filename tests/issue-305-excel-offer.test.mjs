import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'


function getHeroSection(source) {
  const match = source.match(/\{\/\* 1\. Hero Section \*\/\}[\s\S]*?<\/section>/)
  assert.ok(match, 'Expected the hero section to exist')
  return match[0]
}



// #827: промо «Загрузите Excel» переехало с главной в раздел «Заменить Excel»:
// его главная кнопка ведёт на /excel-to-app.html, а первый блок описывает,
// что происходит с таблицей.
test('the Excel section leads to the excel-to-app.ru form and explains what happens to the table', async () => {
  const { SITE_SECTIONS } = await import('../src/data/siteSections.mjs')
  const excel = SITE_SECTIONS.find((s) => s.slug === 'zamena-excel')
  // #1157: загрузка Excel — форма на главной excel-to-app.ru.
  assert.equal(excel.cta.href, 'https://excel-to-app.ru/#demo')
  assert.equal(excel.cta.external, true)
  assert.match(excel.cta.text, /Загрузит/)
  assert.equal(excel.blocks[0].h2, 'Что происходит с вашей таблицей')
})
