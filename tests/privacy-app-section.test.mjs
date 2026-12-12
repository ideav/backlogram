// Одна политика на ideav.ru/privacy.html для сайта, сервиса и приложения для Android.
// Раньше ideav/crm выкладывал в тот же вебрут свой privacy.html (политика приложения,
// crm#5814) и затирал сайтовую политику по 152-ФЗ, на которую ведут галочки согласия форм.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PRIVACY_SECTIONS, PRIVACY_META, PRIVACY_INTRO } from '../src/data/privacy.mjs'

const text = (s) => s.blocks.map((b) => b.p ?? b.list.join(' ')).join(' ')

test('политика покрывает приложение: FCM, PIN, удаление учётной записи, данные в РФ', () => {
  const app = PRIVACY_SECTIONS.find((s) => s.id === 'servis-i-prilozhenie')
  assert.ok(app, 'нет раздела про сервис и приложение')
  const t = text(app)
  for (const needle of ['Firebase Cloud Messaging', 'трансграничная', 'PIN', 'care@integram.io', 'территории Российской Федерации', 'Android']) {
    assert.ok(t.includes(needle), `в разделе нет «${needle}»`)
  }
  assert.match(PRIVACY_INTRO, /Android/)
})

test('нумерация разделов сплошная, ссылки «раздел N» указывают на существующие разделы', () => {
  PRIVACY_SECTIONS.forEach((s, i) => assert.ok(s.h.startsWith(`${i + 1}. `), s.h))
  const all = PRIVACY_SECTIONS.map(text).join(' ')
  for (const m of all.matchAll(/раздел[а-я]* (\d+)/g)) {
    assert.ok(Number(m[1]) <= PRIVACY_SECTIONS.length, `ссылка на несуществующий раздел ${m[1]}`)
  }
  assert.equal(PRIVACY_META.updatedISO, '2026-12-12') // #1173: согласие вынесено в /soglasie.html
})
