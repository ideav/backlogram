import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const homeSource = readFileSync(new URL('../src/pages/Home.tsx', import.meta.url), 'utf8')

test('форма главной — под якорем #cta с отступом под фиксированную шапку', () => {
  // #1157: главная — AdLanding (home); кнопки разделов ведут на /#cta.
  const ad = readFileSync(new URL('../src/pages/AdLanding.tsx', import.meta.url), 'utf8')
  assert.match(ad, /const leadId = home \? 'cta' : 'lead'/)
  assert.match(ad, /<section id=\{leadId\} className="scroll-mt-\d+/)
  // Кнопки-CTA лендинга — прокрутка к форме в той же вкладке, без target.
  assert.match(ad, /document\.getElementById\(leadId\)\?\.scrollIntoView/)
})

// #827: блоки главной переехали в разделы, но их якоря живут в рекламе и
// ссылках — /#ai и остальные переадресуются на тот же блок раздела.
test('moved home anchors (ads link /#ai) redirect to the same block in a section', async () => {
  // crm#5954: блок #ai слит в «Технологии, интеграции и безопасность» (#integration).
  assert.match(homeSource, /ai: '\/avtomatizaciya-biznesa\.html#integration'/)
  assert.match(homeSource, /const target = MOVED_ANCHORS\[hash\.slice\(1\)\]/)
  assert.match(homeSource, /navigate\(movedAnchorTarget\(target, search\), \{ replace: true \}\)/)
  const { SITE_SECTIONS } = await import('../src/data/siteSections.mjs')
  const ids = new Map(SITE_SECTIONS.map((s) => [`/${s.slug}.html`, new Set(s.blocks.map((b) => b.id))]))
  const map = homeSource.slice(homeSource.indexOf('MOVED_ANCHORS'), homeSource.indexOf('export default function Home'))
  const targets = [...map.matchAll(/: '([^']+)'/g)].map((m) => m[1])
  assert.ok(targets.length >= 10)
  for (const t of targets) {
    const [page, id] = t.split('#')
    assert.ok(ids.has(page), `нет раздела ${page}`)
    if (id) assert.ok(ids.get(page).has(id), `нет блока #${id} в ${page}`)
    // Переадресованный блок не должен остаться на главной.
  }
  for (const key of [...map.matchAll(/^\s+'?([a-z-]+)'?: '/gm)].map((m) => m[1])) {
    assert.doesNotMatch(homeSource, new RegExp(`<section id="${key}"`), `#${key} всё ещё на главной`)
  }
})

// #830: переадресация не должна терять UTM — иначе второй просмотр (в разделе)
// Метрика запишет без меток.
test('moved anchor redirect keeps the query string (UTM) before the section hash', async () => {
  const { movedAnchorTarget } = await import('../src/lib/movedAnchor.mjs')
  const utm = '?utm_source=yandex&utm_campaign=826&yclid=1'
  assert.deepEqual(movedAnchorTarget('/avtomatizaciya-biznesa.html#pricing', utm), {
    pathname: '/avtomatizaciya-biznesa.html',
    search: utm,
    hash: '#pricing',
  })
  assert.deepEqual(movedAnchorTarget('/zamena-excel.html', utm), {
    pathname: '/zamena-excel.html',
    search: utm,
    hash: '',
  })
  assert.deepEqual(movedAnchorTarget('/razrabotchikam.html#start', ''), {
    pathname: '/razrabotchikam.html',
    search: '',
    hash: '#start',
  })
  assert.match(homeSource, /const \{ hash, search \} = useLocation\(\)/)
  assert.match(homeSource, /\[hash, search, navigate\]/)
})
