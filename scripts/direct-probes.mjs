#!/usr/bin/env node
/**
 * Зонды Директа (#1108): много маленьких кампаний, каждая проверяет одну дверь
 * в показы — посадка × набор ключей × площадка-расписание. Матрица и тексты —
 * docs/marketing/direct-probes.json, план и критерии — direct-experiments-1108.md.
 *
 * Оплата — за конверсии по нескольким целям (как «Шаблоны», которые дают
 * ~0,3 ₽ за клик): частое действие живого человека стоит 1 ₽, заявка — 150 ₽.
 * Клики бесплатны; Директ получает частые конверсии, набирает историю и
 * пускает кампанию в свои пробные показы.
 *
 *   DIRECT_TOKEN=… node scripts/direct-probes.mjs --landing tabel            # сухой прогон
 *   DIRECT_TOKEN=… node scripts/direct-probes.mjs --landing tabel --apply    # создать остановленными
 *   … --kit junk,brands --slot search-gaps                                   # часть матрицы
 *   … --landing tabel --retarget --apply      # Г4: сети на скачавших шаблон
 *   … --landing lp --donor 712345678 --apply  # Г2: группа в обученную кампанию
 *   … --kit junk --slot search-all --generation 2 --apply   # та же ячейка новой кампанией «… #2» (#1153)
 *
 * Кампании создаются остановленными, объявления — черновиками; на модерацию
 * и в показ их отправляет владелец (ad-launch по именам с префиксом «Зонд»).
 * Занятые имена пропускаются: повторный --apply досоздаёт только недостающее.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { call as apiCall } from './lib/direct-api.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
/**
 * Матрица: по умолчанию direct-probes.json; другая — `--matrix <файл>` или
 * PROBES_MATRIX (#1126: direct-probes-b24.json). У каждой посадки запоминается
 * её ключ в матрице (`landing.key`): по нему набор ключей может нести свои тексты.
 */
function matrixFile() {
  const i = process.argv.indexOf('--matrix')
  return path.resolve(i > 0 ? process.argv[i + 1] : process.env.PROBES_MATRIX ?? path.resolve(__dirname, '../docs/marketing/direct-probes.json'))
}
export const MATRIX = JSON.parse(readFileSync(matrixFile(), 'utf8'))
for (const [key, landing] of Object.entries(MATRIX.landings)) landing.key = key

const MICRO = 1_000_000
const REGION_RUSSIA = 225
export const PREFIX = 'Зонд'
/** Зонды для клиентов Битрикс24 (#1126): отдельный префикс, чтобы запускать и разбирать их отдельно. */
export const B24_PREFIX = 'Зонд Б24'
export const AD_LIMITS = { Title: 56, Title2: 30, Text: 81, TitlesTotal: 56 }

function arg(name) {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : undefined
}
const list = (value, all) => (value ? value.split(',').map(s => s.trim()) : Object.keys(all))

/**
 * Расписание Директа: строка на каждый из семи дней, «день,час0,…,час23», 100 — показ.
 * «Окна» (gaps) — часы, когда у конкурентов кончился дневной бюджет или они
 * сами выключены: будни 0–8 и 21–24, выходные целиком.
 */
export function scheduleRows(slot) {
  return [1, 2, 3, 4, 5, 6, 7].map(day => {
    const hours = Array.from({ length: 24 }, (_, h) => {
      if (slot.gaps) return day >= 6 || h < 8 || h >= 21 ? 100 : 0
      const [from, to] = slot.hours
      return slot.days.includes(day) && h >= from && h < to ? 100 : 0
    })
    return [day, ...hours].join(',')
  })
}

/** Цели посадки с id: у цели без id (ещё не заведена в Метрике) берётся env GOAL_<ИМЯ>. */
export function goalsOf(landing, env = process.env) {
  return landing.goals.map(g => ({ ...g, id: Number(g.id || env[`GOAL_${g.name.toUpperCase()}`] || 0) }))
}

/** Оплата за конверсии по нескольким целям; цена цели — её Value в PriorityGoals. */
export function strategyFor(place, weeklyRub) {
  const pay = {
    BiddingStrategyType: 'PAY_FOR_CONVERSION_MULTIPLE_GOALS',
    PayForConversionMultipleGoals: { WeeklySpendLimit: Math.round(weeklyRub * MICRO) },
  }
  const off = { BiddingStrategyType: 'SERVING_OFF' }
  return place === 'search' ? { Search: pay, Network: off } : { Search: off, Network: pay }
}

/** Объявления набора ключей для посадки: у набора свои тексты (`kit.ads[<посадка>]`) или общие посадки. */
export const adsFor = (landing, kit) => kit?.ads?.[landing.key] ?? landing.ads

