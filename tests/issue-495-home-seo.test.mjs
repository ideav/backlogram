// issue #495 — технические SEO-шаги по главной (хвост af.md из #488):
// Title/Description, совпадение H1, FAQPage из общего источника, SoftwareApplication,
// alt-тексты, внутренняя перелинковка.
//
// Тесты держат ровно те инварианты, которые легко разъезжаются: главная —
// SPA с РУКОПИСНЫМ статическим снапшотом (scripts/prerender-landing.mjs), и
// краулер видит именно его, а не React. До #495 в снапшоте были старый H1 и
// 3 старых вопроса, пока на странице уже стояли новый H1 и 7 вопросов.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { AD_FAQ, adLandingBySlug } from '../src/data/adLandings.mjs'
import { HOME_ROUTES } from '../src/data/homeRoutes.mjs'
import { USE_CASES } from '../src/data/usecases.mjs'
import { SITE_SECTIONS } from '../src/data/siteSections.mjs'
import { HOME_CASE_SCREENSHOTS } from '../src/data/home-cases.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
const read = (p) => readFileSync(resolve(repo, p), 'utf8')

const indexHtml = read('index.html')
const homeTsx = read('src/pages/Home.tsx')
// #1157: главная — лендинг «по вашим правилам» (AdLanding в режиме home).
const adTsx = read('src/pages/AdLanding.tsx')
const routesTsx = read('src/components/HomeRoutes.tsx')
const homeLp = adLandingBySlug('avtomatizaciya-po-vashim-pravilam')

// Укорочены под пиксельные лимиты выдачи (issue #516): было 721 px и 1168 px
// при лимитах 580 px и 1000 px. Сам замер — в tests/index-seo-meta.test.mjs.
// #1157: главная — лендинг «Автоматизация бизнеса по вашим правилам».
const TITLE = 'Интеграм — автоматизация бизнеса по вашим правилам'
const DESCRIPTION =
  'Автоматизируем бизнес-процессы, которые не закрывают 1С, Битрикс и amoCRM. Демо вашей системы за 45 минут. Российская платформа в реестре ПО.'
const H1 =
  'Интеграм — российская платформа для автоматизации бизнеса, которая подстраивается под вас'

/** Прогоняет пререндер главной в песочнице и отдаёт получившийся dist/index.html. */
function prerender() {
  const work = mkdtempSync(resolve(tmpdir(), 'issue-495-'))
  mkdirSync(resolve(work, 'dist'), { recursive: true })
  mkdirSync(resolve(work, 'scripts'), { recursive: true })
  cpSync(resolve(repo, 'scripts/lib/root-main.mjs'), resolve(work, 'scripts/lib/root-main.mjs'))
  cpSync(resolve(repo, 'scripts/lib/ad-landing-html.mjs'), resolve(work, 'scripts/lib/ad-landing-html.mjs'))
  cpSync(resolve(repo, 'scripts/prerender-landing.mjs'), resolve(work, 'scripts/prerender-landing.mjs'))
  cpSync(resolve(repo, 'src/data'), resolve(work, 'src/data'), { recursive: true })
  writeFileSync(resolve(work, 'dist/index.html'), indexHtml)
  execFileSync('node', ['scripts/prerender-landing.mjs'], { cwd: work })
  return readFileSync(resolve(work, 'dist/index.html'), 'utf8')
}

const out = prerender()
const jsonLd = JSON.parse(
  out.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1].replace(/\\u003c/g, '<'),
)
const node = (t) => jsonLd['@graph'].find((n) => n['@type'] === t)

// ── 1. Title и Description ────────────────────────────────────────────────
test('index.html несёт title и description из af.md (блок 15)', () => {
  assert.ok(indexHtml.includes(`<title>${TITLE}</title>`), 'title не совпадает с af.md')
  assert.ok(
    indexHtml.includes(`<meta name="description" content="${DESCRIPTION}" />`),
    'description не совпадает с af.md',
  )
  // Description держим в пределах разумного сниппета — иначе Google обрежет.
  assert.ok(DESCRIPTION.length <= 200, `description ${DESCRIPTION.length} символов — слишком длинный`)
})

// ── 2. H1 совпадает в React и в снапшоте ──────────────────────────────────
test('H1 в статическом снапшоте совпадает с H1 героя главной', () => {
  // #1157: H1 главной — h1 варианта «pravila»; React печатает его двумя строками.
  assert.match(adTsx, /\{lp\.h1\[0\]\}<br \/><span className="[^"]*">\{lp\.h1\[1\]\}<\/span>/)
  const snapshotH1 = out.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1].replace(/\s+/g, ' ').trim()
  assert.equal(snapshotH1, homeLp.h1.join(' '), 'H1 в снапшоте разошёлся с H1 на странице')
})

// python2node#1212: подзаголовок под H1 — один текст в React и в снапшоте.
test('лид под H1 совпадает на странице и в снапшоте', () => {
  assert.match(adTsx, /<p className="[^"]*">\{lp\.lead\}<\/p>/)
  const snapLead = out.match(/<\/h1>\s*<p>([\s\S]*?)<\/p>/)
  assert.ok(snapLead, 'лид в снапшоте должен идти сразу за H1')
  assert.equal(snapLead[1].trim(), homeLp.lead)
})

