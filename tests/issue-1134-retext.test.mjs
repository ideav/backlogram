import test from 'node:test'
import assert from 'node:assert/strict'
import { retext } from '../scripts/direct-b24-retext-1134.mjs'

test('#1134: «до 3 раз» → «в 2–3 раза» во всех формах объявлений', () => {
  assert.equal(retext('Платёж за Битрикс24 — до 3 раз ниже'), 'Платёж за Битрикс24 — в 2–3 раза ниже')
  assert.equal(retext('До 3 раз дешевле'), 'В 2–3 раза дешевле')
  assert.equal(retext('Полная стоимость владения ниже до 3 раз. Калькулятор покажет вашу цифру.'), 'Полная стоимость владения ниже в 2–3 раза. Калькулятор покажет вашу цифру.')
  assert.equal(retext('Уже в 2–3 раза дешевле'), 'Уже в 2–3 раза дешевле')
  assert.equal(retext(undefined), '')
})
