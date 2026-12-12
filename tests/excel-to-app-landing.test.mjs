import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

const pageSource = read('../src/pages/ExcelToApp.tsx')
const routerSource = read('../src/router.tsx')
const homeSource = read('../src/pages/Home.tsx')
const headerSource = read('../src/components/Header.tsx')
const sitemapSource = read('../public/sitemap.xml')
const backendSource = read('../public/excel-to-app.php')

test('the /excel-to-app.html route is registered and renders ExcelToApp', () => {
  // Страница грузится лениво (code-splitting, issue #451), а не статическим импортом.
  assert.match(routerSource, /const ExcelToApp = lazy\(\(\) => import\('\.\/pages\/ExcelToApp'\)\)/)
  assert.match(
    routerSource,
    /path:\s*'excel-to-app\.html',\s*\n\s*element:\s*<ExcelToApp \/>/,
    'router should map excel-to-app.html to <ExcelToApp />',
  )
})

test('the landing collects files, a topic and a contact', () => {
  // Multiple file upload restricted to spreadsheet formats.
  assert.match(pageSource, /type="file"/)
  assert.match(pageSource, /multiple/)
  assert.match(pageSource, /const ACCEPTED_EXTENSIONS = \[[^\]]*'\.xlsx'/)
  // Topic and contact inputs.
  assert.match(pageSource, /name="topic"/)
  assert.match(pageSource, /name="contact"/)
})

test('the landing validates files, topic and contact before submitting', () => {
  assert.match(pageSource, /Прикрепите хотя бы один Excel-файл\./)
  assert.match(pageSource, /Опишите тематику будущего приложения\./)
  assert.match(pageSource, /Укажите контакт/)
})

test('the landing shows distinct success and error screens', () => {
  assert.match(pageSource, /formState === 'success'/)
  assert.match(pageSource, /Заявка принята!/)
  // crm#5072: после «Заявка принята!» — явно, что заявку надо подтвердить в почте.
  assert.match(pageSource, /Теперь подтвердите заявку в почте/)
  assert.match(pageSource, /сборка приложения не начнётся/)
  assert.match(pageSource, /formState === 'error'/)
})

