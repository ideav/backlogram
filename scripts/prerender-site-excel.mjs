#!/usr/bin/env node
/**
 * Пререндер лендинга excel-to-app.ru и его страниц-спутников (issue #626).
 *
 * Зачем. До этого сборка отдавала пустой `<div id="root"></div>`: ни H1, ни
 * текста, ни цен, ни кейсов. Яндекс и Google JS исполняют, но с задержкой и
 * не всегда полностью, а ИИ-боты (GPTBot, ClaudeBot, PerplexityBot) не
 * исполняют вовсе — для них страница была пуста. Весь смысл сайта лежал
 * в JS-бандле.
 *
 * Что делает:
 *   1. Рисует `<Landing />` через `react-dom/server` и кладёт готовую
 *      разметку в `#root` построенного `dist-excel/index.html`. Когда
 *      React загрузится, `createRoot().render()` заменит её живым
 *      приложением — для посетителя ничего не меняется.
 *   2. Собирает статические страницы `/keysy/<slug>/` и
 *      `/sravnenie-power-apps/`: свой `<title>`, описание, canonical,
 *      Open Graph и JSON-LD у каждой. Скрипта приложения на них нет —
 *      иначе React смонтировал бы в `#root` лендинг и стёр содержимое.
 *
 * Разметку рисует `site-excel/src/prerender.tsx` — он же импортирует сами
 * компоненты страницы, поэтому снимок не может разойтись с тем, что видит
 * посетитель. Здесь остаётся обвязка HTML: стили из сборки, счётчик, мета.
 *
 * Запускается после `vite build` (см. `npm run build:excel`) и требует тех же
 * переменных окружения: SITE_URL, SITE_BASE, METRIKA_ID.
 */
import { build } from 'esbuild'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { assertLandings, countWords, CTA_LABEL, loadLandings } from '../site-excel/landings.mjs'
import { assertTplPages, loadTplPages } from '../site-excel/tpl-pages.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const siteDir = resolve(root, 'site-excel')
const dist = resolve(root, 'dist-excel')

/** `en`, `/en`, `en/` → `/en/`; пусто → `/`. Повторяет normalizeBase из vite.config.ts. */
function normalizeBase(raw) {
  const trimmed = (raw ?? '').trim()
  if (trimmed === '' || trimmed === '/') return '/'
  return `/${trimmed.replace(/^\/+/, '').replace(/\/+$/, '')}/`
}

const BASE = normalizeBase(process.env.SITE_BASE)
const ORIGIN = (process.env.SITE_URL ?? '').trim().replace(/\/+$/, '')
const CANONICAL = ORIGIN + BASE
const METRIKA_ID = (process.env.METRIKA_ID ?? '').trim().replace(/\D/g, '')

if (ORIGIN === '') {
  console.error('SITE_URL не задан: пререндер не знает, на каком домене будет жить лендинг')
  process.exit(1)
}

// ── Сборка SSR-входа ────────────────────────────────────────────────────────
// React и всё остальное бандлится внутрь: файл кладётся во временный каталог
// и импортируется напрямую, без разрешения голых имён пакетов.
// Формат CJS намеренно: react-dom/server тянет require('stream'), и в ESM-бандле
// esbuild превращает это в «Dynamic require is not supported».
const entryOut = resolve(root, '.vite/excel/prerender-entry.cjs')
mkdirSync(dirname(entryOut), { recursive: true })

