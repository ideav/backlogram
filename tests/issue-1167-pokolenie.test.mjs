// #1167: настоящее имя заказчика кейса «управление компанией» убрано
// с excel-to-app.ru — вместо него «Поколение».
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('#1167: на сайте excel-to-app.ru нет настоящего имени заказчика', () => {
  for (const file of ['site-excel/src/content.ts', 'site-excel/README.md']) {
    assert.doesNotMatch(read(file), /спортзан|sportzan/i, file)
  }
})

test('#1167: кейс управления компанией подписан «Поколение»', () => {
  const content = read('site-excel/src/content.ts')
  const block = content.slice(content.indexOf("slug: 'upravlenie-kompaniej'"))
  assert.match(block, /client: 'Поколение'/)
  assert.match(block, /кейс «Поколения»/)
})