/**
 * Имя зонда. Поколение 2+ (#1153) — та же ячейка новой кампанией: Директ даёт
 * пробные показы новым кампаниям, и мёртвую ячейку можно попробовать ещё раз.
 */
export const probeName = (landing, kit, slot, generation = 1) =>
  `${PREFIX} ${landing.title} ${kit.title} ${slot.title}${generation > 1 ? ` #${generation}` : ''}`

/** utm_campaign = probe-<посадка>-<набор>-<слот>: по нему отчёт разводит зонды в Метрике. */
export function href(landing, utm) {
  const q = ['utm_source=yandex', 'utm_medium=cpc', `utm_campaign=${utm}`, 'utm_content={ad_id}', 'utm_term={keyword}', 'placement={source}']
  return `${landing.site}${landing.path}${landing.path.includes('?') ? '&' : '?'}${q.join('&')}`
}

export function campaignPayload(landing, kit, slot, { weeklyRub = MATRIX.weeklyRub, env = process.env, name, generation = 1 } = {}) {
  return {
    Name: name ?? probeName(landing, kit, slot, generation),
    StartDate: new Date().toISOString().slice(0, 10),
    TimeZone: 'Europe/Moscow',
    ...(MATRIX.negatives?.length ? { NegativeKeywords: { Items: MATRIX.negatives } } : {}),
    TimeTargeting: { Schedule: { Items: scheduleRows(slot) }, ConsiderWorkingWeekends: 'YES' },
    TextCampaign: {
      BiddingStrategy: strategyFor(slot.place, weeklyRub),
      CounterIds: { Items: [landing.counter] },
      PriorityGoals: {
        Items: goalsOf(landing, env).map(g => ({ GoalId: g.id, Value: Math.round(g.rub * MICRO), IsMetrikaSourceOfValue: 'NO' })),
      },
      Settings: [{ Option: 'ADD_METRICA_TAG', Value: 'YES' }],
    },
  }
}

/**
 * Ячейки матрицы по фильтрам; посадки из разных кабинетов в одном прогоне не смешиваются.
 * Набор с `landings` (находки ротации, #1153) идёт только в свои посадки.
 */
export function probesFor({ landings, kits, slots, generation = 1 } = {}) {
  const ls = list(landings, MATRIX.landings)
  const cabinets = new Set(ls.map(l => MATRIX.landings[l]?.cabinet))
  if (cabinets.size > 1) throw new Error(`посадки из разных кабинетов (${[...cabinets].join(', ')}) — по одной за прогон`)
  return ls.flatMap(l => list(kits, MATRIX.kits).filter(k => !MATRIX.kits[k]?.landings || MATRIX.kits[k].landings.includes(l)).flatMap(k => list(slots, MATRIX.slots).map(s => {
    const [landing, kit, slot] = [MATRIX.landings[l], MATRIX.kits[k], MATRIX.slots[s]]
    if (!landing || !kit || !slot) throw new Error(`нет в матрице: ${[!landing && l, !kit && k, !slot && s].filter(Boolean).join(', ')}`)
    return { landing, kit, slot, generation, utm: `probe-${l}-${k}-${s}${generation > 1 ? `-g${generation}` : ''}` }
  })))
}

/** Что не так с матрицей: длины текстов и цели без id. */
export function matrixProblems(matrix = MATRIX, env = process.env) {
  const problems = []
  for (const [key, landing] of Object.entries(matrix.landings)) {
    const kitAds = Object.values(matrix.kits ?? {}).flatMap(kit => Object.values(kit.ads ?? {}).flat())
    for (const ad of [...landing.ads, ...(landing.retargetAds ?? []), ...kitAds]) {
      for (const field of ['Title', 'Title2', 'Text']) {
        if ((ad[field] ?? '').length > AD_LIMITS[field]) problems.push(`${key}: ${field} длиннее ${AD_LIMITS[field]}: «${ad[field]}»`)
      }
      if (ad.Title.length + (ad.Title2 ?? '').length > AD_LIMITS.TitlesTotal) problems.push(`${key}: Title+Title2 длиннее ${AD_LIMITS.TitlesTotal}: «${ad.Title}»`)
    }
    for (const g of goalsOf(landing, env)) if (!g.id) problems.push(`${key}: у цели ${g.name} нет id (GOAL_${g.name.toUpperCase()})`)
    if (landing.goals.length < 2) problems.push(`${key}: оплате по нескольким целям нужно от двух целей`)
  }
  return problems
}

const apply = process.argv.includes('--apply')
const token = process.env.DIRECT_TOKEN ?? ''

async function call(service, method, params) {
  if (!apply) {
    console.log(`  — ${service}.${method} ${JSON.stringify(params).slice(0, 400)}`)
    return { dryRun: true }
  }
  // «Сервис временно недоступен» иногда всё же применяет запрос (#1017):
  // после прогона сверять кабинет отчётом direct-probes-report.mjs.
  for (let attempt = 1; ; attempt++) {
    try {
      return await apiCall(service, method, params, token)
    } catch (error) {
      if (attempt >= 4 || !/временно недоступен/i.test(error.message)) throw error
      await new Promise(resolve => setTimeout(resolve, attempt * 15000))
    }
  }
}