test('the landing posts to the A2 handler with file attachments', () => {
  assert.match(pageSource, /const SUBMIT_ENDPOINT = '\/excel-to-app\.php'/)
  assert.match(pageSource, /new FormData\(\)/)
  assert.match(pageSource, /payload\.append\('files\[\]', file, file\.name\)/)
  assert.match(pageSource, /fetch\(SUBMIT_ENDPOINT, \{/)
})

test('the landing uses the same SmartCaptcha flow as the CTA form', () => {
  // Lazily requested, skipped for idb_* visitors — identical guard to Home.tsx.
  assert.match(
    pageSource,
    /if \(!CAPTCHA_CLIENT_KEY \|\| !isCaptchaRequested \|\| idbCookieFound\) return/,
  )
  assert.match(pageSource, /function hasIdbCookie\(\): boolean/)
  assert.match(
    pageSource,
    /document\.cookie\.split\(';'\)\.some\(c => c\.trimStart\(\)\.startsWith\('idb_'\)\)/,
  )
  assert.match(
    pageSource,
    /\{CAPTCHA_CLIENT_KEY && !idbCookieFound && isCaptchaRequested && \(/,
  )
  assert.match(pageSource, /smartcaptcha\.yandexcloud\.net\/captcha\.js/)
  assert.match(pageSource, /captcha_token/)
})

test('the landing offers the @Integrammbot Telegram shortcut next to the upload CTA', () => {
  // Issue #355: a faster, alternative path for visitors who already use Telegram.
  assert.match(pageSource, /const TELEGRAM_BOT_URL = 'https:\/\/t\.me\/Integrammbot'/)
  assert.match(pageSource, /href=\{TELEGRAM_BOT_URL\}/)
  assert.match(pageSource, /Открыть в Telegram-боте/)
  assert.match(pageSource, /@Integrammbot/)
})

test('the landing sells the paid process analysis as the next step', () => {
  assert.match(pageSource, /const ANALYSIS_PRICE = '20 000 ₽'/)
  const section = pageSource.match(/<section\s+id="razbor"\s+className="([^"]+)"/)
  assert.ok(section, 'expected an offer section with id="razbor"')
  assert.match(section[1], /(?:^|\s)scroll-mt-\d+(?:\s|$)/)
  assert.match(pageSource, /Разбор процесса/)
  assert.match(pageSource, /\{ANALYSIS_PRICE\}/)
})

test('the landing no longer advertises the retail self-serve tariffs', () => {
  // Розничные 1 950 / 5 950 ₽/мес уводили разговор от проекта к коробке.
  // Оплата 12 500 ₽ живёт только в секции за якорем #12500 и здесь не проверяется.
  assert.doesNotMatch(pageSource, /1 ?950 рублей в месяц/)
  assert.doesNotMatch(pageSource, /5950 рублей в месяц/)
})

test('the landing file limits stay within what the backend accepts', () => {
  // Расхождение молча роняло заявку уже после загрузки: браузер пропускал файл,
  // сервер его отбивал.
  const landingMax = pageSource.match(/const MAX_FILE_BYTES = (\d+) \* 1024 \* 1024/)
  const backendMax = backendSource.match(/INTAKE_UPLOAD_MAX_BYTES',\s*\(string\)\s*\((\d+) \* 1024 \* 1024\)/)
  assert.ok(landingMax, 'expected MAX_FILE_BYTES on the landing')
  assert.ok(backendMax, 'expected the INTAKE_UPLOAD_MAX_BYTES default in the backend')
  assert.ok(
    Number(landingMax[1]) <= Number(backendMax[1]),
    `landing allows ${landingMax[1]} MB but the backend default accepts ${backendMax[1]} MB`,
  )

  const landingExt = pageSource.match(/const ACCEPTED_EXTENSIONS = \[([^\]]+)\]/)
  const backendExt = backendSource.match(/INTAKE_ALLOWED_EXT',\s*'([^']+)'/)
  assert.ok(landingExt, 'expected ACCEPTED_EXTENSIONS on the landing')
  assert.ok(backendExt, 'expected the INTAKE_ALLOWED_EXT default in the backend')
  const allowed = backendExt[1].split(',').map(s => s.trim())
  for (const raw of landingExt[1].split(',')) {
    const ext = raw.trim().replace(/^'\./, '').replace(/'$/, '')
    if (!ext) continue
    assert.ok(allowed.includes(ext), `landing accepts .${ext} but the backend default rejects it`)
  }
})

test('the landing form anchor has scroll margin for the fixed header', () => {
  const section = pageSource.match(/<section\s+id="excel-form"\s+className="([^"]+)"/)
  assert.ok(section, 'expected a form section with id="excel-form"')
  assert.match(section[1], /(?:^|\s)scroll-mt-\d+(?:\s|$)/)
})

// #827: промо «Загрузите Excel — получите приложение» переехало с главной в
// раздел «Заменить Excel»; главная ведёт в раздел карточкой hero.
test('the Excel section promotes the Excel → app landing', async () => {
  const { SITE_SECTIONS } = await import('../src/data/siteSections.mjs')
  const excel = SITE_SECTIONS.find((s) => s.slug === 'zamena-excel')
  assert.equal(excel.cta.href, 'https://excel-to-app.ru/#demo') // #1157: форма на excel-to-app.ru
  // #1157: с главной на раздел «Excel» ведёт карточка «Выросли из Excel?» → excel-to-app.ru.
  assert.match(read('../src/data/homeRoutes.mjs'), /href: EXCEL_APP_URL/)
})

test('the header links to the Excel → app landing', () => {
  // Пункты меню переехали из разметки Header.tsx в src/data/nav.mjs: тот же
  // список уезжает в статический HTML каждой страницы (issue #627, п. 3).
  assert.match(headerSource, /from '\.\.\/data\/nav'/)
  // #1157: пункт «Excel → приложение» ведёт на excel-to-app.ru.
  assert.match(read('../src/data/nav.mjs'), /\{ name: 'Excel → приложение', href: EXCEL_APP_URL, external: true, target: EXCEL_APP_TARGET \}/)
})

test('the landing is out of the sitemap and redirects to excel-to-app.ru (#1157)', () => {
  assert.doesNotMatch(sitemapSource, /excel-to-app\.html/)
  assert.match(read('../public/.htaccess'), /RewriteRule \^excel-to-app\(\\\.html\)\?\/\?\$ https:\/\/excel-to-app\.ru\/ \[R=301,L\]/)
})
