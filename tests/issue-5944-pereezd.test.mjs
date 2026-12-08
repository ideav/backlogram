// crm#5944 — лендинг «Переезд с Битрикс24»: калькулятор, данные, sitemap/llms/nav, сборка.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { staticNavLinks } from '../src/data/nav.mjs'
import { COMPLAINTS, FAQ, PEREZD_SEO, PEREZD_TIERS } from '../src/data/pereezd.mjs'
import {
  PLANS, computePereezd, defaultInput, formatRub, summaryText, timesLabel, YEAR_DISCOUNT,
} from '../src/lib/pereezdCalc.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
const read = (p) => readFileSync(resolve(repo, p), 'utf8')
const URL_ = 'https://ideav.ru/pereezd-s-bitrix24.html'

test('страница в sitemap, llms.txt и статической навигации', () => {
  assert.ok(read('public/sitemap.xml').includes(`<loc>${URL_}</loc>`))
  assert.ok(read('public/llms.txt').includes(URL_))
  assert.ok(staticNavLinks().some((l) => l.href === '/pereezd-s-bitrix24.html'))
})

test('prerender вписан в build до prerender-landing; маршрут есть', () => {
  const build = JSON.parse(read('package.json')).scripts.build
  assert.ok(build.indexOf('prerender-pereezd.mjs') > 0)
  assert.ok(build.indexOf('prerender-pereezd.mjs') < build.indexOf('prerender-landing.mjs'))
  assert.ok(read('src/router.tsx').includes("path: 'pereezd-s-bitrix24.html'"))
})

test('title и description в лимитах, H1 и девиз по ТЗ', () => {
  assert.ok(PEREZD_SEO.title.length <= 66, `title ${PEREZD_SEO.title.length}`)
  assert.ok(PEREZD_SEO.description.length <= 158, `description ${PEREZD_SEO.description.length}`)
  assert.equal(PEREZD_SEO.h1, 'Тратите много на Битрикс24? Снизим платёж до 3 раз и добавим нужное')
  assert.equal(PEREZD_SEO.motto, '100% гибкость в 3 раза дешевле')
  assert.match(PEREZD_SEO.mottoNote, /полную стоимость/)
})

test('линейка «Переезд» из решений эпика и согласована с калькулятором', () => {
  assert.deepEqual(PEREZD_TIERS.map((t) => [t.price, t.b24]), [[1650, 2490], [4650, 6990], [9350, 13990], [22650, 33990]])
  for (const t of PEREZD_TIERS) {
    const p = PLANS.find((x) => x.movePrice === t.price)
    assert.equal(p.b24Price, t.b24)
  }
  assert.deepEqual(PLANS.slice(4).map((p) => p.movePrice), [39990, 66990])
})

test('жалоб 8–10, нет утверждения «нельзя перенести в другую воронку»', () => {
  assert.ok(COMPLAINTS.length >= 8 && COMPLAINTS.length <= 10)
  const all = JSON.stringify([COMPLAINTS, FAQ]).toLowerCase()
  assert.ok(!/нельзя перенести/.test(all))
  assert.ok(COMPLAINTS.some((c) => /один клик/.test(c.us) && /стадия и история/.test(c.us)))
  assert.ok(FAQ.length >= 5 && FAQ.length <= 7)
})

test('расчёт: Стандартный по умолчанию', () => {
  const r = computePereezd(defaultInput('standard'))
  assert.equal(r.b24Total, 6990 + 3000)
  assert.equal(r.igTotal, 4650)
  assert.equal(r.saveMonth, 5340)
  assert.equal(r.saveYear, 5340 * 12)
  assert.equal(r.save3y, 5340 * 36)
  assert.ok(Math.abs(r.times - 9990 / 4650) < 1e-9)
})

test('расчёт: Маркет по умолчанию для каждого тарифа', () => {
  assert.deepEqual(PLANS.map((p) => defaultInput(p.id).market), [1000, 3000, 6000, 13600, 24000, 40000])
  for (const p of PLANS) {
    const r = computePereezd(defaultInput(p.id))
    assert.equal(r.igTotal, p.movePrice)
    assert.equal(r.b24Total, p.b24Price + p.market)
  }
})

test('расчёт: год −20% на тариф; настройка, приложения и вайбкод → 0, программирование как есть', () => {
  const r = computePereezd({ plan: 'basic', yearly: true, market: 1000, connectors: 2, apps: 1500, vibe: 500, setup: 7000, dev: 3000 })
  const k = 1 - YEAR_DISCOUNT
  assert.equal(r.b24Total, Math.round(2490 * k) + 1000 + 4000 + 1500 + 500 + 7000 + 3000)
  assert.equal(r.igTotal, Math.round(1650 * k) + 990 + 3000)
  assert.deepEqual(r.igRows.map((x) => x.id), ['tariff', 'market', 'connectors', 'apps', 'setup', 'dev'])
})

test('расчёт: мусорный ввод не ломает, «в 3 раза» достижимо', () => {
  const r = computePereezd({ plan: 'nope', yearly: false, market: 'abc', connectors: -3, apps: 'x', vibe: -1, setup: '1 000,5', dev: '' })
  assert.equal(r.plan.id, 'basic')
  assert.equal(r.b24Rows[1].value, 0)
  assert.equal(r.b24Rows[2].value, 0)
  assert.equal(r.igRows[5].value, 0)
  assert.equal(r.b24Rows[4].value, 1000.5)
  assert.ok(Number.isFinite(r.times))
  const big = computePereezd({ plan: 'standard', yearly: false, market: 3000, connectors: 2, apps: 0, vibe: 0, setup: 21000, dev: 9000 })
  assert.ok(big.times >= 3)
})

test('подписи: нет экономии — честно; итог в тексте заявки', () => {
  assert.equal(timesLabel(1), 'по этим данным экономии нет')
  assert.equal(timesLabel(null), '')
  assert.match(timesLabel(2.15), /в 2,2 раза дешевле/)
  const input = defaultInput('basic')
  const text = summaryText(input, computePereezd(input))
  assert.match(text, /Базовый/)
  assert.ok(text.includes(formatRub(3490)))
})

test('страница шлёт цели Метрики и ведёт на демо', () => {
  const tsx = read('src/pages/PereezdBitrix24.tsx')
  for (const g of ['pereezd_calc', 'pereezd_lead', 'pereezd_demo_open']) assert.ok(tsx.includes(g), g)
  assert.ok(tsx.includes('id="zayavka"'))
  assert.ok(read('src/data/pereezd.mjs').includes("PEREZD_SOURCE = 'pereezd-s-bitrix24'"))
  assert.ok(read('src/data/pereezd.mjs').includes("PEREZD_DEMO_URL = '/bitrix24-demo/'"))
})
