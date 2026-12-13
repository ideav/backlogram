/**
 * #1182: вверху формы «Пришлите Excel — получите приложение» — выбор: файл в
 * телеграм-бот одной кнопкой ИЛИ форма ниже (телеграм есть не у всех).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const read = (p) => readFileSync(join(root, p), 'utf8')
const landing = read('site-excel/src/Landing.tsx')

test('обе формы демонстрации включают быстрый путь в телеграм', () => {
  for (const [file, src] of [['Landing.tsx', landing], ['home-order.tsx', read('site-excel/src/home-order.tsx')]]) {
    const demo = src.slice(src.indexOf("'Пришлите Excel — получите приложение'"))
    const props = demo.slice(0, demo.indexOf('/>'))
    assert.match(props, /\bquickTelegram\b/, `${file}: форма демонстрации без quickTelegram`)
    assert.doesNotMatch(src, /Удобнее в мессенджере\?/, `${file}: старая приписка под формой осталась`)
  }
})

test('блок стоит над полями: кнопка в бот, затем разделитель «или заполните форму»', () => {
  const form = landing.slice(landing.indexOf('<form onSubmit={submit}'))
  const quick = form.indexOf('data-quick-telegram')
  assert.ok(quick > 0, 'нет блока data-quick-telegram')
  assert.ok(quick < form.indexOf('name="name"'), 'блок телеграма должен быть выше полей')
  const block = form.slice(quick, form.indexOf('name="name"'))
  assert.match(block, /href=\{TELEGRAM_BOT_URL\}/)
  assert.match(block, /Отправить Excel в Telegram/)
  assert.match(block, /или заполните форму/)
  assert.match(block, /reachGoal\(GOALS\.telegramChoice/)
})

test('клик по боту — отдельная цель-наблюдение tg_bot_click', () => {
  assert.match(read('site-excel/src/conversion.ts'), /telegramChoice: 'tg_bot_click'/)
})

test('в форме нет выбора «приложение / практикум»: практикум — только по адресу #praktikum', () => {
  assert.doesNotMatch(landing, /format-choice|DEMO_FORMATS|onFormat/)
  assert.match(landing, /export const PRAKTIKUM_FORM = \{/)
  assert.match(read('site-excel/src/home-order.tsx'), /window\.location\.hash === '#praktikum' \? 'praktikum' : 'demo'/)
})
