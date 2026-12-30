import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = path => readFileSync(new URL('../blog-v2/src/' + path, import.meta.url), 'utf8')
const post = slug => read('content/posts/' + slug + '.md')

test('#1289 GEO distinguishes web search from training and cites search requirements', () => {
  const geo = post('prikladnoe-geo-optimizaciya-dlya-generativnyh-sistem')
  assert.doesNotMatch(geo, /обучены на верифицированных|почти гарантированный|новое SEO/)
  assert.match(geo, /help\.openai\.com.*chatgpt-search/)
  assert.match(geo, /developers\.google\.com.*ai-optimization-guide/)
})

test('#1289 subscription comparison gives dated prices and separates monthly billing', () => {
  const article = post('kak-sokratit-rashody-na-bitrix24')
  assert.match(article, /bitrix24\.ru\/prices\/\)/)
  for (const [name, users, monthly] of [['Базовый', 5, 2490], ['Стандартный', 50, 6990], ['Профессиональный', 100, 13990]]) {
    const line = article.split('\n').find(row => row.startsWith('| ' + name + ' |'))
    assert.equal(line.replaceAll(' ', ''), '|' + name + '|до' + users + '|' + monthly + '₽|' + monthly * 12 + '₽|')
  }
})

test('#1289 the short estimate refers to writing a brief', () => {
  assert.match(post('startapy-prihodyat-umirat'), /^description: .*10–20 минут формулируем задачу/m)
})

test('#1289 the first version estimate matches the Excel service', () => {
  for (const slug of [
    'edinaya-operacionnaya-sreda-dlya-biznesa-i-ii-agentov',
    'gartner-obem-ne-cennost-cena-pilota',
    'podklyuchaem-ii-k-baze-po-adresu-agent-ideav-ru-mcp',
  ]) {
    assert.match(post(slug), /^  text: .*45 минут/m)
  }
})
