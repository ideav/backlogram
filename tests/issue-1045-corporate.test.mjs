// issue #1045 — «Корпоративным клиентам и партнёрам»: плашка под ценами на
// /uslugi.html и в блоках цен разделов, секция на integram.io/#tariffs после
// «Тарифов для хранения ваших данных», отдельная форма (source=corporate) →
// Telegram + письмо на почту.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CORPORATE_OFFER } from '../src/data/services.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (p) => readFileSync(join(root, p), 'utf8')
const hasPhp = spawnSync('php', ['--version'], { stdio: 'ignore' }).error === undefined
const skip = !hasPhp && 'php не найден в PATH'

test('CORPORATE_OFFER: вечные лицензии, много серверов, обособленные проекты', () => {
  const text = CORPORATE_OFFER.features.join(' ')
  assert.match(text, /Вечные лицензии/)
  assert.match(text, /множество серверов/)
  assert.match(text, /Обособленные проекты/)
  assert.equal(CORPORATE_OFFER.id, 'corporate')
  assert.equal(CORPORATE_OFFER.source, 'corporate')
})

test('uslugi: плашка под карточками цен, форма — своя, с источником corporate', () => {
  const page = read('src/pages/Services.tsx')
  assert.ok(page.indexOf('<CorporateOffer anchor') > page.indexOf('SERVICES.map('), 'плашка не под ценами')
  assert.ok(page.indexOf('<CorporateOffer anchor') < page.indexOf('Как заказать и оплатить'))
  const comp = read('src/components/CorporateOffer.tsx')
  assert.ok(comp.includes('serverSource={O.source}'), 'источник не уходит на сервер')
  assert.ok(comp.includes('window.location.hash'), '#corporate не открывает форму')
  assert.ok(read('src/pages/SiteSection.tsx').includes('<CorporateOffer'), 'нет плашки в блоках цен разделов')
  const form = read('src/components/LeadForm.tsx')
  assert.ok(form.includes("if (serverSource) data.set('source', serverSource)"))
})

test('uslugi: пререндер несёт плашку с якорем #corporate', () => {
  const work = mkdtempSync(resolve(tmpdir(), 'issue-1045-'))
  mkdirSync(resolve(work, 'dist'), { recursive: true })
  cpSync(resolve(root, 'scripts/lib/root-main.mjs'), resolve(work, 'scripts/lib/root-main.mjs'))
  cpSync(resolve(root, 'scripts/prerender-uslugi.mjs'), resolve(work, 'scripts/prerender-uslugi.mjs'))
  cpSync(resolve(root, 'src/data'), resolve(work, 'src/data'), { recursive: true })
  writeFileSync(resolve(work, 'dist/index.html'), read('index.html'))
  execFileSync('node', ['scripts/prerender-uslugi.mjs'], { cwd: work })
  const out = readFileSync(resolve(work, 'dist/uslugi.html'), 'utf8')
  assert.ok(out.includes('id="corporate"'))
  assert.ok(out.includes(CORPORATE_OFFER.title))
  assert.ok(out.includes('href="#corporate"'))
  assert.ok(out.indexOf(CORPORATE_OFFER.title) < out.indexOf('Как заказать и оплатить'))
})

test('integram.io: секция сразу после «Тарифов для хранения», ведёт на форму ideav.ru', () => {
  const html = read('integram.io/index.html')
  const storage = html.indexOf('Тарифы для хранения ваших данных')
  const corp = html.indexOf('id="corporate"')
  const faq = html.indexOf('<div class="faq m-section">')
  assert.ok(storage > 0 && corp > storage && corp < faq, 'секция не между тарифами хранения и FAQ')
  assert.ok(html.includes('href="https://ideav.ru/uslugi.html#corporate"'))
  const section = html.slice(corp, faq)
  assert.match(section, /Вечные лицензии/)
  assert.match(section, /множество серверов/)
  assert.match(section, /Обособленные проекты/)
})