function idsOf(result, key, what) {
  const items = result?.[key] ?? []
  for (const item of items) {
    for (const w of item.Warnings ?? []) console.warn(`  предупреждение (${what}):`, w.Message, w.Details ?? '')
    for (const e of item.Errors ?? []) console.error(`  ошибка (${what}):`, e.Message, e.Details ?? '')
  }
  return apply ? items.map(item => item.Id).filter(Boolean) : [`<${what}>`]
}

async function calloutIds(texts) {
  if (!apply || !texts?.length) return []
  const found = await apiCall('adextensions', 'get', {
    SelectionCriteria: { Types: ['CALLOUT'], States: ['ON'] }, FieldNames: ['Id'], CalloutFieldNames: ['CalloutText'],
  }, token)
  const byText = new Map((found?.AdExtensions ?? []).map(x => [x.Callout?.CalloutText, x.Id]))
  const missing = texts.filter(t => !byText.has(t))
  if (missing.length) {
    try {
      const added = await call('adextensions', 'add', { AdExtensions: missing.map(CalloutText => ({ Callout: { CalloutText } })) })
      ;(added?.AddResults ?? []).forEach((r, i) => r.Id && byText.set(missing[i], r.Id))
    } catch (error) {
      console.warn(`  уточнения не созданы (${error.message})`)
    }
  }
  return texts.map(t => byText.get(t)).filter(Boolean)
}

/** Автотаргетинг по всем категориям, с брендами конкурентов: пусть Директ ищет сам. */
const AUTOTARGETING_ALL = {
  Categories: { Exact: 'YES', Narrow: 'YES', Alternative: 'YES', Accessory: 'YES', Broader: 'YES' },
  BrandOptions: { WithoutBrands: 'YES', WithAdvertiserBrand: 'YES', WithCompetitorsBrand: 'YES' },
}

/** Группа: фразы набора, три объявления посадки, автотаргетинг (кроме ретаргетинга). */
async function createGroup(campaignId, name, { landing, kit, utm, place, callouts, autotargeting = true }) {
  const added = await call('adgroups', 'add', { AdGroups: [{ Name: name, CampaignId: campaignId, RegionIds: [REGION_RUSSIA] }] })
  const [groupId] = idsOf(added, 'AddResults', `группа ${name}`)
  if (!groupId) throw new Error(`группа ${name} не создана`)
  const phrases = kit?.keywords ?? []
  if (phrases.length) idsOf(await call('keywords', 'add', { Keywords: phrases.map(Keyword => ({ Keyword, AdGroupId: groupId })) }), 'AddResults', 'фраза')
  idsOf(await call('ads', 'add', {
    Ads: adsFor(landing, kit).map(ad => ({
      AdGroupId: groupId,
      TextAd: { ...ad, Href: href(landing, utm), ...(callouts.length ? { AdExtensionIds: callouts } : {}) },
    })),
  }), 'AddResults', 'объявление')
  if (!autotargeting) return groupId
  const found = apply
    ? await apiCall('keywords', 'get', { SelectionCriteria: { AdGroupIds: [groupId] }, FieldNames: ['Id', 'Keyword', 'State'] }, token)
    : { Keywords: [] }
  let autoIds = (found?.Keywords ?? []).filter(k => k.Keyword.startsWith('---autotargeting')).map(k => k.Id)
  // В группе без фраз Директ сам автотаргетинг не заводит — добавляем явно.
  if (!autoIds.length) autoIds = idsOf(await call('keywords', 'add', { Keywords: [{ Keyword: '---autotargeting', AdGroupId: groupId }] }), 'AddResults', 'автотаргетинг')
  idsOf(await call('keywords', 'update', { Keywords: autoIds.map(Id => ({ Id, AutotargetingSettings: AUTOTARGETING_ALL })) }), 'UpdateResults', 'автотаргетинг')
  // В сетях Директ останавливает автотаргетинг сам — зонду он нужен.
  if (place === 'network') idsOf(await call('keywords', 'resume', { SelectionCriteria: { Ids: autoIds } }), 'ResumeResults', 'автотаргетинг')
  return groupId
}

async function createCampaign(payload) {
  const [campaignId] = idsOf(await call('campaigns', 'add', { Campaigns: [payload] }), 'AddResults', `кампания ${payload.Name}`)
  if (!campaignId) throw new Error(`кампания ${payload.Name} не создана`)
  return campaignId
}

