// #1157: главная = лендинг «Автоматизация по вашим правилам» + выбор под hero;
// «Заменить Excel» → excel-to-app.ru (вкладка excel2app); главная excel-to-app.ru —
// страница владельца из site-excel/home.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { EXCEL_APP_TARGET, EXCEL_APP_URL, externalLinkAttrs, footerNavGroups, headerNavLinks } from '../src/data/nav.mjs'
import { HOME_FREE, HOME_ROUTES } from '../src/data/homeRoutes.mjs'
import { AD_FAQ, adLandingBySlug } from '../src/data/adLandings.mjs'
import { SITE_SECTIONS, sectionHref } from '../src/data/siteSections.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
const read = (p) => readFileSync(resolve(repo, p), 'utf8')

test('главная рендерит вариант «pravila» в режиме home, SEO рекламы не трогает', () => {
  const home = read('src/pages/Home.tsx')
  const ad = read('src/pages/AdLanding.tsx')
  assert.match(home, /return <AdLanding slug=\{HOME_LANDING_SLUG\} home \/>/)
  assert.match(ad, /export const HOME_LANDING_SLUG = 'avtomatizaciya-po-vashim-pravilam'/)
  assert.ok(adLandingBySlug('avtomatizaciya-po-vashim-pravilam'))
  // noindex и рекламный canonical на главной не ставятся.
  assert.equal(ad.match(/if \(home\) return/g)?.length, 2)
  // Под hero — выбор, после блоков — клиенты и блог.
  assert.match(ad, /<Hero [^>]*\/>\s*\{home && <HomeRoutes onFree=\{\(\) => onCta\('free'\)\} \/>\}/)
  assert.match(ad, /\{home && <><ClientLogos \/><BlogSlider \/><\/>\}/)
})

test('карточки под hero: тексты из макета, «Заменить Excel» → excel-to-app.ru в excel2app', () => {
  assert.deepEqual(HOME_ROUTES.map((r) => r.title), ['Выросли из Excel?', 'Хотите превратить идею в продукт?', 'Мне нужна автоматизация бизнеса'])
  assert.ok(!HOME_ROUTES.some((r) => /Не хватает возможностей/.test(r.title)))
  const [excel, startup, business] = HOME_ROUTES
  assert.equal(startup.id, 'startup')
  assert.equal(startup.cta, 'Реализовать идею')
  assert.equal(startup.href, '/mvp.html')
  assert.equal(excel.cta, 'Заменить Excel')
  assert.equal(excel.href, 'https://excel-to-app.ru/')
  assert.equal(excel.target, 'excel2app')
  assert.equal(business.cta, 'Автоматизировать бизнес')
  assert.equal(business.href, '/avtomatizaciya-biznesa.html')
  assert.equal(HOME_FREE.title, 'Бесплатное демо на ваших данных')
  assert.match(HOME_FREE.text, /На созвоне мы покажем похожие решения и соберём демо.*Вместе посмотрим/)
  assert.equal(HOME_FREE.badge, '45 минут · 0 ₽')
  for (const r of HOME_ROUTES) assert.ok(existsSync(resolve(repo, 'public', r.image.src.slice(1))), r.image.src)
  const tsx = read('src/components/HomeRoutes.tsx')
  assert.match(tsx, /<a href=\{r\.href\} target=\{r\.target\} rel="noopener"/)
})

