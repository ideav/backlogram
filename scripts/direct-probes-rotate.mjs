#!/usr/bin/env node
/**
 * Ротация зондов Директа (#1153, продолжение #1108). Раз в неделю: что делать
 * с каждым зондом и какие эксперименты завести взамен.
 *
 * Идея — статья «16000 кликов и 333 конверсии за 2500 ₽»: дешёвые показы
 * находятся экспериментом, а не угадываются. Каждый зонд — одна дверь
 * (посадка × набор ключей × слот). Открылась — пробуем соседние двери;
 * не открылась за 5 дней — закрываем и пробуем другую или ту же новой
 * кампанией (новым Директ даёт пробные показы). Запросы, после которых
 * живые люди делали действие, — новые ключи для следующих зондов.
 *
 *   DIRECT_TOKEN=… node scripts/direct-probes-rotate.mjs --cabinet excel-to-app          # план
 *   … --journal                # план дописать в docs/marketing/direct-probes-journal.md
 *   … --harvest                # находки (запросы с действиями) — набором в матрицу
 *   … --apply                  # новые зонды создать остановленными, объявления — черновики
 *   … --stop                   # остановить зонды из плана «стоп» (владелец, под `!`)
 *   … --max-new 6 --max-gen 3 --days 7 --prefix "Зонд Б24" --matrix docs/marketing/direct-probes-b24.json
 *
 * Включение новых — как раньше, direct-probes-launch.mjs --launch (владелец).
 */
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { call, report } from './lib/direct-api.mjs'
import { MATRIX, probeName } from './direct-probes.mjs'
import { collectProbes, dateRange } from './direct-probes-report.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : fallback
}
const flag = name => process.argv.includes(`--${name}`)
/** Дата по Москве, ГГГГ-ММ-ДД: прогон в ночь по UTC иначе подписан вчерашним числом. */
export const mskDate = (date = new Date()) => date.toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' })

/** Ячейки посадок кабинета: «посадка/набор/слот» и имя первой кампании ячейки. */
export function cellsOf(cabinet, matrix = MATRIX) {
  const cells = []
  for (const [l, landing] of Object.entries(matrix.landings)) {
    if (landing.cabinet !== cabinet) continue
    for (const [k, kit] of Object.entries(matrix.kits)) {
      if (kit.landings && !kit.landings.includes(l)) continue
      for (const [s, slot] of Object.entries(matrix.slots)) {
        cells.push({ key: `${l}/${k}/${s}`, landing: l, kit: k, slot: s, base: probeName(landing, kit, slot) })
      }
    }
  }
  return cells
}

/** Ячейка и поколение по имени кампании: «… #2» — второе поколение. */
export function cellOf(name, cells) {
  for (const c of cells) {
    if (name === c.base) return { ...c, generation: 1 }
    const tail = name.startsWith(`${c.base} #`) ? name.slice(c.base.length + 2) : ''
    if (/^\d+$/.test(tail)) return { ...c, generation: Number(tail) }
  }
  return null
}

/**
 * Решение по зонду: grow — дверь открыта (заявка или показы ≥5/7 с действиями),
 * stop — мёртвый или частое действие дороже frequentCap, wait — ждать, off — уже стоит.
 */
export function judge(item, landing, { frequentCap = 15 } = {}) {
  const final = landing.goals.at(-1)
  const leads = item.conv?.[final.name] ?? 0
  const actions = landing.goals.slice(0, -1).reduce((n, g) => n + (item.conv?.[g.name] ?? 0), 0)
  const facts = { leads, actions }
  if (item.state && item.state !== 'ON') return { ...facts, action: 'off', why: 'уже остановлен' }
  if (leads > 0) return { ...facts, action: 'grow', why: `заявок ${leads}` }
  if (item.verdict === 'мёртвый') return { ...facts, action: 'stop', why: 'без показов 5+ дней' }
  if (item.cost > frequentCap && (!actions || item.cost / actions > frequentCap)) {
    return { ...facts, action: 'stop', why: `действие ${actions ? `${(item.cost / actions).toFixed(0)} ₽` : 'ни одного'} при расходе ${item.cost.toFixed(0)} ₽` }
  }
  if (item.verdict === 'стабильно' && actions > 0) return { ...facts, action: 'grow', why: `показы ${item.shownDays} дн., действий ${actions}` }
  if (item.verdict === 'стабильно') return { ...facts, action: 'wait', why: `показы есть, действий нет (кликов ${item.clicks})` }
  return { ...facts, action: 'wait', why: item.verdict }
}

/**
 * План недели. Очередь новых зондов, по убыванию надежды:
 * 1) соседи открытых дверей — тот же набор в другом слоте, другой набор в том же;
 * 2) ячейки, которых ещё не пробовали (находки — первыми);
 * 3) мёртвые — той же ячейкой новой кампанией, не дальше поколения maxGen.
 * Создаётся не больше maxNew за прогон, остальное ждёт следующей недели.
 */
