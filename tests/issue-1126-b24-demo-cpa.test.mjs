// #1126, 08.12: зонды Б24 → демо, оплата только за заявку 500 ₽.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plan, demoHref, strategy, LEAD_GOAL, CPA_RUB } from '../scripts/direct-b24-demo-cpa.mjs'

test('в правку идут демо-зонды и лендинг-«окна», лендинг круглосуточно не трогается', () => {
  const camps = [
    { id: '1', value: 'Зонд Б24 демо цена тарифа поиск круглосуточно' },
    { id: '2', value: 'Зонд Б24 лендинг цена тарифа поиск окна' },
    { id: '3', value: 'Зонд Б24 лендинг цена тарифа поиск круглосуточно' },
    { id: '4', value: 'Зонд табель excel поиск круглосуточно' },
  ]
  const p = plan(camps)
  assert.deepEqual(p.map(x => [x.id, x.newName, x.repoint]), [
    ['1', 'Зонд Б24 демо цена тарифа поиск круглосуточно', false],
    ['2', 'Зонд Б24 демо цена тарифа поиск окна', true],
  ])
})

test('ссылка на демо сохраняет метки и меняет utm_campaign', () => {
  assert.equal(
    demoHref('https://ideav.ru/pereezd-s-bitrix24.html?utm_source=yandex&utm_campaign=probe-lp-price-windows&utm_content={ad_id}'),
    'https://ideav.ru/bitrix24-demo/?utm_source=yandex&utm_campaign=probe-demo-price-windows&utm_content={ad_id}',
  )
})

test('оплата за заявку 500 ₽, сети выключены', () => {
  const s = strategy()
  assert.equal(s.Search.BiddingStrategyType, 'PAY_FOR_CONVERSION')
  assert.equal(s.Search.PayForConversion.GoalId, LEAD_GOAL)
  assert.equal(s.Search.PayForConversion.Cpa, CPA_RUB * 1_000_000)
  assert.equal(CPA_RUB, 500)
  assert.equal(s.Network.BiddingStrategyType, 'SERVING_OFF')
})