test('все ссылки «Заменить Excel» ведут на excel-to-app.ru во вкладку excel2app', () => {
  assert.equal(EXCEL_APP_URL, 'https://excel-to-app.ru/')
  assert.equal(EXCEL_APP_TARGET, 'excel2app')
  const links = [...headerNavLinks, ...footerNavGroups.flatMap((g) => g.links)].filter((l) => l.name === 'Заменить Excel')
  assert.equal(links.length, 2, 'шапка и подвал')
  for (const l of links) {
    assert.equal(l.href, EXCEL_APP_URL)
    assert.deepEqual(externalLinkAttrs(l), { target: 'excel2app', rel: 'noopener' })
  }
  assert.deepEqual(sectionHref(SITE_SECTIONS.find((s) => s.slug === 'zamena-excel')), { href: EXCEL_APP_URL, external: true, target: EXCEL_APP_TARGET })
  for (const f of ['src/data/nav.mjs', 'src/pages/SiteSection.tsx', 'src/components/Header.tsx', 'src/components/Footer.tsx']) {
    assert.doesNotMatch(read(f), /href[:=]\s*['"`{]*\/zamena-excel\.html/, f)
  }
})

test('снапшот главной: H1 и FAQ лендинга, выбор под шапкой, FAQPage = видимый FAQ', () => {
  const work = mkdtempSync(resolve(tmpdir(), 'issue-1157-'))
  mkdirSync(resolve(work, 'dist'), { recursive: true })
  mkdirSync(resolve(work, 'scripts/lib'), { recursive: true })
  for (const f of ['scripts/lib/root-main.mjs', 'scripts/lib/ad-landing-html.mjs', 'scripts/prerender-landing.mjs']) cpSync(resolve(repo, f), resolve(work, f))
  cpSync(resolve(repo, 'src/data'), resolve(work, 'src/data'), { recursive: true })
  cpSync(resolve(repo, 'src/lib'), resolve(work, 'src/lib'), { recursive: true })
  writeFileSync(resolve(work, 'dist/index.html'), read('index.html'))
  execFileSync('node', ['scripts/prerender-landing.mjs'], { cwd: work })
  const html = readFileSync(resolve(work, 'dist/index.html'), 'utf8')
  assert.match(html, /<h1>Автоматизация бизнеса по вашим правилам<\/h1>/)
  assert.equal(html.match(/<h1[\s>]/g)?.length, 1)
  const body = html.slice(html.indexOf('id="lp-prerender"'))
  assert.ok(body.indexOf('Выросли из Excel?') < body.indexOf(AD_FAQ.items[0].q), 'выбор — выше блоков')
  assert.match(html, /<a href="https:\/\/excel-to-app\.ru\/" target="excel2app" rel="noopener">Заменить Excel<\/a>/)
  assert.match(html, /<a href="#cta">Записаться на бесплатное демо<\/a>/)
  assert.ok(body.includes(`<a href="#cta"><strong>${HOME_FREE.title}</strong></a>. ${HOME_FREE.text}`))
  assert.doesNotMatch(html, /Получить демо за 45 минут/)
  assert.doesNotMatch(html, /noindex/)
  assert.match(html, /<link rel="canonical" href="https:\/\/ideav\.ru\/" \/>/)
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1].replace(/\\u003c/g, '<'))
  const faq = ld['@graph'].find((n) => n['@type'] === 'FAQPage')
  assert.deepEqual(faq.mainEntity.map((q) => q.name), AD_FAQ.items.map((i) => i.q))
  for (const i of AD_FAQ.items) assert.ok(html.includes(i.q), i.q)
})