export function planRotation(items, cabinet, { matrix = MATRIX, maxNew = 6, maxGen = 3, frequentCap = 15 } = {}) {
  const cells = cellsOf(cabinet, matrix)
  const latest = new Map()
  const rows = items.map(item => {
    const cell = cellOf(item.name, cells)
    if (cell) latest.set(cell.key, Math.max(latest.get(cell.key) ?? 0, cell.generation))
    return { ...item, cell, ...(cell ? judge(item, matrix.landings[cell.landing], { frequentCap }) : { action: 'skip', why: 'вне матрицы' }) }
  })
  const queue = []
  const push = (cell, generation, why) => {
    if (!queue.some(q => q.cell.key === cell.key)) queue.push({ cell, generation, why, name: nameOf(cell, generation, matrix) })
  }
  for (const r of rows.filter(r => r.action === 'grow')) {
    for (const c of cells) {
      if (latest.has(c.key) || c.landing !== r.cell.landing) continue
      if ((c.kit === r.cell.kit) !== (c.slot === r.cell.slot)) push(c, 1, `сосед «${r.name}»: ${r.why}`)
    }
  }
  const isFind = c => Boolean(matrix.kits[c.kit].landings)
  for (const c of [...cells].sort((a, b) => isFind(b) - isFind(a))) {
    if (!latest.has(c.key)) push(c, 1, isFind(c) ? 'находки: запросы с действиями' : 'ещё не пробовали')
  }
  for (const r of rows.filter(r => r.action === 'stop' && r.verdict === 'мёртвый')) {
    const generation = r.cell.generation + 1
    if (r.cell.generation === latest.get(r.cell.key) && generation <= maxGen) push(r.cell, generation, `новой кампанией вместо «${r.name}»`)
  }
  return { rows, create: queue.slice(0, maxNew), waiting: queue.slice(maxNew) }
}

function nameOf(cell, generation, matrix) {
  return probeName(matrix.landings[cell.landing], matrix.kits[cell.kit], matrix.slots[cell.slot], generation)
}

