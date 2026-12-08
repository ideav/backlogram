#!/usr/bin/env node
/**
 * #1134: «до 3 раз» → «в 2–3 раза» в живых объявлениях зондов Б24 (Title, Title2, Text).
 * Ссылки, уточнения и стратегии не трогает; правленое объявление Директ отправляет на модерацию.
 *
 *   DIRECT_TOKEN=… node scripts/direct-b24-retext-1134.mjs [--prefix "Зонд Б24"]   # план
 *   DIRECT_TOKEN=… node scripts/direct-b24-retext-1134.mjs --apply                  # применить
 */
import { pathToFileURL } from 'node:url'
import { postJson } from './lib/direct-api.mjs'

const API = 'https://api.direct.yandex.com/json/v5'
const FIELDS = ['Title', 'Title2', 'Text']

/** Новая формулировка владельца (#1134). */
export function retext(s) {
  return String(s ?? '').replace('Посчитайте платёж. До 3 раз', 'Считаем платёж. В 2–3 раза').replace(/До 3 раз(?![а-яё])/g, 'В 2–3 раза').replace(/до 3 раз(?![а-яё])/g, 'в 2–3 раза')
}

async function raw(token, service, method, params) {
  const { status, text } = await postJson(`${API}/${service}`, {
    headers: { Authorization: `Bearer ${token}`, 'Accept-Language': 'ru', 'Content-Type': 'application/json; charset=utf-8' },
    body: typeof params === 'string' ? params : JSON.stringify({ method, params }),
  })
  if (status !== 200 || /"(error|Errors)"\s*:/.test(text)) throw new Error(`${service}.${method}: ${text.slice(0, 500)}`)
  return text
}
/** Длинные Id — строками, без округления (Node ≥ 21). */
const parseIds = (text) => JSON.parse(text, (k, v, ctx) => (k === 'Id' || k === 'CampaignId') && ctx?.source ? ctx.source : v)

async function main() {
  const token = process.env.DIRECT_TOKEN ?? ''
  if (!token) throw new Error('DIRECT_TOKEN: токен кабинета')
  const apply = process.argv.includes('--apply')
  const pi = process.argv.indexOf('--prefix')
  const prefix = pi > 0 ? process.argv[pi + 1] : 'Зонд Б24'
  const camps = (parseIds(await raw(token, 'campaigns', 'get', { SelectionCriteria: {}, FieldNames: ['Id', 'Name', 'State'] })).result?.Campaigns ?? [])
    .filter(c => c.Name.startsWith(prefix) && c.State !== 'ARCHIVED')
  let changed = 0
  for (const c of camps) {
    const ads = parseIds(await raw(token, 'ads', 'get', { SelectionCriteria: { CampaignIds: [Number(c.Id)] }, FieldNames: ['Id', 'State', 'Status'], TextAdFieldNames: FIELDS })).result?.Ads ?? []
    for (const ad of ads) {
      if (!ad.TextAd || ad.State === 'ARCHIVED') continue
      const upd = {}
      for (const f of FIELDS) if (ad.TextAd[f] && retext(ad.TextAd[f]) !== ad.TextAd[f]) upd[f] = retext(ad.TextAd[f])
      if (!Object.keys(upd).length) continue
      changed++
      console.log(`${c.Name} / ${ad.Id} (${ad.State}):`)
      for (const f of Object.keys(upd)) console.log(`  ${f}: «${ad.TextAd[f]}» → «${upd[f]}»`)
      if (apply) await raw(token, 'ads', 'update', JSON.stringify({ method: 'update', params: { Ads: [{ Id: 0, TextAd: upd }] } }).replace('"Id":0', `"Id":${ad.Id}`))
    }
  }
  console.log(`\nКампаний «${prefix}…»: ${camps.length}, объявлений к правке: ${changed}.${apply ? ' Применено, ушли на модерацию.' : ' План: с --apply уйдёт в Директ.'}`)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.error(e.message); process.exit(1) })