await build({
  entryPoints: [resolve(siteDir, 'src/prerender.tsx')],
  outfile: entryOut,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  jsx: 'automatic',
  define: {
    __METRIKA_ID__: JSON.stringify(METRIKA_ID),
    __SITE_BASE__: JSON.stringify(BASE),
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  logLevel: 'error',
})

const { PAGES, PROGRAMS, CONTACT_EMAIL, CONTACT_PHONE, CONTACT_PHONE_HOURS, CONTACT_PHONE_HREF, CONTACT_TELEGRAM_URL, PRIVACY_URL, TELEGRAM_BOT_URL, renderLanding, renderLandingPages, renderTplPages, renderStaticPages } = createRequire(import.meta.url)(entryOut)

// ── Посадочные (issue #657): проверка данных до отрисовки ───────────────────
// Длины и уникальность title/description/H1, строки блока формул, заглушки,
// запрещённые формулировки, повторы уникальных блоков, ссылки в никуда.
// Нарушение — сборка падает, страница с браком на хостинг не уезжает.
let landings
try {
  landings = assertLandings(loadLandings(), PAGES, undefined, loadTplPages().map(p => `/${p.slug}/`))
} catch (err) {
  console.error(err.message)
  process.exit(1)
}

// ── Страницы «нужна табличка» (issue #790) ──────────────────────────────────
// Схема та же: брак в данных валит сборку. Существующие страницы — и посадочные,
// и tpl-страницы: перелинковка между всеми адресами домена должна сходиться.
let tplPages
try {
  tplPages = loadTplPages()
  tplPages = assertTplPages(
    tplPages,
    [...PAGES, ...landings.map(l => ({ path: `/${l.slug}/`, title: l.title, description: l.description }))],
    tplPages.map(p => `/${p.slug}/`),
  )
} catch (err) {
  console.error(err.message)
  process.exit(1)
}

// ── Главная: статический снимок в #root ─────────────────────────────────────
const indexPath = resolve(dist, 'index.html')
const indexHtml = readFileSync(indexPath, 'utf8')

const ROOT_DIV = '<div id="root"></div>'
if (!indexHtml.includes(ROOT_DIV)) {
  console.error(`${indexPath}: не найден ${ROOT_DIV} — вставлять снимок некуда`)
  process.exit(1)
}

const landing = renderLanding()
writeFileSync(indexPath, indexHtml.replace(ROOT_DIV, `<div id="root">${landing}</div>`), 'utf8')
console.log(`✓ dist-excel/index.html — снимок лендинга, ${landing.length} символов`)

// ── Страницы-спутники ───────────────────────────────────────────────────────
// Стили берём из собранного index.html: имя файла хешировано и известно
// только после сборки. Скрипт приложения на спутники не идёт намеренно.
const styles = [...indexHtml.matchAll(/<link rel="stylesheet"[^>]*>/g)].map(m => m[0])
if (styles.length === 0) {
  console.error('в dist-excel/index.html нет ни одной таблицы стилей — страницы вышли бы голыми')
  process.exit(1)
}

const metrika = indexHtml.match(
  /<script type="text\/javascript">[\s\S]*?mc\.yandex\.ru[\s\S]*?<\/script>\s*<noscript>[\s\S]*?<\/noscript>/,
)
if (METRIKA_ID !== '' && !metrika) {
  console.error('METRIKA_ID задан, но счётчика нет в dist-excel/index.html — спутники остались бы без статистики')
  process.exit(1)
}
const metrikaBlock = metrika ? metrika[0] : '<!-- METRIKA_ID не задан: счётчик не подключён -->'

const escapeAttr = s =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// ── #1157: главная — страница владельца site-excel/home/index.html ─────────
// Вместо React-снимка главной в dist-excel/index.html кладётся готовая страница
// (её картинки — site-excel/public/img/home, см. scripts/import-excel-home.mjs).
// Сборка дописывает то, чего у страницы нет: canonical, иконку, OG-картинку,
// Метрику с целью landing_cta на кнопки и ссылки на страницы сайта — те же,
// что вели с прежней главной, иначе спутники станут сиротами (#806).
const homeSrc = readFileSync(resolve(siteDir, 'home', 'index.html'), 'utf8')
const siteLinks = new Map()
for (const [, href, text] of landing.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
  if (!href.startsWith(BASE) || href.startsWith('//') || href.replace(/[?#].*$/, '') === BASE) continue
  const label = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  const key = href.replace(/#.*$/, '')
  if (label && !siteLinks.has(key)) siteLinks.set(key, label)
}
const homeGoal = METRIKA_ID
  ? `<script>document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href="#demo"],a[href*="t.me/"]');if(a)try{ym(${METRIKA_ID},'reachGoal','landing_cta',{page:'home',href:a.getAttribute('href')})}catch(_){}})</script>`
  : ''
// #1169: подвал владельца (одна строка: логотип, ©, две ссылки) заменяется полным —
// контакты, разделы страницы, реквизиты оператора ПДн, политика, страницы сайта.
// Данные — из site-excel/src/content.ts через вход пререндера, как у SiteFooter.
const programHrefs = new Set(PROGRAMS.map((p) => `${BASE}${p.slug}/`))
const footerLink = ([href, label]) => `<a href="${escapeAttr(href)}">${escapeAttr(label)}</a>`
const footerList = (title, links) =>
  `<div><p class="xf-title">${title}</p><ul>${links.map((l) => `<li>${footerLink(l)}</li>`).join('')}</ul></div>`
const homeFooter = `<footer class="xf" id="kontakty">
<style>.xf{background:#f6f9fd;border-top:1px solid #e2e8f1;color:#5b6a80;font-size:14px;line-height:1.5;padding:44px 0 26px}.xf a{color:#2a5fb8}.xf a:hover{color:#174db1}.xf-grid{display:grid;grid-template-columns:1.35fr 1fr 1fr 1.25fr;gap:32px}.xf .site-brand{font-size:20px;margin-bottom:12px}.xf .site-brand img{width:36px;height:28px}.xf-about p{margin:0 0 12px}.xf-reg{display:inline-flex;flex-direction:column;border:1px solid #cbdffb;background:#eef5ff;border-radius:10px;padding:9px 13px;font-size:13px}.xf-reg b{color:#223650}.xf-title{margin:0 0 12px;font-weight:700;color:#172237;font-size:15px}.xf ul{list-style:none;margin:0;padding:0;display:grid;gap:9px}.xf-contacts li{display:flex;flex-direction:column}.xf-contacts small{font-size:12px;color:#7a889c}.xf-contacts .xf-big{font-size:16px;font-weight:700;color:#172237}.xf-pages{margin-top:30px;padding-top:20px;border-top:1px solid #e2e8f1;font-size:13px;line-height:1.9}.xf-pages b{color:#3c4e65;margin-right:6px}.xf-legal{margin-top:18px;font-size:12px;color:#76849a;display:flex;flex-wrap:wrap;gap:6px 18px}.xf-legal span{margin-right:auto}.xf-legal a{color:#5c7191}@media(max-width:960px){.xf-grid{grid-template-columns:1fr 1fr}}@media(max-width:560px){.xf{padding:32px 0 22px}.xf-grid{gap:24px 16px}.xf-about,.xf-contacts{grid-column:1/-1}.xf-legal span{margin:0;flex-basis:100%}}</style>
<div class="site-container">
<div class="xf-grid">
<div class="xf-about"><a class="site-brand" href="https://ideav.ru/"><img alt="" src="${BASE}img/home/e283d5fd38f7.png"/><b>Интеграм</b></a>
<p>Превращаем рабочие таблицы Excel в бизнес-приложение на ваших данных: роли, формы, отчёты, мобильная версия.</p>
<p>Сервис работает на платформе Интеграм. Регистрация и биллинг — на <a href="https://ideav.ru/">ideav.ru</a>.</p>
<div class="xf-reg"><b>В реестре отечественного ПО</b>Реестровая запись №30872</div></div>
${footerList('На этой странице', [['#benefits', 'Что даёт приложение'], ['#how', 'Как это работает'], ['#examples', 'Примеры'], ['#security', 'Технологии и безопасность'], ['#prices', 'Стоимость'], ['#demo', 'Заявка на демонстрацию']])}
${footerList('Интеграм', [['https://ideav.ru/', 'Основной сайт'], ['https://ideav.ru/avtomatizaciya-biznesa.html', 'Автоматизация бизнеса'], [TELEGRAM_BOT_URL, 'Собрать приложение в Telegram'], ...PROGRAMS.map((p) => [`${BASE}${p.slug}/`, p.crumb])])}
<div class="xf-contacts"><p class="xf-title">Контакты</p><ul>
<li><small>Telegram</small><a class="xf-big" href="${escapeAttr(CONTACT_TELEGRAM_URL)}" target="_blank" rel="noopener noreferrer">@${escapeAttr(CONTACT_TELEGRAM_URL.replace(/^.*\//, ''))}</a></li>
<li><small>Телефон, ${escapeAttr(CONTACT_PHONE_HOURS)}</small><a class="xf-big" href="${escapeAttr(CONTACT_PHONE_HREF)}">${escapeAttr(CONTACT_PHONE)}</a></li>
<li><small>Почта — файлы и ТЗ тоже сюда</small><span class="xf-big">${escapeAttr(CONTACT_EMAIL)}</span></li>
</ul></div>
</div>
<nav class="xf-pages" aria-label="Ещё о замене Excel"><b>Ещё о замене Excel:</b>${[...siteLinks].filter(([href]) => !programHrefs.has(href)).map(footerLink).join(' · ')}</nav>
<div class="xf-legal"><span>© ${new Date().getFullYear()} АО «Интеграм» · ИНН 9716002710 · ОГРН 1247700757590 · оператор персональных данных</span><a href="${escapeAttr(PRIVACY_URL)}" target="_blank" rel="noopener noreferrer">Обработка персональных данных</a><a href="https://ideav.ru/terms.html" target="_blank" rel="noopener noreferrer">Правила использования</a></div>
</div>
</footer>`
// Подвал владельца вырезается: вместо него — полный подвал выше.
const OWNER_FOOTER = /<footer class="site-footer">[\s\S]*?<\/footer>/
// Форма заявки (#1157): CTA страницы владельца вели на ideav.ru/excel-to-app.html —
// теперь на форму здесь же, в секции #demo. Её рисует отдельный вход сборки
// site-excel/src/home-order.tsx (OrderForm прежнего лендинга, order.php, те же цели).
const homeOrderJs = readdirSync(resolve(dist, 'assets')).find((f) => /^home-order-.*\.js$/.test(f))
if (!homeOrderJs) {
  console.error('dist-excel/assets: нет home-order-*.js — форме на главной нечего монтировать')
  process.exit(1)
}
const homeOrderSection = `<section class="site-section" id="demo"><div class="site-container">
<div id="order-app"></div>
<noscript><p>Форма заявки работает с включённым JavaScript. Пришлите файл <a href="https://t.me/Integrammbot">в телеграм-бот</a> — соберём приложение бесплатно.</p></noscript>
</div></section>`
// Старые адреса прежней главной: якоря спутников (/#ceny, /#keysy…) и CTA
// спутников (/?from=<slug>) ведут к соответствующему блоку новой страницы.
const OLD_ANCHORS = { ceny: 'prices', price: 'prices', keysy: 'examples', 'kak-proishodit': 'how', voprosy: 'security', praktikum: 'demo', zayavka: 'demo', 'excel-form': 'demo', razbor: 'demo', start: 'demo' }
// При приходе (load) — мгновенно: плавная прокрутка через всю страницу к форме
// тянется секунды, а картинки выше ещё сдвигают цель — второй проход её поправляет.
const homeAnchors = `<script>(function(){var M=${JSON.stringify(OLD_ANCHORS)};function go(b){var h=location.hash.slice(1),t=M[h]||(!h&&/[?&]from=/.test(location.search)?'demo':null),el=t&&document.getElementById(t);if(el)el.scrollIntoView({behavior:b||'smooth'})}addEventListener('load',function(){go('instant');setTimeout(function(){go('instant')},400)});addEventListener('hashchange',function(){go()})})()</script>`
const planCss = '<style>.xf-plan-actions{margin-top:auto;display:grid;grid-template-columns:1fr 1fr;gap:8px}.price-card .xf-plan-actions .btn{margin-top:0}@media(max-width:420px){.xf-plan-actions{grid-template-columns:1fr}}</style>'
const homeHead = [
  `<link rel="canonical" href="${escapeAttr(CANONICAL)}" />`,
  `<link rel="icon" href="${BASE}favicon.ico" />`,
  `<meta property="og:image" content="${escapeAttr(CANONICAL)}og/excel-to-app.png" />`,
  metrikaBlock,
  homeGoal,
  homeAnchors,
  planCss,
  `<script type="module" crossorigin src="${BASE}assets/${homeOrderJs}"></script>`,
].filter(Boolean).join('\n')
if (!homeSrc.includes('</head>') || !homeSrc.includes('</body>')) {
  console.error('site-excel/home/index.html: нет </head> или </body> — некуда вставить Метрику и ссылки')
  process.exit(1)
}
// #1161: форма стоит на месте финального блока «Ваши таблицы. Новые возможности.»
// (его кнопка вела на ideav.ru/excel-to-app.html).
const START_OPEN = '<section class="site-section final-section" id="start">'
const startAt = homeSrc.indexOf(START_OPEN)
const startEnd = startAt < 0 ? -1 : homeSrc.indexOf('</section>', startAt) + '</section>'.length
if (startAt < 0 || startEnd < startAt) {
  console.error('site-excel/home/index.html: нет блока #start — некуда поставить форму заявки (#1161)')
  process.exit(1)
}
if (!OWNER_FOOTER.test(homeSrc)) {
  console.error('site-excel/home/index.html: нет <footer class="site-footer"> — некуда поставить подвал (#1169)')
  process.exit(1)
}
// #1180: кнопки карточек «Сколько стоит» вели только в телеграм, а он есть не у всех.
// «Забрать приложение» — две кнопки: заявка через форму и телеграм; «Запуск с нашей
// командой» — форма. Кнопка формы — ссылка на #demo с data-plan: home-order.tsx по
// клику переключает форму на заявку этой карточки (kind=buy), простая #demo — обратно.
const PLAN_CARDS = [
  {
    re: /<a class="btn secondary" href="https:\/\/t\.me\/qdmadept">Получить приложение (<svg[\s\S]*?<\/svg>)<\/a>/,
    html: (arrow) => `<div class="xf-plan-actions"><a class="btn primary" href="#demo" data-plan="app">Оставить заявку ${arrow}</a><a class="btn secondary" href="${escapeAttr(CONTACT_TELEGRAM_URL)}" target="_blank" rel="noopener noreferrer">Написать в Telegram</a></div>`,
  },
  {
    re: /<a class="btn primary" href="https:\/\/t\.me\/qdmadept">Запустить с командой (<svg[\s\S]*?<\/svg>)<\/a>/,
    html: (arrow) => `<a class="btn primary" href="#demo" data-plan="team">Запустить с командой ${arrow}</a>`,
  },
]
let homeBody = homeSrc.slice(0, startAt) + homeOrderSection + homeSrc.slice(startEnd)
for (const card of PLAN_CARDS) {
  if (!card.re.test(homeBody)) {
    console.error(`site-excel/home/index.html: нет кнопки карточки цен ${card.re} — некуда поставить форму (#1180)`)
    process.exit(1)
  }
  homeBody = homeBody.replace(card.re, (_, arrow) => card.html(arrow))
}
const homeHtml = homeBody
  .replace(OWNER_FOOTER, () => homeFooter)
  .replaceAll('"/img/home/', `"${BASE}img/home/`)
  .replaceAll('"https://ideav.ru/excel-to-app.html"', '"#demo"')
  .replace('</head>', () => `${homeHead}\n</head>`)
if (!homeHtml.includes('id="order-app"') || homeHtml.includes('ideav.ru/excel-to-app.html')) {
  console.error('dist-excel/index.html: форма не вставлена или остались ссылки на ideav.ru/excel-to-app.html')
  process.exit(1)
}
writeFileSync(indexPath, homeHtml, 'utf8')
console.log(`✓ dist-excel/index.html — главная #1157 (${homeHtml.length} символов, ссылок на страницы сайта: ${siteLinks.size})`)


function pageHtml(page) {
  const url = CANONICAL + page.dir + '/'
  return `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" href="${BASE}favicon.ico" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <meta name="description" content="${escapeAttr(page.description)}" />
    <link rel="canonical" href="${url}" />
    <meta property="og:type" content="article" />
    <meta property="og:url" content="${url}" />
    <meta property="og:site_name" content="Excel → приложение · Интеграм" />
    <meta property="og:locale" content="ru_RU" />
    <meta property="og:title" content="${escapeAttr(page.title)}" />
    <meta property="og:description" content="${escapeAttr(page.description)}" />
    <meta property="og:image" content="${page.ogImage}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${escapeAttr(page.title)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeAttr(page.title)}" />
    <meta name="twitter:description" content="${escapeAttr(page.description)}" />
    <meta name="twitter:image" content="${page.ogImage}" />
    <title>${escapeAttr(page.title)}</title>
    ${styles.join('\n    ')}
    ${page.jsonLd}
  </head>
  <body>
    <div id="page">${page.body}</div>${page.landing ? `\n    ${landingScript(page.landing)}` : ''}${page.tpl ? `\n    ${tplScript(page.tpl, tplPromise(page.tpl))}\n    ${tplCaptureScript(page.tpl)}` : ''}${page.praktikum ? `\n    ${praktikumScript()}` : ''}${page.program ? `\n    ${programScript(page.program)}` : ''}
    ${metrikaBlock}
  </body>
</html>
`
}

/**
 * Встроенный скрипт посадочной (issue #657). Внешних скриптов, кроме Метрики,
 * на страницах нет (раздел 11.4 ТЗ), поэтому две вещи делаются здесь:
 *   • UTM-метки и yclid из адреса посадочной дописываются к кнопкам CTA —
 *     форма главной получает и метки, и `from=<slug>`;
 *   • клик по CTA — цель Метрики `landing_cta` с адресом страницы.
 */
function landingScript(slug) {
  const goal = METRIKA_ID
    ? `try{ym(${METRIKA_ID},'reachGoal','landing_cta',{page:${JSON.stringify(slug)}})}catch(e){}`
    : ''
  return `<script>(function(){var q=new URLSearchParams(location.search),k=[];q.forEach(function(v,n){if(/^utm_|^yclid$/.test(n))k.push([n,v])});document.querySelectorAll('a[data-cta]').forEach(function(a){var u=new URL(a.getAttribute('href'),location.href);k.forEach(function(x){u.searchParams.set(x[0],x[1])});a.href=u.href;a.addEventListener('click',function(){${goal}})})})()</script>`
}

/**
 * Встроенный скрипт страницы «нужна табличка» (issue #790). Цели воронки —
 * раздел 5 плана template-seekers-plan.md:
 *   • `tpl_view` — загрузка страницы;
 *   • `tpl_download` — клик по «Скачать Excel» (оплачиваемая цель Директа):
 *     только после жеста и 2,5 с на странице (как looksHuman() в
 *     site-excel/src/conversion.ts) и не больше раза за визит; иначе
 *     `tpl_download_blocked`, за которую Директ не платит. `tpl_demo_open` — по
 *     «Открыть онлайн» (обе кнопки: первый экран и блок боли);
 *   • `tpl_own` — клик по «Сделать копию шаблона» (#1270, оплачиваемая цель
 *     Директа, средняя ступень): та же проверка на человека, что у
 *     `tpl_download`, валидная форма и непустой контакт, один раз за сессию
 *     на шаблон. В заявку из демо записываем from=demo471. Сохранение даёт `lead`;
 *   • UTM и yclid из адреса дописываются к ссылкам на онлайн-версию и
 *     главную — как у посадочных; клик по главной шлёт `landing_cta`;
 *   • форма `kind=copy` отправляется fetch'ем; цель `lead` — только если сервер
 *     сохранил заявку (`saved` в ответе; honeypot отвечает `ok` без него), та же,
 *     что у главной формы: заявка на копию и есть заявка. Без JS форма
 *     уходит обычным POST — order.php его принимает.
 */
function tplScript(slug, promise) {
  const s = JSON.stringify(slug)
  const g = METRIKA_ID ? `function g(n,p){try{ym(${METRIKA_ID},'reachGoal',n,p)}catch(e){}}` : 'function g(){}'
  // #1273: счётчик стоит последним в body (#657). К DOMContentLoaded очередь ym уже создана.
  const view = METRIKA_ID ? `addEventListener('DOMContentLoaded',function(){g('tpl_view',{page:${s}})},{once:true})` : ''
  const lead = METRIKA_ID
    ? `g('lead',{source:${JSON.stringify(`tpl-copy-${slug}`)},page:${s},dwell_ms:Date.now()-t})`
    : ''
  const okMsg = JSON.stringify(`Принято. ${promise} — придёт сообщение на указанный контакт.`)
  return `<script>(function(){var t=Date.now();${g};var q=new URLSearchParams(location.search),k=[];q.forEach(function(v,n){if(/^utm_|^yclid$/.test(n))k.push([n,v])});document.querySelectorAll('a[data-tpl-demo],a[data-cta]').forEach(function(a){var u=new URL(a.getAttribute('href'),location.href);k.forEach(function(x){u.searchParams.set(x[0],x[1])});a.href=u.href});document.querySelectorAll('a[data-tpl-demo]').forEach(function(a){a.addEventListener('click',function(){g('tpl_demo_open',{page:${s}})})});var hg=false;['pointerdown','pointermove','touchstart','keydown','wheel','scroll'].forEach(function(e){addEventListener(e,function(v){if(v.isTrusted)hg=true},{passive:true})});var dk='tpl_dl_'+${s},dd=false;try{dd=sessionStorage.getItem(dk)==='1'}catch(e){}document.querySelectorAll('a[data-tpl-download]').forEach(function(a){a.addEventListener('click',function(){var n=document.querySelector('[data-tpl-next]');if(n)n.hidden=false;var w=Date.now()-t;if(!hg||w<2500||navigator.webdriver){g('tpl_download_blocked',{page:${s},dwell_ms:w});return}if(dd)return;dd=true;try{sessionStorage.setItem(dk,'1')}catch(e){}g('tpl_download',{page:${s},dwell_ms:w})})});document.querySelectorAll('a[data-cta]').forEach(function(a){a.addEventListener('click',function(){g('landing_cta',{page:${s}})})});${view};var f=document.querySelector('form[data-tpl-form]');if(!f)return;var uf=f.querySelector('input[name=utm]');
  if(uf){
    var tags=k.map(function(x){return x[0]+'='+x[1]});
    if(q.get('from')==='demo471')tags.push('from=demo471');
    uf.value=tags.join(' ');
  }
  var ow=f.querySelector('button[data-tpl-own]');
  var ownKey='tpl_own_'+${s},ownSent=false;
  try{ownSent=sessionStorage.getItem(ownKey)==='1'}catch(e){}
  if(ow)ow.addEventListener('click',function(){
    var w=Date.now()-t;
    if(ownSent||!hg||w<2500||navigator.webdriver||!f.checkValidity())return;
    var contact=f.querySelector('input[name=contact]');
    if(!contact||!contact.value.trim())return;
    ownSent=true;
    try{sessionStorage.setItem(ownKey,'1')}catch(e){}
    g('tpl_own',{page:${s},dwell_ms:w});
  });
  f.addEventListener('submit',function(e){e.preventDefault();var m=f.querySelector('[data-tpl-msg]');var b=f.querySelector('button[type=submit]');if(b)b.disabled=true;fetch(f.action,{method:'POST',body:new FormData(f)}).then(function(r){return r.json()}).then(function(j){if(j&&j.ok){if(j.saved){${lead}};f.reset();if(m){m.textContent=${okMsg};m.hidden=false;m.className='text-sm font-medium text-emerald-800'}}else{if(m){m.textContent=(j&&j.error)||'Не отправилось — напишите в телеграм @Integrammbot.';m.hidden=false;m.className='text-sm font-medium text-red-700'}if(b)b.disabled=false}}).catch(function(){f.submit()})})})()</script>`
}

/**
 * Контакт за шаблон, A/B (bl#1187). Ветка — на браузер: случайно 50/50 при
 * первом визите, хранится в localStorage `tpl_ab`; `?ab=A|B` в адресе — для
 * проверки руками. Ветка уходит в параметры визита Метрики (`tpl_ab`).
 *   • A — файл скачивается как раньше, после клика по «Скачать Excel»
 *     появляется блок [data-tpl-capture]: почта или Telegram, по желанию;
 *   • B — клик по «Скачать Excel» перехватывается на фазе захвата (до
 *     обработчиков tplScript: ни `tpl_download`, ни блока «следующий шаг»),
 *     вместо файла — тот же блок: файл придёт письмом или ботом.
 * Цели (новые, не оплачиваемые Директом): `tpl_gate` — B перехватил
 * скачивание, `tpl_capture_show`, `tpl_capture_email` — письмо со ссылкой
 * ушло, `tpl_capture_tg` — переход в бота. Платные `tpl_download` и `lead`
 * здесь не шлются. Если почта не ушла (503 или сеть) — открывается прямая
 * ссылка на файл: человека без шаблона не оставляем.
 */
function tplCaptureScript(slug) {
  const s = JSON.stringify(slug)
  const ym = METRIKA_ID
    ? `function g(n,p){try{ym(${METRIKA_ID},'reachGoal',n,p)}catch(e){}}function pv(v){try{ym(${METRIKA_ID},'params',{tpl_ab:v})}catch(e){}}`
    : 'function g(){}function pv(){}'
  return `<script>(function(){var c=document.querySelector('[data-tpl-capture]');if(!c)return;${ym}var v=new URLSearchParams(location.search).get('ab');if(v!=='A'&&v!=='B'){try{v=localStorage.getItem('tpl_ab')}catch(e){}if(v!=='A'&&v!=='B'){v=Math.random()<0.5?'A':'B';try{localStorage.setItem('tpl_ab',v)}catch(e){}}}addEventListener('DOMContentLoaded',function(){pv(v)},{once:true});var P={page:${s},ab:v};var f=c.querySelector('form[data-tpl-lead]'),m=c.querySelector('[data-tpl-lead-msg]'),d=c.querySelector('a[data-tpl-direct]'),x=c.querySelector('[data-tpl-capture-text]'),tg=c.querySelector('a[data-tpl-tg]');f.querySelector('input[name=ab]').value=v;var q=new URLSearchParams(location.search),k=[];q.forEach(function(w,n){if(/^utm_|^yclid$/.test(n))k.push(n+'='+w)});f.querySelector('input[name=utm]').value=k.join(' ');if(x)x.textContent=x.getAttribute(v==='B'?'data-text-b':'data-text-a');if(tg){tg.href+='_'+v;tg.addEventListener('click',function(){g('tpl_capture_tg',P)})}var sh=false;function show(){if(sh)return;sh=true;c.hidden=false;g('tpl_capture_show',P)}if(v==='B'){var fr=document.querySelector('[data-tpl-free]');if(fr)fr.hidden=true;document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[data-tpl-download]');if(!a)return;e.preventDefault();e.stopPropagation();g('tpl_gate',P);show();c.scrollIntoView({behavior:'smooth',block:'center'})},true)}else{document.querySelectorAll('a[data-tpl-download]').forEach(function(a){a.addEventListener('click',show)})}function say(t,ok){m.textContent=t;m.hidden=false;m.className='text-sm font-medium '+(ok?'text-emerald-800':'text-red-700')}f.addEventListener('submit',function(e){e.preventDefault();var b=f.querySelector('button[type=submit]');b.disabled=true;var st=0;fetch(f.action,{method:'POST',body:new FormData(f)}).then(function(r){st=r.status;return r.json()}).then(function(j){if(j&&j.ok){if(j.message){g('tpl_capture_email',P);say(j.message,true)}else{say('Готово.',true)}}else{say((j&&j.error)||'Не отправилось.',false);b.disabled=false;if(st>=500&&d)d.hidden=false}}).catch(function(){say('Не отправилось — скачайте файл по ссылке ниже.',false);b.disabled=false;if(d)d.hidden=false})})})()</script>`
}

/**
 * Двухэтапная целевая кнопка практикума (issue #668) — та же защита от
 * скликивания, что у `signup_click` на главной (site-excel/src/conversion.ts):
 *   • кнопки [data-pk-open] видны только с JS и лишь раскрывают блок;
 *   • целевая ссылка [data-pk-go] лежит в <template> и появляется в разметке
 *     только после первого клика;
 *   • клик по ней шлёт `praktikum_click`, если в сессии был настоящий
 *     (isTrusted) жест, страница прожила 2,5 с и это не webdriver, иначе —
 *     `praktikum_blocked`. Директ платит только за первую.
 * UTM и yclid из адреса страницы дописываются к ссылке, как у посадочных.
 */
function praktikumScript() {
  const goal = METRIKA_ID
    ? `try{ym(${METRIKA_ID},'reachGoal',ok?'praktikum_click':'praktikum_blocked',{dwell_ms:Date.now()-t})}catch(e){}`
    : ''
  return `<script>(function(){var t=Date.now(),h=false;['pointerdown','pointermove','touchstart','keydown','wheel','scroll'].forEach(function(n){addEventListener(n,function(e){if(e.isTrusted)h=true},{passive:true})});var q=new URLSearchParams(location.search),k=[];q.forEach(function(v,n){if(/^utm_|^yclid$/.test(n))k.push([n,v])});var slot=document.getElementById('pk-step2'),tpl=document.getElementById('pk-step2-tpl'),btns=document.querySelectorAll('[data-pk-open]');function open(){if(!slot.firstChild){slot.appendChild(tpl.content.cloneNode(true));var a=slot.querySelector('a[data-pk-go]'),u=new URL(a.getAttribute('href'),location.href);k.forEach(function(x){u.searchParams.set(x[0],x[1])});a.href=u.href;a.addEventListener('click',function(){var ok=h&&!navigator.webdriver&&Date.now()-t>=2500;${goal}})}btns.forEach(function(b){b.hidden=true});slot.scrollIntoView({behavior:'smooth',block:'center'})}btns.forEach(function(b){b.hidden=false;b.addEventListener('click',open)})})()</script>`
}

/**
 * Цель страниц рекрутинга (issue #674), двухэтапная, как у практикума:
 *   • кнопка [data-program-open] видна только с JS и лишь раскрывает блок;
 *   • ссылки заявки [data-program-go] (телеграм, почта) лежат в <template>
 *     и появляются в разметке только после первого клика;
 *   • клик по ним шлёт `<slug>_click`, если в сессии был настоящий (isTrusted)
 *     жест, страница прожила 2,5 с и это не webdriver, иначе — `<slug>_blocked`,
 *     за которую Директ не платит.
 * Ссылки ведут наружу (t.me, mailto), поэтому UTM к ним не дописываются — их
 * видно в визите. Без счётчика скрипт всё равно нужен: он раскрывает блок.
 */
function programScript(slug) {
  const goal = METRIKA_ID
    ? `try{ym(${METRIKA_ID},'reachGoal',${JSON.stringify(slug)}+(ok?'_click':'_blocked'),{via:a.getAttribute('data-program-go'),dwell_ms:Date.now()-t})}catch(e){}`
    : ''
  return `<script>(function(){var t=Date.now(),h=false;['pointerdown','pointermove','touchstart','keydown','wheel','scroll'].forEach(function(n){addEventListener(n,function(e){if(e.isTrusted)h=true},{passive:true})});var slot=document.getElementById('program-step2'),tpl=document.getElementById('program-step2-tpl'),btns=document.querySelectorAll('[data-program-open]');function open(){if(!slot.firstChild){slot.appendChild(tpl.content.cloneNode(true));slot.querySelectorAll('a[data-program-go]').forEach(function(a){a.addEventListener('click',function(){var ok=h&&!navigator.webdriver&&Date.now()-t>=2500;${goal}})})}btns.forEach(function(b){b.hidden=true});slot.scrollIntoView({behavior:'smooth',block:'center'})}btns.forEach(function(b){b.hidden=false;b.addEventListener('click',open)})})()</script>`
}

const written = [indexPath]
const pages = [...renderStaticPages(CANONICAL), ...renderLandingPages(CANONICAL, landings, tplPages), ...renderTplPages(CANONICAL, tplPages, landings)]

/** Обещание по сроку копии — уходит в сообщение об успехе формы (issue #790). */
const tplPromise = slug => tplPages.find(p => p.slug === slug)?.copyPromise ?? 'Ссылка придёт на указанный контакт'
for (const page of pages) {
  const dir = resolve(dist, page.dir)
  mkdirSync(dir, { recursive: true })
  const file = resolve(dir, 'index.html')
  const html = pageHtml(page)
  writeFileSync(file, html, 'utf8')
  written.push(file)
  const words = page.landing ? `, ${countWords(page.body)} слов` : ''
  console.log(`✓ dist-excel/${page.dir}/index.html — ${page.path}${words}`)
  if (page.landing && !(page.body.includes('data-cta') && page.body.includes(CTA_LABEL))) {
    console.error(`dist-excel/${page.dir}/index.html: нет текста CTA «${CTA_LABEL}»`)
    process.exit(1)
  }
}

// ── Битые внутренние ссылки (раздел 11.2 ТЗ) ────────────────────────────────
// Каждый href, начинающийся с пути сайта, должен вести на файл в dist-excel.
// Якорь и параметры отбрасываются: проверяется сам адрес страницы.
const broken = []
const links = new Map()
for (const file of written) {
  const html = readFileSync(file, 'utf8')
  links.set(file, [])
  for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
    if (!href.startsWith(BASE) || href.startsWith('//')) continue
    const path = href.slice(BASE.length).replace(/[?#].*$/, '')
    const target = path === '' || path.endsWith('/') ? resolve(dist, path, 'index.html') : resolve(dist, path)
    if (!existsSync(target)) broken.push(`${file.slice(dist.length + 1)} → ${href}`)
    else links.get(file).push(target)
  }
}
// Сироты (#806): страница, до которой не дойти по ссылкам от главной, видна
// только из рекламы и карты сайта — посетитель сайта о ней не узнает.
const home = resolve(dist, 'index.html')
const reached = new Set([home])
for (const queue = [home]; queue.length > 0;) {
  for (const t of links.get(queue.shift()) ?? []) if (!reached.has(t)) { reached.add(t); queue.push(t) }
}
const orphans = written.filter(f => !reached.has(f))
if (orphans.length > 0) {
  console.error(`Страницы, недостижимые по ссылкам от главной (${orphans.length}):\n  - ${orphans.map(f => f.slice(dist.length + 1)).join('\n  - ')}`)
  process.exit(1)
}
if (broken.length > 0) {
  console.error(`Битые внутренние ссылки (${broken.length}):\n  - ${broken.join('\n  - ')}`)
  process.exit(1)
}
console.log(`✓ внутренние ссылки: ${written.length} страниц, битых нет`)

rmSync(entryOut, { force: true })
