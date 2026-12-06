// issue #1095 — блок #problem раздела «Автоматизация бизнеса» заменён макетом
// владельца: три шага с иллюстрациями и полоса «Что получает ваш бизнес».
// Там же: лид hero (crm#5954), квиз в новой вкладке, кнопка «ИИ-трансформация» снята.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { SITE_SECTIONS } from '../src/data/siteSections.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
const read = (p) => readFileSync(resolve(repo, p), 'utf8')
const auto = SITE_SECTIONS.find((s) => s.slug === 'avtomatizaciya-biznesa')
const flow = auto.blocks.find((b) => b.id === 'problem')

test('#1095: #problem — блок flow по макету', () => {
  assert.equal(flow.type, 'flow')
  assert.equal(flow.h2, 'Автоматизируем бизнес-процессы без сложной разработки')
  assert.deepEqual(flow.steps.map((s) => s.art), ['brief', 'build', 'result'])
  assert.deepEqual(flow.steps.map((s) => s.title), ['Вы ставите задачу', 'Мы создаём решение', 'Вы получаете результат'])
  assert.equal(flow.gainsTitle, 'Что получает ваш бизнес')
  assert.deepEqual(flow.gains.map((g) => g.icon), ['calendar', 'sliders', 'brain'])
})

test('#1095: SPA рисует flow с иллюстрациями, пререндер — текстом', () => {
  const tsx = read('src/pages/SiteSection.tsx')
  assert.match(tsx, /case 'flow':\s*body = <Flow b=\{b\} \/>/)
  assert.match(tsx, /<FlowArt kind=\{s\.art\} \/>/)
  const art = read('src/components/FlowArt.tsx')
  for (const kind of ['brief', 'build', 'result']) assert.match(art, new RegExp(`${kind}: `))

  const work = mkdtempSync(resolve(tmpdir(), 'issue-1095-'))
  mkdirSync(resolve(work, 'dist'), { recursive: true })
  mkdirSync(resolve(work, 'scripts'), { recursive: true })
  cpSync(resolve(repo, 'scripts/lib/root-main.mjs'), resolve(work, 'scripts/lib/root-main.mjs'))
  cpSync(resolve(repo, 'scripts/prerender-site-sections.mjs'), resolve(work, 'scripts/prerender-site-sections.mjs'))
  cpSync(resolve(repo, 'src/data'), resolve(work, 'src/data'), { recursive: true })
  writeFileSync(resolve(work, 'dist/index.html'), read('index.html'))
  execFileSync('node', ['scripts/prerender-site-sections.mjs'], { cwd: work })
  const html = readFileSync(resolve(work, 'dist/avtomatizaciya-biznesa.html'), 'utf8')
  for (const s of flow.steps) assert.ok(html.includes(s.text), `нет шага «${s.text}»`)
  for (const g of flow.gains) assert.ok(html.includes(g.title), `нет выгоды «${g.title}»`)
  assert.ok(html.includes('<h3>Что получает ваш бизнес</h3>'))
  // Квиз — в новой вкладке, ИИ-трансформации в hero больше нет.
  assert.match(html, /<a href="\/quiz\.html" target="_blank" rel="noopener noreferrer">Оценить проект за 2 минуты<\/a>/)
  assert.doesNotMatch(html, />ИИ-трансформация</)
})

test('crm#5954: лид hero — текст владельца', () => {
  assert.match(auto.lead, /^Автоматизируем бизнес-процессы, с которыми 1С, Битрикс, amoCRM не справляются или стоят слишком дорого\./)
  assert.match(auto.lead, /Создавайте решения под ваши задачи, команду и цели/)
  assert.equal(auto.cta3, undefined)
  assert.deepEqual(auto.cta2, { text: 'Оценить проект за 2 минуты', href: '/quiz.html', external: true })
})

test('crm#5954: кейсы — слайдером, все кейсы остаются в сыром HTML', () => {
  const tsx = read('src/pages/SiteSection.tsx')
  assert.match(tsx, /case 'cases':\s*body = <CasesSlider cases=\{b\.cases\} \/>/)
  assert.match(tsx, /snap-x snap-mandatory/)
  assert.match(tsx, /aria-label="Следующий кейс"/)
})

test('crm#5954: блоков #pilot и #team нет, их ссылки ведут на три шага #problem', () => {
  const ids = auto.blocks.map((b) => b.id)
  for (const gone of ['pilot', 'team', 'for-whom']) assert.ok(!ids.includes(gone), ids.join(','))
  for (const f of ['src/pages/Home.tsx', 'src/data/nav.mjs']) {
    assert.doesNotMatch(read(f), /avtomatizaciya-biznesa\.html#(pilot|team|for-whom)'/, f)
  }
  // SEO-фраза жила в #pilot — осталась на странице.
  assert.match(JSON.stringify(auto), /описываем бизнес-процессы/)
})

test('crm#5954: #project-types — плитки с иконками и прежними ссылками', () => {
  const pt = auto.blocks.find((b) => b.id === 'project-types')
  assert.equal(pt.type, 'tiles')
  assert.equal(pt.items.length, 9)
  for (const it of pt.items) assert.ok(it.icon && it.href.startsWith('/'), it.title)
  assert.match(read('src/pages/SiteSection.tsx'), /case 'tiles':\s*body = <Tiles b=\{b\} \/>/)
})

test('crm#5954: перед ценами — «Технологии, интеграции и безопасность», #ai и /#integration ведут туда', () => {
  const ids = auto.blocks.map((b) => b.id)
  assert.equal(ids[ids.indexOf('pricing') - 1], 'integration')
  const tech = auto.blocks.find((b) => b.id === 'integration')
  assert.equal(tech.type, 'tech')
  assert.deepEqual(tech.cards.map((c) => c.art), ['integrations', 'hosting', 'security', 'ai'])
  assert.match(tech.registry.text, /30872/)
  assert.ok(!ids.includes('ai'))
  const home = read('src/pages/Home.tsx')
  assert.match(home, /ai: '\/avtomatizaciya-biznesa\.html#integration'/)
  assert.match(home, /integration: '\/avtomatizaciya-biznesa\.html#integration'/)
})

test('crm#5954: FAQ — тексты владельца без нумерации, аккордеоном с одним открытым', () => {
  assert.equal(auto.faq.length, 10)
  assert.equal(auto.faq[0].q, 'Что входит в пилотный проект?')
  for (const f of auto.faq) assert.doesNotMatch(f.q, /^\d+\./, f.q)
  const ai = auto.faq.find((f) => f.icon === 'ai')
  assert.equal(ai.list.length, 5)
  assert.ok(auto.faq.some((f) => f.icon === 'qdm'))
  const tsx = read('src/pages/SiteSection.tsx')
  assert.match(tsx, /useState<number \| null>\(null\)/, 'по умолчанию всё свёрнуто')
  assert.match(tsx, /setOpen\(isOpen \? null : i\)/, 'открытие одного закрывает остальные')
  assert.match(tsx, /aria-expanded=\{isOpen\}/)
  const pre = read('scripts/prerender-site-sections.mjs')
  assert.match(pre, /f\.list \? plainList\(f\.list\)/)
})
