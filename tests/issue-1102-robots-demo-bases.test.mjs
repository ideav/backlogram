// issue #1102: Search Console — сотни дублей /<база>/object/…?F_I=…&order_val=…,
// 403 на /templates/…, 404 на неподставленных плейсхолдерах (:id:, {_global_.z}).
//
// Главная грабля: у Googlebot/YandexBot/Bingbot были свои группы с `Allow: /`,
// а бот читает только самую точную подходящую группу — запреты из `User-agent: *`
// на них не действовали. Тест разбирает robots.txt так, как это делает Google
// (RFC 9309: группа по самому точному user-agent, правило — по самому длинному
// совпадению, при равной длине побеждает Allow; `*` — любая строка, `$` — конец).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const robots = readFileSync(new URL('../public/robots.txt', import.meta.url), 'utf8')

function parseGroups(text) {
  const groups = []
  let current = null
  let lastWasAgent = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim()
    if (!line) continue
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/)
    if (!m) continue
    const key = m[1].toLowerCase()
    const value = m[2].trim()
    if (key === 'user-agent') {
      if (!lastWasAgent) {
        current = { agents: [], rules: [] }
        groups.push(current)
      }
      current.agents.push(value.toLowerCase())
      lastWasAgent = true
    } else {
      lastWasAgent = false
      if ((key === 'allow' || key === 'disallow') && current) {
        current.rules.push({ allow: key === 'allow', path: value })
      }
    }
  }
  return groups
}

function groupFor(groups, agent) {
  const a = agent.toLowerCase()
  return (
    groups.find((g) => g.agents.includes(a)) ?? groups.find((g) => g.agents.includes('*'))
  )
}

function ruleRegex(path) {
  const anchored = path.endsWith('$')
  const body = (anchored ? path.slice(0, -1) : path)
    .split('*')
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  // Google нормализует регистр %xx, поэтому сравнение %-последовательностей без учёта регистра.
  return new RegExp('^' + body + (anchored ? '$' : ''), /%/.test(path) ? 'i' : '')
}

function allowed(agent, url) {
  const group = groupFor(parseGroups(robots), agent)
  assert.ok(group, `нет группы для ${agent}`)
  let best = null
  for (const r of group.rules) {
    if (!r.path || !ruleRegex(r.path).test(url)) continue
    const len = r.path.length
    if (!best || len > best.len || (len === best.len && r.allow)) best = { len, allow: r.allow }
  }
  return best ? best.allow : true
}

const AGENTS = ['Googlebot', 'YandexBot', 'Bingbot', 'GPTBot', 'ClaudeBot', 'SomeOtherBot']

// Примеры из отчёта Search Console (issue #1102).
const BLOCKED = [
  '/reconcile/object/479/?&F_U=1&F_I=11341&order_val=623',
  '/dealer/object/475/?&F_I=1204&order_val=517',
  '/kedo/object/116/?&F_U=6977&order_val=49',
  '/kedo/object/42/?&order_val=117',
  '/kedo/report/',
  '/wfm/report/',
  '/reconcile/report/:id:',
  '/reconcile/sql/:id:',
  '/wfm/object/:orig:/?F_I=:ref',
  '/ateh/edit_obj/652532',
  // Googlebot запрашивает путь закодированным; Search Console показывает раскодированный.
  '/%7B_global_.z%7D/',
  '/%7b_global_.z%7d/smartq/:id:',
  // Экраны движка, которые отдают 200 с главной базы (default: → main.html), — те же дубли.
  '/kedo/smartq/12',
  '/kedo/form/5',
  '/kedo/myform',
  '/kedo/table/18',
  '/kedo/tables/',
  '/kedo/query/7',
  '/kedo/gss/',
  '/kedo/fc/',
  '/kedo/logs/',
  '/kedo/backup',
  '/kedo/restore',
  '/templates/mdm/requests.html',
  '/templates/reconcile/logs/trace.log',
  '/admin',
  '/api/x',
]

// Свои страницы сайта, которые индексироваться должны.
const OPEN = [
  '/',
  '/kedo/',
  '/srm/',
  '/blog/',
  '/blog/posts/skladskoi-uchet-i-inventarizaciya/',
  '/blog/uploads/10-priznakov-tablica-baza-cover.png',
  '/knowledge-base/27-text-to-sql-russian.html',
  '/help/',
  '/pereezd-s-bitrix24.html',
  '/download/kedo/img/1.png',
]

test('все боты читают одну группу с общими запретами', () => {
  const groups = parseGroups(robots)
  assert.equal(groups.length, 1, 'отдельная группа бота отменяет общие Disallow для него')
  for (const a of ['*', 'googlebot', 'yandexbot', 'bingbot', 'gptbot', 'claudebot']) {
    assert.ok(groups[0].agents.includes(a), `${a} в общей группе`)
  }
})

for (const agent of AGENTS) {
  test(`${agent}: рабочие экраны демо-баз и /templates/ закрыты`, () => {
    for (const url of BLOCKED) assert.equal(allowed(agent, url), false, url)
  })
  test(`${agent}: страницы сайта, блог, картинки и главные баз открыты`, () => {
    for (const url of OPEN) assert.equal(allowed(agent, url), true, url)
  })
}

test('страницы из sitemap.xml не попадают под запреты', () => {
  const sitemap = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8')
  const locs = [...sitemap.matchAll(/<loc>https:\/\/ideav\.ru([^<]*)<\/loc>/g)].map((m) => m[1])
  assert.ok(locs.length > 50, `в карте ${locs.length} адресов`)
  for (const url of locs) assert.equal(allowed('Googlebot', url), true, url)
})

test('карты сайта объявлены', () => {
  assert.match(robots, /^Sitemap: https:\/\/ideav\.ru\/sitemap-index\.xml$/m)
  assert.match(robots, /^Sitemap: https:\/\/ideav\.ru\/blog\/sitemap-index\.xml$/m)
})