test('главная excel-to-app.ru — страница владельца: картинки файлами, сборка дописывает Метрику и ссылки', () => {
  const page = read('site-excel/home/index.html')
  assert.match(page, /<title>Замена Excel — бизнес-приложение на ваших данных \| Интеграм<\/title>/)
  assert.doesNotMatch(page, /data:image\//, 'base64-картинки вынесены в файлы')
  for (const [, src] of page.matchAll(/"\/img\/home\/([^"]+)"/g)) {
    assert.ok(existsSync(resolve(repo, 'site-excel/public/img/home', src)), src)
  }
  const build = read('scripts/prerender-site-excel.mjs')
  assert.match(build, /readFileSync\(resolve\(siteDir, 'home', 'index\.html'\), 'utf8'\)/)
  assert.match(build, /metrikaBlock,\s*\n\s*homeGoal,/)
  assert.match(build, /'landing_cta',\{page:'home'/)
  assert.match(build, /writeFileSync\(indexPath, homeHtml, 'utf8'\)/)
})

test('#1161: форма заявки на главной excel-to-app.ru вместо блока «Ваши таблицы»', () => {
  const entry = read('site-excel/src/home-order.tsx')
  assert.match(entry, /import \{ OrderForm, PRAKTIKUM_FORM, type DemoFormat \} from '\.\/Landing'/)
  assert.match(entry, /attachShadow\(\{ mode: 'open' \}\)/)
  assert.match(entry, /@property/, 'начальные значения @property Tailwind продублированы для Shadow DOM')
  assert.match(read('site-excel/src/Landing.tsx'), /^export function OrderForm\(/m)
  assert.match(read('site-excel/vite.config.ts'), /'home-order': path\.resolve\(__dirname, 'src\/home-order\.tsx'\)/)
  const build = read('scripts/prerender-site-excel.mjs')
  assert.match(build, /const START_OPEN = '<section class="site-section final-section" id="start">'/)
  assert.match(build, /\.replaceAll\('"https:\/\/ideav\.ru\/excel-to-app\.html"', '"#demo"'\)/)
  // Старые якоря и CTA спутников (/?from=…) ведут к блокам новой страницы.
  for (const k of ['ceny', 'keysy', 'praktikum', 'excel-form', 'razbor']) assert.match(build, new RegExp(`'?${k}'?: '`))
})

test('ideav.ru/excel-to-app.html: 301 на excel-to-app.ru, ссылок на неё не осталось', () => {
  assert.match(read('public/.htaccess'), /RewriteRule \^excel-to-app\(\\\.html\)\?\/\?\$ https:\/\/excel-to-app\.ru\/ \[R=301,L\]/)
  for (const f of ['src/data/nav.mjs', 'src/data/siteSections.mjs', 'src/data/services.mjs', 'src/data/adeptPath.mjs', 'src/pages/AgentPlatforms.tsx', 'src/pages/InformationSystem.tsx', 'src/pages/ExcelConstructor.tsx', 'public/sitemap.xml', 'public/llms.txt', 'blog-v2/src/pages/posts/[...slug].astro', 'blog-v2/src/components/Footer.astro']) {
    assert.doesNotMatch(read(f).replace(/^\s*(\/\/|\*|#).*$/gm, ''), /ideav\.ru\/excel-to-app\.html|["'(]\/excel-to-app\.html/, f)
  }
})

test('#1169: на главной excel-to-app.ru полный подвал — контакты, разделы, реквизиты, политика', () => {
  const build = read('scripts/prerender-site-excel.mjs')
  // Однострочный подвал владельца вырезается, на его место — полный.
  assert.match(build, /const OWNER_FOOTER = \/<footer class="site-footer">/)
  assert.match(build, /\.replace\(OWNER_FOOTER, \(\) => homeFooter\)/)
  assert.match(read('site-excel/home/index.html'), /<footer class="site-footer">/)
  // Контакты — из content.ts (те же, что в SiteFooter), а не копией строк.
  assert.match(build, /<footer class="xf" id="kontakty">/)
  for (const name of ['CONTACT_TELEGRAM_URL', 'CONTACT_PHONE_HREF', 'CONTACT_PHONE', 'CONTACT_EMAIL', 'PRIVACY_URL']) {
    assert.match(build, new RegExp(`\\$\\{escapeAttr\\(${name}\\)\\}`), name)
  }
  assert.match(read('site-excel/src/prerender.tsx'), /export \{\s*CONTACT_EMAIL,[\s\S]*?\} from '\.\/content'/)
  assert.match(build, /ИНН 9716002710 · ОГРН 1247700757590/)
  assert.match(build, /Реестровая запись №30872/)
  // Якорь #kontakty теперь ведёт в подвал, а не к форме.
  assert.doesNotMatch(build, /kontakty: 'demo'/)
  for (const id of ['benefits', 'how', 'examples', 'security', 'prices']) {
    assert.match(read('site-excel/home/index.html'), new RegExp(`id="${id}"`), id)
    assert.match(build, new RegExp(`\\['#${id}', `), id)
  }
})