async function takenNames() {
  if (!apply) return new Set()
  const r = await apiCall('campaigns', 'get', { SelectionCriteria: {}, FieldNames: ['Name', 'State'] }, token)
  return new Set((r?.Campaigns ?? []).filter(c => c.State !== 'ARCHIVED').map(c => c.Name))
}

/** Г4: сети только на тех, кто достиг первой (частой) цели посадки за 30 дней. */
async function retarget(landingKey, taken) {
  const landing = MATRIX.landings[landingKey]
  const slot = MATRIX.slots['network-all']
  const name = `${PREFIX} ${landing.title} ретаргет сети`
  console.log(`\n=== ${name} ===`)
  if (taken.has(name)) return console.log('уже есть — пропускаю')
  const [first] = goalsOf(landing)
  const list = await call('retargetinglists', 'add', {
    RetargetingLists: [{
      Type: 'RETARGETING',
      Name: `${PREFIX}: ${first.name} за 30 дней`,
      Rules: [{ Operator: 'ANY', Arguments: [{ ExternalId: first.id, MembershipLifeSpan: 30 }] }],
    }],
  })
  const [listId] = idsOf(list, 'AddResults', 'аудитория')
  if (!listId) throw new Error('аудитория не создана')
  const campaignId = await createCampaign(campaignPayload(landing, { title: 'ретаргет' }, slot, { name }))
  const groupId = await createGroup(campaignId, 'Скачавшие', {
    landing: { ...landing, ads: landing.retargetAds ?? landing.ads }, utm: `probe-${landingKey}-retarget`, place: 'network', callouts: await calloutIds(landing.callouts), autotargeting: false,
  })
  idsOf(await call('audiencetargets', 'add', { AudienceTargets: [{ AdGroupId: groupId, RetargetingListId: listId }] }), 'AddResults', 'условие показа')
  await suspend(campaignId)
}

/** Г2: группа зонда внутри кампании с историей конверсий; стратегию донора не трогаем. */
async function donor(campaignId, landingKey, kitKey) {
  const landing = MATRIX.landings[landingKey]
  const kit = MATRIX.kits[kitKey]
  console.log(`\n=== донор ${campaignId}: ${landing.title} / ${kit.title} ===`)
  await createGroup(Number(campaignId) || campaignId, `${PREFIX} ${landing.title} ${kit.title}`, {
    landing, kit, utm: `probe-${landingKey}-${kitKey}-donor${campaignId}`, place: 'search', callouts: await calloutIds(landing.callouts),
  })
  console.log('  объявления группы — черновики; кампания-донор продолжает работать как была')
}

async function suspend(campaignId) {
  if (!apply) return
  await call('campaigns', 'suspend', { SelectionCriteria: { Ids: [campaignId] } })
  console.log(`  ${campaignId}: создана и остановлена`)
}

async function main() {
  const landingKey = arg('landing')
  if (!landingKey || !MATRIX.landings[landingKey]) throw new Error(`--landing: одна из ${Object.keys(MATRIX.landings).join(', ')}`)
  const problems = matrixProblems({ ...MATRIX, landings: { [landingKey]: MATRIX.landings[landingKey] } })
  if (problems.length) throw new Error('матрица:\n  ' + problems.join('\n  '))
  if (apply && !token) throw new Error('DIRECT_TOKEN: нужен токен кабинета ' + MATRIX.landings[landingKey].cabinet)
  console.log(`${apply ? 'Создаю в кабинете' : 'Сухой прогон, кабинет'} ${MATRIX.landings[landingKey].cabinet}`)

  if (arg('donor')) return donor(arg('donor'), landingKey, arg('kit') ?? 'broad')
  const taken = await takenNames()
  if (process.argv.includes('--retarget')) return retarget(landingKey, taken)

  const callouts = await calloutIds(MATRIX.landings[landingKey].callouts)
  const weeklyRub = Number(process.env.WEEKLY_RUB ?? MATRIX.weeklyRub)
  const generation = Number(arg('generation') ?? 1)
  for (const { landing, kit, slot, utm } of probesFor({ landings: landingKey, kits: arg('kit'), slots: arg('slot'), generation })) {
    const payload = campaignPayload(landing, kit, slot, { weeklyRub, generation })
    console.log(`\n=== ${payload.Name} (${utm}) ===`)
    if (taken.has(payload.Name)) { console.log('уже есть — пропускаю'); continue }
    const campaignId = await createCampaign(payload)
    await createGroup(campaignId, `${kit.title}: ${kit.keywords.length || 'автотаргетинг'}`, { landing, kit, utm, place: slot.place, callouts })
    await suspend(campaignId)
  }
  console.log(apply
    ? '\nГотово: кампании остановлены, объявления — черновики. Запуск — модерация и resume по префиксу «Зонд».'
    : '\nСухой прогон закончен; --apply создаст то же самое остановленным.')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error('\n' + error.message); process.exit(1) })
}
