#!/usr/bin/env node
/**
 * Отчёт по зондам Директа (#1108): какие двери в показы открылись и держатся.
 * Только чтение. Кампании — все, чьё имя начинается с «Зонд» (и группы-доноры
 * с тем же префиксом — по utm в Метрике, здесь их не видно).
 *
 *   DIRECT_TOKEN=… node scripts/direct-probes-report.mjs --cabinet excel-to-app [--days 7]
 *   DIRECT_TOKEN=… node scripts/direct-probes-report.mjs --cabinet ideav-ru --prefix "Зонд Б24"  *     --matrix docs/marketing/direct-probes-b24.json      # зонды клиентов Битрикс24 (#1126): их цели
 *
 * Вердикт по дням с показами из последних N: «стабильно» — показы были в ≥5/7
 * дней (масштабировать: копия с другим набором ключей или лимитом), «пробы» —
 * 1–4 дня (ждать), «новый» — показов нет, но зонду меньше 5 дней (модерация,
 * разгон), «мёртвый» — ни одного показа за 5+ дней (остановить). Сегодня входит в окно.
 */
import { pathToFileURL } from 'node:url'

import { call, report } from './lib/direct-api.mjs'
import { MATRIX } from './direct-probes.mjs'
import { isProbe } from './direct-probes-launch.mjs'

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : fallback
}

/** Строки TSV отчёта → по кампании: дни с показами, суммы, конверсии по целям. */
export function summarize(tsv, goals, days, allNames = [], startDates = {}, today = new Date().toISOString().slice(0, 10), prefix = '') {
  const [head, ...rows] = tsv.trim().split('\n').map(line => line.split('\t'))
  const col = name => head.indexOf(name)
  const num = v => (v === '--' || v === undefined ? 0 : Number(v))
  const byName = new Map()
  // Кампаний без показов в отчёте нет вовсе — их имена приходят из campaigns.get.
  for (const name of allNames) byName.set(name, { name, days: new Set(), impressions: 0, clicks: 0, cost: 0, conv: Object.fromEntries(goals.map(g => [g.name, 0])) })
  for (const r of rows) {
    const name = r[col('CampaignName')]
    if (!name || !isProbe(name, prefix)) continue
    const s = byName.get(name) ?? { name, days: new Set(), impressions: 0, clicks: 0, cost: 0, conv: {} }
    const shown = num(r[col('Impressions')])
    if (shown > 0) s.days.add(r[col('Date')])
    s.impressions += shown
    s.clicks += num(r[col('Clicks')])
    s.cost += num(r[col('Cost')])
    for (const g of goals) s.conv[g.name] = (s.conv[g.name] ?? 0) + num(r[col(`Conversions_${g.id}_AUTO`)])
    byName.set(name, s)
  }
  return [...byName.values()].map(s => ({
    ...s,
    shownDays: s.days.size,
    verdict: s.days.size === 0 ? (ageDays(startDates[s.name], today) < 5 ? 'новый' : 'мёртвый') : s.days.size >= Math.ceil(days * 5 / 7) ? 'стабильно' : 'пробы',
  })).sort((a, b) => b.shownDays - a.shownDays || b.clicks - a.clicks)
}

/** Дней от старта кампании до сегодня; без даты — считаем старым. */
function ageDays(start, today) {
  return start ? (Date.parse(today) - Date.parse(start)) / 864e5 : Infinity
}

export function table(items, goals, days) {
  const lines = [
    `| Зонд | Дней с показами из ${days} | Показы | Клики | ₽ | ${goals.map(g => g.name).join(' | ')} | Вердикт |`,
    `|---|---|---|---|---|${goals.map(() => '---|').join('')}---|`,
  ]
  for (const s of items) {
    lines.push(`| ${s.name} | ${s.shownDays} | ${s.impressions} | ${s.clicks} | ${s.cost.toFixed(0)} | ${goals.map(g => s.conv[g.name]).join(' | ')} | ${s.verdict} |`)
  }
  return lines.join('\n')
}

/** Цели всех посадок кабинета (у цели без id в матрице — env GOAL_<ИМЯ>), без повторов. */
export function cabinetGoals(cabinet, matrix = MATRIX, env = process.env) {
  return Object.values(matrix.landings).filter(l => l.cabinet === cabinet)
    .flatMap(l => l.goals.map(g => ({ ...g, id: Number(g.id || env[`GOAL_${g.name.toUpperCase()}`] || 0) })))
    .filter((g, i, all) => g.id && all.findIndex(x => x.id === g.id) === i)
}

/** Окно отчёта: последние days дней, сегодня включительно. */
export function dateRange(days, to = new Date()) {
  const from = new Date(to.getTime() - (days - 1) * 864e5)
  return { DateFrom: from.toISOString().slice(0, 10), DateTo: to.toISOString().slice(0, 10) }
}

/**
 * Зонды кабинета со статистикой за days дней: сводка summarize плюс Id и State
 * кампании (ротации нужно знать, что уже остановлено и что останавливать).
 */
export async function collectProbes({ cabinet, days, prefix = '', token }) {
  const goals = cabinetGoals(cabinet)
  const tsv = await report({
    SelectionCriteria: dateRange(days),
    Goals: goals.map(g => g.id),
    AttributionModels: ['AUTO'],
    FieldNames: ['Date', 'CampaignName', 'Impressions', 'Clicks', 'Cost', 'Conversions'],
    ReportName: `probes-${cabinet}-${days}-${Date.now()}`,
    ReportType: 'CUSTOM_REPORT',
    DateRangeType: 'CUSTOM_DATE',
    Format: 'TSV',
    IncludeVAT: 'YES',
  }, token)
  const camps = await call('campaigns', 'get', { SelectionCriteria: { States: ['ON', 'SUSPENDED', 'OFF'] }, FieldNames: ['Id', 'Name', 'State', 'StartDate'] }, token)
  const probes = (camps?.Campaigns ?? []).filter(c => isProbe(c.Name, prefix))
  const meta = new Map(probes.map(c => [c.Name, c]))
  const items = summarize(tsv, goals, days, probes.map(c => c.Name), Object.fromEntries(probes.map(c => [c.Name, c.StartDate])), undefined, prefix)
    .map(s => ({ ...s, id: meta.get(s.name)?.Id, state: meta.get(s.name)?.State, startDate: meta.get(s.name)?.StartDate }))
  return { goals, items }
}

async function main() {
  const cabinet = arg('cabinet', 'excel-to-app')
  const days = Number(arg('days', 7))
  const token = process.env.DIRECT_TOKEN
  if (!token) throw new Error('DIRECT_TOKEN: токен кабинета ' + cabinet)
  const { goals, items } = await collectProbes({ cabinet, days, prefix: arg('prefix', ''), token })
  console.log(items.length ? table(items, goals, days) : `Зондов с показами или без в отчёте нет (кабинет ${cabinet}).`)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(error => { console.error(error.message); process.exit(1) })
}