test('telegram-notify.php: источник corporate подписан и дублируется письмом после ответа', () => {
  const src = read('public/telegram-notify.php')
  assert.ok(src.includes("require_once __DIR__ . '/lead-mail.php'"))
  assert.match(src, /'corporate'\s*=>/)
  const block = src.slice(src.indexOf('lead_mail_sources()'))
  assert.ok(block.indexOf('fastcgi_finish_request') < block.indexOf('lead_mail_send('), 'письмо до ответа посетителю')
  assert.ok(src.indexOf('lead_mail_sources()') < src.indexOf('intake_spool_save('), 'письмо не зарегистрировано до выхода в обходном пути')
  const lib = read('public/lead-mail.php')
  assert.ok(lib.includes('intake_mail_send_operators('))
  assert.ok(!/\bmail\s*\(/.test(lib.replace(/intake_mail_send\(/g, '').replace(/lead_mail\w*\(/g, '')), 'прямой вызов mail()')
  assert.ok(read('public/telegram-config.example.php').includes("'LEAD_MAIL_TO'"))
})

test('lead-mail.php: письмо на LEAD_MAIL_TO, Reply-To — email клиента', { skip }, () => {
  const lint = spawnSync('php', ['-l', join(root, 'public/lead-mail.php')], { encoding: 'utf8' })
  assert.equal(lint.status, 0, lint.stdout + lint.stderr)
  const r = spawnSync('php', [join(root, 'tests/fixtures/lead-mail-run.php')], {
    encoding: 'utf8', env: { ...process.env, LEAD_MAIL_TO: 'sales@example.org', INTAKE_MAIL_DUPLICATE_TO: 'off' },
  })
  assert.equal(r.status, 0, r.stderr)
  const res = JSON.parse(r.stdout)
  assert.deepEqual(res.ok, [true, true])
  assert.deepEqual(res.sources, ['corporate'])
  const [a, b] = res.sent
  assert.equal(a.to, 'sales@example.org')
  assert.match(a.headers, /Reply-To: anna@example\.com/)
  assert.match(a.body, /Компания: ООО Ромашка/)
  assert.match(a.body, /Задача:\r\n10 серверов\r\nзакрытый контур/)
  assert.ok(!a.body.includes('Телефон'), 'пустое поле попало в письмо')
  assert.ok(!b.headers.includes('Reply-To: @anna_tg'), 'Telegram-ник ушёл в Reply-To')
  assert.ok(!res.sent[2].headers.includes('Bcc:'), 'Bcc на адрес получателя — письмо дважды')
  assert.match(res.sent[3].headers, /Bcc: boss@example\.org/)
})

test('lead-mail.php: копия заявки и на drynny@mail.ru (#1050)', { skip }, () => {
  const run = (env) => {
    const r = spawnSync('php', [join(root, 'tests/fixtures/lead-mail-run.php')], { encoding: 'utf8', env: { ...process.env, ...env } })
    assert.equal(r.status, 0, r.stderr)
    return JSON.parse(r.stdout).sent
  }
  // Живой конфиг задаёт LEAD_MAIL_TO одним адресом — дубль всё равно уходит.
  const sent = run({ LEAD_MAIL_TO: 'welcome@ideav.ru' })
  assert.deepEqual(sent.slice(0, 2).map((m) => m.to), ['welcome@ideav.ru', 'drynny@mail.ru'])
  assert.match(sent[1].headers, /Reply-To: anna@example.com/)
  // Список через запятую, повтор дубля не плодит второе письмо.
  const list = run({ LEAD_MAIL_TO: 'sales@example.org, DRYNNY@mail.ru' })
  assert.deepEqual(list.slice(0, 2).map((m) => m.to), ['sales@example.org', 'drynny@mail.ru'])
  assert.notEqual(list[2].to, 'drynny@mail.ru')
})

test('Reply-To писем клиентам по умолчанию — оба ящика (#1050)', () => {
  assert.ok(read('public/intake-mail.php').includes("'INTAKE_MAIL_REPLY_TO', 'welcome@ideav.ru, drynny@mail.ru'"))
})

test('order.php лендингов: ORDER_EMAIL_TO + дубль drynny@mail.ru (#1050)', () => {
  for (const f of ['site-en/public/order.php', 'site-finmo/public/order.php', 'site-mvp/public/order.php']) {
    const src = read(f)
    assert.ok(src.includes("$to = order_mail_recipients(order_config('ORDER_EMAIL_TO'));"), f)
    assert.ok(src.includes("order_config('ORDER_EMAIL_DUPLICATE', 'drynny@mail.ru')"), f)
  }
})
