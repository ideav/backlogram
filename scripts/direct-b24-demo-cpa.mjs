#!/usr/bin/env node
/**
 * Зонды Б24 (#1126) → оплата только за заявку клиента, посадка — демо (решение владельца 08.12):
 *  - стратегия поиска PAY_FOR_CONVERSION: цель pereezd_lead, 500 ₽ за заявку, недельный лимит 1000 ₽
 *    (как у CPA-кампаний «Лендинг …» bl#1069); частая цель за 1 ₽ снимается;
 *  - «Зонд Б24 лендинг … окна» переводятся на /bitrix24-demo/ с демо-текстами своего набора ключей
 *    и переименовываются в «Зонд Б24 демо … окна»;
 *  - «Зонд Б24 лендинг … круглосуточно» не трогаются: они повторили бы демо-зонды, остаются черновиками.
 * Запуск после — `direct-probes-launch.mjs --prefix "Зонд Б24 демо" --launch`.
 *
 *   DIRECT_TOKEN=… node scripts/direct-b24-demo-cpa.mjs           # план
 *   DIRECT_TOKEN=… node scripts/direct-b24-demo-cpa.mjs --apply   # применить
 */
import { pathToFileURL } from 'node:url'
import { postJson } from './lib/direct-api.mjs'
import { readFileSync } from 'node:fs'

export const MATRIX = JSON.parse(readFileSync(new URL('../docs/marketing/direct-probes-b24.json', import.meta.url), 'utf8'))

const API = 'https://api.direct.yandex.com/json/v5'
const MICRO = 1_000_000
export const LEAD_GOAL = 723672939
export const CPA_RUB = 500
export const WEEKLY_RUB = 1000
const token = process.env.DIRECT_TOKEN ?? ''
const apply = process.argv.includes('--apply')

async function raw(service, method, params) {
  const { status, text } = await postJson(`${API}/${service}`, {
    headers: { Authorization: `Bearer ${token}`, 'Accept-Language': 'ru', 'Content-Type': 'application/json; charset=utf-8' },
    body: typeof params === 'string' ? params : JSON.stringify({ method, params }),
  })
  if (status !== 200 || /"error"\s*:/.test(text)) throw new Error(`${service}.${method}: ${text.slice(0, 500)}`)
  return text
}

export function strategy() {
  return {
    Search: { BiddingStrategyType: 'PAY_FOR_CONVERSION', PayForConversion: { Cpa: CPA_RUB * MICRO, GoalId: LEAD_GOAL, WeeklySpendLimit: WEEKLY_RUB * MICRO } },
    Network: { BiddingStrategyType: 'SERVING_OFF' },
  }
}

const ids = (text, field) => [...text.matchAll(new RegExp(`\\{[^{}]*?"Id":(\\d+)[^{}]*?"${field}":"([^"]*)"`, 'g'))].map(m => ({ id: m[1], value: m[2] }))
const kitOf = (name) => Object.entries(MATRIX.kits).find(([, k]) => name.includes(` ${k.title} `))

/** План: какие кампании меняем и как. */
export function plan(camps) {
  const out = []
  for (const c of camps) {
    if (!c.value.startsWith('Зонд Б24 ')) continue
    const isDemo = c.value.startsWith('Зонд Б24 демо ')
    const isWindowLp = c.value.startsWith('Зонд Б24 лендинг ') && c.value.endsWith(' окна')
    if (!isDemo && !isWindowLp) continue
    const kit = kitOf(c.value)
    if (!kit) throw new Error(`не нашёл набор ключей: ${c.value}`)
    out.push({ id: c.id, name: c.value, newName: isWindowLp ? c.value.replace('Зонд Б24 лендинг ', 'Зонд Б24 демо ') : c.value, repoint: isWindowLp, kit })
  }
  return out
}

/** Ссылка объявления на демо: путь и utm_campaign probe-lp-… → probe-demo-…, остальные метки как были. */
export function demoHref(href) {
  const demo = MATRIX.landings.demo
  return href.replace(/^https:\/\/ideav\.ru\/[^?]*/, `${demo.site}${demo.path}`).replace('utm_campaign=probe-lp-', 'utm_campaign=probe-demo-')
}

/** JSON с длинными Id: reviver отдаёт исходный текст числа (Node ≥ 21). */
const parseIds = (text) => JSON.parse(text, (k, v, ctx) => (k === 'Id' || k === 'AdGroupId' || k === 'AdExtensionId') && ctx?.source ? ctx.source : v)
/** Тело с Id-строками → Id числами без округления. */
const bodyWithIds = (method, params) => JSON.stringify({ method, params }).replace(/"(Id|AdExtensionId)":"(\d+)"/g, '"$1":$2')

async function calloutIds(texts) {
  const res = parseIds(await raw('adextensions', 'get', { SelectionCriteria: { Types: ['CALLOUT'], States: ['ON'] }, FieldNames: ['Id'], CalloutFieldNames: ['CalloutText'] }))
  const byText = new Map((res.result?.AdExtensions ?? []).map(x => [x.Callout?.CalloutText, x.Id]))
  return texts.map(t => byText.get(t)).filter(Boolean)
}

async function main() {
  if (!token) throw new Error('DIRECT_TOKEN: токен кабинета')
  const camps = ids(await raw('campaigns', 'get', { SelectionCriteria: { States: ['OFF', 'SUSPENDED'] }, FieldNames: ['Id', 'Name'] }), 'Name')
  const items = plan(camps)
  const callouts = await calloutIds(MATRIX.landings.demo.callouts)
  console.log(`Кампаний к правке: ${items.length}; уточнения демо: ${callouts.join(',')}`)
  for (const it of items) {
    console.log(`\n${it.id} ${it.name}${it.newName !== it.name ? ` → ${it.newName}` : ''}: заявка ${CPA_RUB} ₽, лимит ${WEEKLY_RUB} ₽/нед.`)
    if (apply) {
      await raw('campaigns', 'update', { Campaigns: [{ Id: Number(it.id), Name: it.newName, TextCampaign: {
        BiddingStrategy: strategy(),
        PriorityGoals: { Items: [{ GoalId: LEAD_GOAL, Value: CPA_RUB * MICRO, Operation: 'SET' }] },
      } }] })
      console.log('  стратегия и цель — ок')
    }
    if (!it.repoint) continue
    const ads = parseIds(await raw('ads', 'get', { SelectionCriteria: { CampaignIds: [Number(it.id)] }, FieldNames: ['Id', 'Status'], TextAdFieldNames: ['Title', 'Href'] })).result?.Ads ?? []
    const texts = it.kit[1].ads.demo
    for (const [i, ad] of ads.entries()) {
      const t = texts[i % texts.length]
      const Href = demoHref(ad.TextAd.Href)
      console.log(`  объявление ${ad.Id} (${ad.Status}): «${ad.TextAd.Title}» → «${t.Title}», ${Href.split('&')[0]}…`)
      if (!apply) continue
      const TextAd = { Title: t.Title, ...(t.Title2 ? { Title2: t.Title2 } : {}), Text: t.Text, Href,
        ...(callouts.length ? { CalloutSetting: { AdExtensions: callouts.map(id => ({ AdExtensionId: id, Operation: 'SET' })) } } : {}) }
      await raw('ads', 'update', bodyWithIds('update', { Ads: [{ Id: ad.Id, TextAd }] }))
    }
  }
  if (!apply) console.log('\nПлан. С --apply изменения уйдут в Директ.')
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.error(e.message); process.exit(1) })
