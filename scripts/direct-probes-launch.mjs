#!/usr/bin/env node
/**
 * Запуск зондов (#1108): объявления кампаний «Зонд …» и групп «Зонд …» в
 * кампаниях-донорах — на модерацию, кампании — в показ. Без --launch только
 * перечисляет, что будет отправлено.
 *
 *   DIRECT_TOKEN=… node scripts/direct-probes-launch.mjs            # сверка
 *   DIRECT_TOKEN=… node scripts/direct-probes-launch.mjs --launch   # модерация + resume
 *   DIRECT_TOKEN=… node scripts/direct-probes-launch.mjs --prefix "Зонд Б24" --launch   # только зонды Битрикс24 (#1126)
 *
 * Id объявлений 19-значные: JSON.parse их округляет («Объявление не найдено»,
 * #1017), поэтому Id берутся из сырого ответа строкой и в тело идут без кавычек.
 */
import { pathToFileURL } from 'node:url'

import { postJson } from './lib/direct-api.mjs'
import { B24_PREFIX, PREFIX } from './direct-probes.mjs'

const API = 'https://api.direct.yandex.com/json/v5'
const token = process.env.DIRECT_TOKEN ?? ''
const launch = process.argv.includes('--launch')
const prefixArg = process.argv.indexOf('--prefix') > 0 ? process.argv[process.argv.indexOf('--prefix') + 1] : ''

/**
 * Чьё имя запускаем. Без --prefix — «Зонд …» без «Зонд Б24 …» (#1126): зонды
 * клиентов Битрикс24 запускаются отдельно, `--prefix "Зонд Б24"`.
 */
export function isProbe(name, prefix = prefixArg) {
  return prefix ? name.startsWith(prefix) : name.startsWith(PREFIX) && !name.startsWith(B24_PREFIX)
}

/** Тело запроса с Id как есть: ids — строки цифр, кладутся числами без округления. */
export function rawBody(method, params, ids) {
  return JSON.stringify({ method, params }).replace('"__IDS__"', `[${ids.join(',')}]`)
}

async function raw(service, method, params, ids = []) {
  const body = ids.length ? rawBody(method, params, ids) : JSON.stringify({ method, params })
  const { status, text } = await postJson(`${API}/${service}`, {
    headers: { Authorization: `Bearer ${token}`, 'Accept-Language': 'ru', 'Content-Type': 'application/json; charset=utf-8' },
    body,
  })
  if (status !== 200 || text.includes('"error"')) throw new Error(`${service}.${method}: ${text.slice(0, 400)}`)
  return text
}

/** Пары «Id + поле» из сырого JSON-массива: Id остаётся строкой. */
export function pick(text, field) {
  return [...text.matchAll(new RegExp(`\\{[^{}]*?"Id":(\\d+)[^{}]*?"${field}":"([^"]*)"`, 'g'))].map(m => ({ id: m[1], value: m[2] }))
}

async function main() {
  if (!token) throw new Error('DIRECT_TOKEN: токен кабинета')
  const camps = pick(await raw('campaigns', 'get', { SelectionCriteria: { States: ['OFF', 'SUSPENDED'] }, FieldNames: ['Id', 'Name'] }), 'Name')
  const probeIds = camps.filter(c => isProbe(c.value)).map(c => c.id)
  // Группы-доноры (Г2): группа «Зонд …» в кампании с другим именем.
  const allCamps = pick(await raw('campaigns', 'get', { SelectionCriteria: { States: ['ON'] }, FieldNames: ['Id', 'Name'] }), 'Name')
  const donorGroups = []
  for (let i = 0; i < allCamps.length; i += 10) {
    const text = await raw('adgroups', 'get', { SelectionCriteria: { CampaignIds: '__IDS__' }, FieldNames: ['Id', 'Name'] }, allCamps.slice(i, i + 10).map(c => c.id))
    donorGroups.push(...pick(text, 'Name').filter(g => isProbe(g.value)).map(g => g.id))
  }
  const drafts = []
  for (let i = 0; i < probeIds.length; i += 10) {
    const text = await raw('ads', 'get', { SelectionCriteria: { CampaignIds: '__IDS__', Statuses: ['DRAFT'] }, FieldNames: ['Id', 'Status'] }, probeIds.slice(i, i + 10))
    drafts.push(...pick(text, 'Status').map(a => a.id))
  }
  for (let i = 0; i < donorGroups.length; i += 1000) {
    const text = await raw('ads', 'get', { SelectionCriteria: { AdGroupIds: '__IDS__', Statuses: ['DRAFT'] }, FieldNames: ['Id', 'Status'] }, donorGroups.slice(i, i + 1000))
    drafts.push(...pick(text, 'Status').map(a => a.id))
  }
  console.log(`Зондов остановлено: ${probeIds.length}; групп-доноров: ${donorGroups.length}; объявлений-черновиков: ${drafts.length}`)
  for (const c of camps.filter(c => isProbe(c.value))) console.log(`  ${c.id} ${c.value}`)
  if (!launch) return console.log('Сверка. С --launch объявления уйдут на модерацию, кампании — в показ.')
  for (let i = 0; i < drafts.length; i += 1000) {
    console.log(await raw('ads', 'moderate', { SelectionCriteria: { Ids: '__IDS__' } }, drafts.slice(i, i + 1000)).then(t => `модерация: ${(t.match(/"Id"/g) ?? []).length}`))
  }
  for (let i = 0; i < probeIds.length; i += 1000) {
    console.log(await raw('campaigns', 'resume', { SelectionCriteria: { Ids: '__IDS__' } }, probeIds.slice(i, i + 1000)).then(t => `в показ: ${(t.match(/"Id"/g) ?? []).length}`))
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(error => { console.error(error.message); process.exit(1) })
}
