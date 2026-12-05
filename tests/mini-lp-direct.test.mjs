// Кампании «Мини-курс лендинг»: рекламные лендинги бесплатного мини-курса excel-to-app.ru/kurs/lp-*.html,
// кабинет excel-to-app, оплата за подтверждённую запись kurs_mini_ok, ежедневно 7–23 мск.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  AD_LIMITS, AD_TITLES_TOTAL, ADS_PER_GROUP, CALLOUT_LIMIT, PROFILES, SITELINK_LIMITS,
  adsFor, campaignsFor, groupsFor, negativesFor, sitelinksFor,
} from '../scripts/direct-create-cpa-campaign.mjs'
import { hits } from '../scripts/excel-cpa-import-core.mjs'

const P = PROFILES['mini-lp']
const groups = groupsFor(P)
const campaigns = campaignsFor(P)
const site = 'https://excel-to-app.ru'
const norm = k => k.toLowerCase().replace(/ё/g, 'е').split(/\s+/).map(w => w.slice(0, 5)).sort().join(' ')

test('пять лендингов — пять кампаний, посадочная /kurs/lp-<id>.html', () => {
  assert.deepEqual(groups.map(g => g.slug), ['bez-koda', 'vaybkoding', 'nejroset', 'ofis', 'v-it'])
  assert.equal(campaigns.length, 5)
  for (const g of groups) assert.equal(g.path, `/kurs/lp-${g.slug}.html`)
})

test('оплата за kurs_mini_ok, ежедневно 7–23 мск, только поиск', () => {
  assert.equal(P.goalName, 'kurs_mini_ok')
  const hours = Array.from({ length: 24 }, (_, h) => (h >= 7 && h < 23 ? 100 : 0)).join(',')
  for (const c of campaigns) {
    assert.match(c.Name, /^Мини-курс лендинг .+ поиск день$/)
    assert.equal(c.TextCampaign.BiddingStrategy.Search.BiddingStrategyType, 'PAY_FOR_CONVERSION')
    assert.equal(c.TextCampaign.BiddingStrategy.Network.BiddingStrategyType, 'SERVING_OFF')
    assert.deepEqual(c.TimeTargeting.Schedule.Items, [1, 2, 3, 4, 5, 6, 7].map(d => `${d},${hours}`))
  }
})

test('в ссылках нет utm_term: в нём код записи мини-курса', () => {
  for (const g of groups) {
    for (const ad of adsFor(g.utm, site, P, g)) {
      assert.ok(ad.Href.startsWith(`${site}${g.path}?utm_source=yandex&`), ad.Href)
      assert.doesNotMatch(ad.Href, /utm_term/)
    }
    for (const l of sitelinksFor(g.utm, site, P, g)) assert.doesNotMatch(l.Href, /utm_term/)
  }
  // У остальных профилей utm_term на месте.
  const [g] = groupsFor(PROFILES.ad)
  assert.match(adsFor(g.utm, 'https://ideav.ru', PROFILES.ad, g)[0].Href, /utm_term=\{keyword\}/)
})

test('фразы: от 25 на лендинг, без повторов, минус-слова их не режут', () => {
  const all = groups.flatMap(g => g.keywords.map(norm))
  assert.deepEqual(all.filter((k, i) => all.indexOf(k) !== i), [])
  const negatives = negativesFor(P)
  for (const g of groups) {
    assert.ok(g.keywords.length >= 25, `${g.slug}: ${g.keywords.length}`)
    for (const k of g.keywords) {
      assert.ok(k.split(/\s+/).length <= 7, k)
      for (const m of negatives) assert.ok(!hits(k, m), `${g.slug}: «${m}» режет «${k}»`)
    }
  }
})

test('объявления и расширения в лимитах Директа', () => {
  for (const g of groups) {
    const ads = adsFor(g.utm, site, P, g)
    assert.equal(ads.length, ADS_PER_GROUP)
    for (const ad of ads) {
      for (const [field, max] of Object.entries(AD_LIMITS)) assert.ok((ad[field] ?? '').length <= max, `${g.slug}: ${field} «${ad[field]}»`)
      assert.ok(ad.Title.length + ad.Title2.length <= AD_TITLES_TOTAL)
      for (const field of ['Title', 'Text']) assert.doesNotMatch(ad[field], /[^\p{L}\p{N}\s.,:;!?«»"'()\-—–%₽№+/]/u, ad[field])
    }
    const links = sitelinksFor(g.utm, site, P, g)
    for (const l of links) assert.ok(l.Title.length <= SITELINK_LIMITS.Title && l.Description.length <= SITELINK_LIMITS.Description, l.Title)
    assert.ok(links[0].Href.endsWith('#pay-mini'))
  }
  for (const c of P.callouts) assert.ok(c.length <= CALLOUT_LIMIT, c)
})