/** Запрос → фраза Директа: только буквы, цифры, дефис; не длиннее 7 слов. */
export function toPhrase(query) {
  const phrase = String(query ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim()
  return phrase && phrase.split(' ').length <= 7 ? phrase : ''
}

/**
 * Находки: поисковые запросы зондов, после которых были действия (любая цель).
 * Уже известные фразы матрицы пропускаются. По каждой — посадка, куда она привела.
 */
export function harvest(tsv, goals, cellByName, known = new Set()) {
  const [head, ...rows] = tsv.trim().split('\n').map(line => line.split('\t'))
  const col = name => head.indexOf(name)
  const num = v => (v === '--' || v === undefined ? 0 : Number(v))
  const found = new Map()
  for (const r of rows) {
    const cell = cellByName.get(r[col('CampaignName')])
    const phrase = toPhrase(r[col('Query')])
    if (!cell || !phrase || known.has(phrase)) continue
    const key = `${cell.landing}\t${phrase}`
    const s = found.get(key) ?? { landing: cell.landing, phrase, clicks: 0, actions: 0 }
    s.clicks += num(r[col('Clicks')])
    for (const g of goals) s.actions += num(r[col(`Conversions_${g.id}_AUTO`)])
    found.set(key, s)
  }
  return [...found.values()].filter(s => s.actions > 0).sort((a, b) => b.actions - a.actions || b.clicks - a.clicks)
}

/** Все фразы матрицы — чтобы находки не повторяли уже заведённое. */
export function knownPhrases(matrix = MATRIX) {
  return new Set(Object.values(matrix.kits).flatMap(kit => kit.keywords.map(toPhrase)))
}

/**
 * Находки → новый набор матрицы на каждую посадку: «находки ДД.ММ», только для
 * своей посадки (`landings`). Новый набор = новые ячейки, их ротация заведёт первыми.
 */
export function addFinds(matrix, finds, date = new Date(), limit = 50) {
  const stamp = mskDate(date)
  const added = []
  for (const landing of new Set(finds.map(f => f.landing))) {
    const keywords = finds.filter(f => f.landing === landing).slice(0, limit).map(f => f.phrase)
    const key = `finds-${landing}-${stamp.replaceAll('-', '')}`
    if (matrix.kits[key]) continue
    matrix.kits[key] = {
      title: `находки ${stamp.slice(8, 10)}.${stamp.slice(5, 7)}`,
      about: `Запросы зондов, после которых живые люди делали действие (ротация #1153, ${stamp}).`,
      landings: [landing],
      keywords,
    }
    added.push(key)
  }
  return added
}

const ACTION = { grow: 'растёт → соседи', stop: 'стоп', wait: 'ждать', off: 'стоит', skip: '—' }

/** План в markdown: таблица решений, что завести, находки. Для консоли и журнала. */
export function render({ cabinet, days, plan, finds, added = [], date = new Date() }) {
  const out = [`## ${mskDate(date)} · ${cabinet} · ${days} дн.`, '',
    '| Зонд | Дней с показами | Показы | Клики | ₽ | Действия | Заявки | Решение | Почему |', '|---|---|---|---|---|---|---|---|---|']
  for (const r of plan.rows) {
    out.push(`| ${r.name} | ${r.shownDays} | ${r.impressions} | ${r.clicks} | ${r.cost.toFixed(0)} | ${r.actions ?? '—'} | ${r.leads ?? '—'} | ${ACTION[r.action]} | ${r.why} |`)
  }
  out.push('', `**Завести (${plan.create.length}):**`, ...plan.create.map(q => `- ${q.name} — ${q.why}`))
  if (plan.waiting.length) out.push(`- …ещё ${plan.waiting.length} в очереди на следующие недели`)
  out.push('', `**Находки (${finds.length}):** ${finds.slice(0, 20).map(f => `${f.phrase} (${f.actions}/${f.clicks})`).join(', ') || 'нет'}`)
  if (added.length) out.push(`В матрицу добавлены наборы: ${added.join(', ')}`)
  return out.join('\n') + '\n'
}

function matrixFile() {
  return path.resolve(arg('matrix') ?? process.env.PROBES_MATRIX ?? path.join(ROOT, 'docs/marketing/direct-probes.json'))
}

async function fetchFinds({ cabinet, days, goals, items, token }) {
  const cells = cellsOf(cabinet)
  const cellByName = new Map(items.map(i => [i.name, cellOf(i.name, cells)]).filter(([, c]) => c))
  if (!cellByName.size) return []
  const tsv = await report({
    SelectionCriteria: { ...dateRange(days), Filter: [{ Field: 'Clicks', Operator: 'GREATER_THAN', Values: ['0'] }] },
    Goals: goals.map(g => g.id),
    AttributionModels: ['AUTO'],
    FieldNames: ['CampaignName', 'Query', 'Clicks', 'Conversions'],
    ReportName: `probes-queries-${cabinet}-${days}-${Date.now()}`,
    ReportType: 'SEARCH_QUERY_PERFORMANCE_REPORT',
    DateRangeType: 'CUSTOM_DATE',
    Format: 'TSV',
    IncludeVAT: 'YES',
  }, token)
  return harvest(tsv, goals, cellByName, knownPhrases())
}

async function main() {
  const cabinet = arg('cabinet', 'excel-to-app')
  const days = Number(arg('days', 7))
  const token = process.env.DIRECT_TOKEN
  if (!token) throw new Error('DIRECT_TOKEN: токен кабинета ' + cabinet)
  if (!Object.values(MATRIX.landings).some(l => l.cabinet === cabinet)) throw new Error(`в матрице ${matrixFile()} нет посадок кабинета ${cabinet}`)

  const { goals, items } = await collectProbes({ cabinet, days, prefix: arg('prefix', ''), token })
  const finds = await fetchFinds({ cabinet, days, goals, items, token })
  let added = []
  if (flag('harvest') && finds.length) {
    added = addFinds(MATRIX, finds)
    const file = JSON.parse(readFileSync(matrixFile(), 'utf8'))
    for (const key of added) file.kits[key] = MATRIX.kits[key]
    if (added.length) writeFileSync(matrixFile(), JSON.stringify(file, null, 2) + '\n')
  }
  const plan = planRotation(items, cabinet, { maxNew: Number(arg('max-new', 6)), maxGen: Number(arg('max-gen', 3)) })
  const md = render({ cabinet, days, plan, finds, added })
  console.log(md)
  if (flag('journal')) {
    const journal = path.join(ROOT, 'docs/marketing/direct-probes-journal.md')
    if (!existsSync(journal)) writeFileSync(journal, '# Журнал ротации зондов Директа (#1153)\n\nПишет `scripts/direct-probes-rotate.mjs --journal`, раз в неделю по кабинету.\n')
    appendFileSync(journal, '\n' + md)
  }

  const stops = plan.rows.filter(r => r.action === 'stop' && r.id)
  if (flag('stop') && stops.length) {
    await call('campaigns', 'suspend', { SelectionCriteria: { Ids: stops.map(r => r.id) } }, token)
    console.log(`Остановлено: ${stops.length}`)
  }
  if (flag('apply')) {
    for (const q of plan.create) {
      console.log(`\n>>> ${q.name}`)
      const r = spawnSync(process.execPath, [path.join(__dirname, 'direct-probes.mjs'), '--matrix', matrixFile(),
        '--landing', q.cell.landing, '--kit', q.cell.kit, '--slot', q.cell.slot, '--generation', String(q.generation), '--apply'], { stdio: 'inherit' })
      if (r.status !== 0) throw new Error(`не создан: ${q.name}`)
    }
    console.log('\nНовые зонды остановлены, объявления — черновики. Включение — direct-probes-launch.mjs --launch.')
  } else if (!flag('stop')) {
    console.log('План. --apply заведёт новые черновиками, --stop остановит «стоп», --harvest добавит находки в матрицу, --journal запишет журнал.')
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(error => { console.error(error.message); process.exit(1) })
}
