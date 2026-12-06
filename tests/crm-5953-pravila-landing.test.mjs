// crm#5953: правки лендинга /avtomatizaciya-po-vashim-pravilam.html.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { AD_BADGES, AD_FAQ, AD_QDM, AD_RESULTS, adLandingById } from '../src/data/adLandings.mjs'

const tsx = fs.readFileSync(new URL('../src/pages/AdLanding.tsx', import.meta.url), 'utf8')
const pravila = adLandingById('pravila')

test('первый экран: новый лид, без #directions', () => {
  assert.match(pravila.lead, /^Автоматизируем бизнес-процессы, с которыми 1С, Битрикс, amoCRM не справляются/)
  assert.ok(!pravila.lead.endsWith('.'), 'лид без точки в конце')
  assert.ok(!pravila.blocks.includes('directions'))
})

test('бейджи: запатентованное ядро с неразрывным «QDM + ИИ»', () => {
  const core = AD_BADGES.find((b) => b.nowrap === 'QDM + ИИ')
  assert.equal(core?.text, 'Запатентованное ядро')
  const texts = AD_BADGES.map((b) => b.text)
  assert.ok(texts.includes('Ваш бизнес, готовый к будущему'))
  assert.ok(texts.includes('Окупаемость видно в цифрах'))
  assert.ok(!texts.some((t) => /Собственное ядро|Профессиональное внедрение/.test(t)))
  assert.match(tsx, /whitespace-nowrap">\{b\.nowrap\}/)
})

test('картинки открываются в полный размер, плашки «Работает на платформе» нет', () => {
  assert.ok(!tsx.includes('Работает на платформе Интеграм'))
  assert.match(tsx, /function Lightbox/)
  assert.equal(tsx.split('<ZoomLink shot=').length - 1, 2, 'hero + карусель результатов')
})

test('«Посмотреть примеры» ведёт на #results, кнопка карусели — «Примеры»', () => {
  assert.match(tsx, /<a href="#results"[^>]*>\s*<Play size=\{18\} \/> Посмотреть примеры/)
  assert.equal(AD_RESULTS.cta, 'Примеры')
})

test('новые скрины кейсов этикетки и музыкальной платформы', () => {
  const img = (re) => AD_RESULTS.cases.find((c) => re.test(c.title)).image
  assert.equal(img(/этикетки/), '/case-etiketka-planirovanie.webp')
  assert.equal(img(/правообладателям/), '/case-muzyka-vyplaty.webp')
  for (const c of AD_RESULTS.cases) assert.ok(fs.existsSync(new URL(`../public${c.image}`, import.meta.url)), c.image)
})

test('QDM: «запатентованная технология»; FAQ из документа владельца', () => {
  assert.deepEqual(AD_QDM.title, ['Основа решений —', 'запатентованная технология'])
  assert.equal(AD_FAQ.items.length, 12)
  assert.equal(AD_FAQ.items[0].q, 'Что такое Интеграм и чем он отличается от 1С, Битрикс24 и других готовых программ?')
  assert.match(AD_FAQ.items[11].a, /прежде чем вы примете решение о внедрении\.$/)
})
