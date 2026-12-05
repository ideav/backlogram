// Кампании «Лендинг» (рекламные лендинги bl#1062 и bl#1068): по кампании на страницу,
// только поиск по будням днём, оплата за конверсии 150 ₽ по цели ad_lp_cta.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  AD_LIMITS, AD_TITLES_TOTAL, ADS_PER_GROUP, CALLOUT_LIMIT, PROFILES, SITELINK_LIMITS,
  adsFor, campaignsFor, groupsFor, negativesFor, sitelinksFor,
} from '../scripts/direct-create-cpa-campaign.mjs'
import { hits } from '../scripts/excel-cpa-import-core.mjs'
import { AD_GOAL, AD_LANDINGS } from '../src/data/adLandings.mjs'

const P = PROFILES.ad
const groups = groupsFor(P)
const campaigns = campaignsFor(P)
const site = 'https://ideav.ru'
// Словоформы Директ склеивает: сравниваем по набору основ (первые 5 букв слова).
const norm = k => k.toLowerCase().replace(/ё/g, 'е').split(/\s+/).map(w => w.slice(0, 5)).sort().join(' ')

test('кампания на каждый рекламный лендинг, посадочная — его страница', () => {
  assert.deepEqual(groups.map(g => g.slug), AD_LANDINGS.map(l => l.id))
  assert.equal(campaigns.length, AD_LANDINGS.length)
  for (const l of AD_LANDINGS) {
    const g = groups.find(x => x.slug === l.id)
    assert.equal(g.path, `/${l.slug}.html`)
    assert.equal(g.utm, `lp-${l.id}`)
  }
})

test('поиск, ежедневно 7–23 мск, оплата за ad_lp_cta 150 ₽, лимит 1000 ₽ в неделю', () => {
  assert.equal(P.goalName, AD_GOAL)
  assert.equal(P.cpaRub, 150)
  assert.equal(P.weeklyRub, 1000)
  for (const c of campaigns) {
    assert.match(c.Name, /^Лендинг .+ поиск день$/)
    assert.equal(c.TextCampaign.BiddingStrategy.Network.BiddingStrategyType, 'SERVING_OFF')
    assert.equal(c.TextCampaign.BiddingStrategy.Search.BiddingStrategyType, 'PAY_FOR_CONVERSION')
    assert.equal(c.TimeZone, 'Europe/Moscow')
    const hours = Array.from({ length: 24 }, (_, h) => (h >= 7 && h < 23 ? 100 : 0)).join(',')
    assert.deepEqual(c.TimeTargeting.Schedule.Items, [1, 2, 3, 4, 5, 6, 7].map(d => `${d},${hours}`))
  }
})

test('много фраз длинного хвоста: от 30 на лендинг, до 7 слов', () => {
  for (const g of groups) {
    assert.ok(g.keywords.length >= 30 && g.keywords.length <= 200, `${g.slug}: ${g.keywords.length}`)
    for (const k of g.keywords) {
      const n = k.split(/\s+/).length
      assert.ok(n >= 2 && n <= 7, `${g.slug}: «${k}»`)
      assert.match(k, /^[a-zа-яё0-9 ]+$/, `${g.slug}: «${k}»`)
    }
  }
})

test('фраза живёт в одной группе и не повторяет «Решения» и «Фокус»', () => {
  const all = groups.flatMap(g => g.keywords.map(norm))
  const dup = all.filter((k, i) => all.indexOf(k) !== i)
  assert.deepEqual(dup, [], 'повтор фразы между лендингами')
  const other = new Set(['solutions', 'focus'].flatMap(p => groupsFor(PROFILES[p]).flatMap(g => g.keywords.map(norm))))
  for (const g of groups) for (const k of g.keywords) assert.ok(!other.has(norm(k)), `${g.slug}: «${k}» уже в другой кампании`)
})

test('минус-слова не режут свои фразы', () => {
  const negatives = negativesFor(P)
  for (const g of groups) for (const k of g.keywords) for (const m of negatives) assert.ok(!hits(k, m), `${g.slug}: «${m}» режет «${k}»`)
})

test('объявления: 3 на группу, в лимитах Директа, ссылка с UTM на свой лендинг', () => {
  for (const g of groups) {
    const ads = adsFor(g.utm, site, P, g)
    assert.equal(ads.length, ADS_PER_GROUP, g.slug)
    assert.equal(new Set(ads.map(a => a.Title)).size, ads.length)
    for (const ad of ads) {
      for (const [field, max] of Object.entries(AD_LIMITS)) assert.ok((ad[field] ?? '').length <= max, `${g.slug}: ${field} «${ad[field]}»`)
      assert.ok(ad.Title.length + ad.Title2.length <= AD_TITLES_TOTAL)
      for (const field of ['Title', 'Text']) {
        assert.doesNotMatch(ad[field], /[^\p{L}\p{N}\s.,:;!?«»"'()\-—–%₽№+/]/u, `${g.slug}: ${ad[field]}`)
        assert.ok(ad[field].split(/\s+/).every(w => w.length <= 23))
      }
      assert.ok(ad.Href.startsWith(`${site}${g.path}?utm_source=yandex&`), ad.Href)
      assert.match(ad.Href, new RegExp(`utm_campaign=lp-${g.slug}&`))
    }
  }
})

test('быстрые ссылки и уточнения в лимитах, заявка ведёт на #lead своего лендинга', () => {
  for (const g of groups) {
    const links = sitelinksFor(g.utm, site, P, g)
    assert.ok(links.reduce((n, l) => n + l.Title.length, 0) <= SITELINK_LIMITS.TitlesTotal)
    for (const l of links) assert.ok(l.Title.length <= SITELINK_LIMITS.Title && l.Description.length <= SITELINK_LIMITS.Description, l.Title)
    const lead = links.find(l => l.Title === 'Оставить заявку').Href
    assert.ok(lead.startsWith(`${site}${g.path}?utm_source`) && lead.endsWith('#lead'), lead)
  }
  for (const c of P.callouts) assert.ok(c.length <= CALLOUT_LIMIT, c)
})
