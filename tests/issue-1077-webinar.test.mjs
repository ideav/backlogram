// #1077: сценарий бесплатного вебинара «Из Excel в приложение» и страница записи.
// Регистрация идёт механизмом эфиров (efir-mail.php): свой источник vebinar-excel.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const PAGE = 'public/vebinar/excel-v-prilozhenie.html'
const ICS = 'public/vebinar/excel-v-prilozhenie-2026-12-17.ics'

test('страница записи: noindex, форма шлёт источник vebinar-excel в telegram-notify.php', () => {
  const html = read(PAGE)
  assert.ok(html.includes('<meta name="robots" content="noindex, nofollow">'))
  assert.ok(html.includes("source: 'vebinar-excel'"))
  assert.ok(html.includes("fetch('/telegram-notify.php'"))
  for (const f of ['name="name"', 'name="email"', 'name="phone"', 'name="company"', 'name="tool"']) {
    assert.ok(html.includes(f), f)
  }
  assert.ok(html.includes("reachGoal', 'efir_reg', { webinar: 'excel' }"), 'цель — после ответа сервера')
  assert.ok(html.indexOf("res.ok !== true") < html.indexOf("reachGoal', 'efir_reg'"))
  assert.ok(html.includes('href="/privacy.html"'))
})

test('страница записи: таймлайн эфира — старт агента на 10-й минуте, результат на 45-й', () => {
  const html = read(PAGE)
  assert.ok(html.includes('<span class="min">10:00</span>'))
  assert.ok(html.includes('<span class="min">45:00–60:00</span>'))
  assert.ok(html.includes('@Integrammbot'))
})

test('дата эфира одна: таймер страницы, чипы, файл календаря', () => {
  const html = read(PAGE)
  assert.ok(html.includes("new Date('2026-12-17T11:00:00+03:00')"))
  assert.ok(html.includes('17 декабря 2026') && html.includes('11:00–12:00 МСК'))
  assert.ok(html.includes('href="excel-v-prilozhenie-2026-12-17.ics"'))
  assert.ok(existsSync(new URL(`../${ICS}`, import.meta.url)))
  const ics = read(ICS)
  assert.ok(ics.includes('DTSTART:20261217T080000Z') && ics.includes('DTEND:20261217T090000Z'))
  assert.ok(ics.includes('UID:vebinar-excel-20261217@ideav.ru'))
})

test('telegram-notify.php: источник вебинара — регистрация, письма только у текущего эфира', () => {
  const src = read('public/telegram-notify.php')
  assert.match(src, /\$REGISTRATION_SOURCES = \['efir', 'vebinar-excel'\];/)
  assert.ok(src.includes("'vebinar-excel'       => 'Вебинар «Из Excel в приложение»: регистрация'"))
  assert.ok(src.includes("$EFIR_CURRENT_SOURCE  = efir_config()['source'];"))
  const gate = src.indexOf('if ($source === $EFIR_CURRENT_SOURCE)')
  assert.ok(gate > 0 && gate < src.indexOf('efir_send_confirmation('), 'подтверждение — только текущему эфиру')
  assert.ok(src.includes("$tool     = trim($data['tool']     ?? '');"))
  assert.ok(src.includes("'tool'     => $tool,"), 'поле tool — в списке участников')
  assert.ok(read('public/registrations-export.php').includes("'tool' => 'Учёт сейчас'"))
})

test('сценарий: 60 минут, бот на 10:00, результат на 45:00, план Б по истории чата', () => {
  const md = read('docs/webinar-excel-to-app/scenario.md')
  for (const s of ['60 минут', '### 10:00 · Старт бота', '### 45:00–55:00 · Результат', 'план Б', 'по истории чата',
    'ai-agent4trans.pdf', 'Блок 1: простые примеры', 'Блок 2: связи, расчёты, роли', 'Блок 3: ИИ-агент в рабочем приложении']) {
    assert.ok(md.includes(s), s)
  }
})