// ── 3. FAQPage из общего источника ────────────────────────────────────────
test('FAQ главной — один источник на React и пререндер', () => {
  // #1157: на главной FAQ лендинга (AD_FAQ), а не прежний HOME_FAQ.
  assert.match(adTsx, /AD_FAQ\.items\.map\(/)
  for (const { q, a } of AD_FAQ.items) {
    assert.ok(out.includes(q), `вопрос отсутствует в снапшоте: ${q}`)
    assert.ok(out.includes(a.slice(0, 60)), `ответ отсутствует в снапшоте: ${q}`)
  }
  const faqPage = node('FAQPage')
  assert.ok(faqPage, 'нет узла FAQPage')
  assert.deepEqual(faqPage.mainEntity.map((q) => q.name), AD_FAQ.items.map((item) => item.q))
  assert.deepEqual(
    faqPage.mainEntity.map((q) => q.acceptedAnswer.text),
    AD_FAQ.items.map((item) => item.a),
    'текст ответа в разметке должен совпадать с видимым на странице',
  )
})

// ── 4. SoftwareApplication ────────────────────────────────────────────────
test('SoftwareApplication описывает продукт и не выдумывает рейтинг', () => {
  const app = node('SoftwareApplication')
  assert.ok(app, 'нет узла SoftwareApplication')
  assert.equal(app.applicationCategory, 'BusinessApplication')
  assert.equal(app.operatingSystem, 'Web')
  assert.ok(Array.isArray(app.featureList) && app.featureList.length >= 5, 'нужен featureList возможностей')
  assert.equal(app.offers.price, '0')
  assert.equal(app.offers.priceCurrency, 'RUB')
  assert.ok(!('aggregateRating' in app), 'фиктивный рейтинг запрещён правилами Google')
})

// ── 5. alt-тексты ─────────────────────────────────────────────────────────
test('у картинок главной есть содержательный alt', () => {
  // #1157: картинки главной — скриншоты лендинга (alt из данных варианта) и
  // иллюстрации карточек выбора (alt в src/data/homeRoutes.mjs).
  for (const img of [...(adTsx.match(/<img[\s\S]*?\/>/g) ?? []), ...(routesTsx.match(/<img[\s\S]*?\/>/g) ?? [])]) {
    assert.match(img, /\salt=/, `у <img> нет атрибута alt: ${img.slice(0, 80)}`)
  }
  for (const r of HOME_ROUTES) {
    assert.ok(r.image.alt.length >= 40, `alt слишком короткий: ${r.image.alt}`)
    assert.match(r.image.alt, /Интеграм|Excel/i)
  }
})

// ── 6. Внутренняя перелинковка ────────────────────────────────────────────
const KB_SLUGS = [...read('src/data/knowledgeBase.ts').matchAll(/^\s{4}slug: '([^']+)'/gm)].map((m) => m[1])
const PAGES = [
  '/mvp.html',
  '/excel-to-app.html',
  '/agent-platforms.html',
  '/catalog-matching.html',
  '/konstruktor-prilozhenij.html',
  '/informatsionnaya-sistema.html',
  '/sravnenie-s-bitrix-amocrm.html',
  '/kvintety-ili-tablicy.html',
  '/tokens.html',
  '/avtomatizaciya-biznesa-s-ii.html',
  '/knowledge-base',
  '/knowledge-base.html',
  '/resheniya.html',
  '/privacy',
  ...SITE_SECTIONS.map((s) => `/${s.slug}.html`),
  ...USE_CASES.map((u) => `/${u.slug}.html`),
  ...KB_SLUGS.map((s) => `/knowledge-base/${s}.html`),
]

test('каждая внутренняя ссылка главной ведёт на существующий маршрут', () => {
  const hrefs = new Set([
    ...[...homeTsx.matchAll(/to="(\/[^"#]*)"/g)].map((m) => m[1]),
    ...[...homeTsx.matchAll(/href: '(\/[^']*)'/g)].map((m) => m[1]),
    ...HOME_ROUTES.map((r) => r.href).filter((h) => h.startsWith('/')),
    // #1157: перелинковка главной — в снапшоте (подвал со ссылками разделов и решений).
    ...[...out.slice(out.indexOf('id="lp-prerender"')).matchAll(/href="(\/[^"#]*)"/g)].map((m) => m[1]).filter((h) => h !== '/' && !h.startsWith('/blog')),
    ...SITE_SECTIONS.map((s) => `/${s.slug}.html`),
  ])
  assert.ok(hrefs.size >= 10, `перелинковки мало: ${hrefs.size} ссылок`)
  for (const href of hrefs) {
    assert.ok(PAGES.includes(href), `битая внутренняя ссылка: ${href}`)
  }
})

test('ключевые блоки ведут на свою посадочную', () => {
  // #827: «Готовые типы проектов», «Для кого» и кейсы переехали с главной в
  // раздел «Автоматизация бизнеса» — посадочные решений ссылаются оттуда.
  const auto = JSON.stringify(SITE_SECTIONS.find((s) => s.slug === 'avtomatizaciya-biznesa'))
  for (const href of [
    '/crm-uchet-klientov.html', // CRM и системы учёта клиентов
    '/baza-zayavok.html', // Service Desk / ИТ-компании
    '/skladskoy-uchet.html', // инвентаризация / логистика
    '/finansovyy-uchet.html', // бюджетирование / финансовые компании
    '/upravlenie-proektami.html', // строительные компании / кейс 1
    '/catalog-matching.html', // центры управления НСИ
  ]) {
    assert.ok(auto.includes(href), `в разделе нет ссылки на ${href}`)
  }

  // Ссылки перелинковки видны и краулеру — то есть попали в снапшот.
  assert.ok(out.includes('href="https://excel-to-app.ru/"')) // #1157
  assert.ok(out.includes('href="/knowledge-base.html"'), 'ссылки подвала не попали в снапшот')
})
