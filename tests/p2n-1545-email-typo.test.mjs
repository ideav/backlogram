import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

// python2node#1545: заявка с «annakonstantinowa0705@mail.кг» — mail.ru, набранный
// в русской раскладке. filter_var такой адрес не принимает, заявка ушла мимо
// подтверждения, и прислать результат было некуда. Теперь формы его не берут.

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

function check(contacts) {
  const lib = join(root, 'public', 'intake-mail.php').replace(/\\/g, '/')
  const shared = join(root, 'public', 'intake-shared.php').replace(/\\/g, '/')
  const script = [
    `require '${shared}';`,
    `require '${lib}';`,
    `$in = json_decode(stream_get_contents(STDIN), true);`,
    `echo json_encode(array_map('intake_email_typo', $in), JSON_UNESCAPED_UNICODE);`,
  ].join('\n')
  const out = execFileSync('php', ['-r', script], {
    input: JSON.stringify(contacts),
    encoding: 'utf8',
    env: { ...process.env, SYSTEMROOT: process.env.SYSTEMROOT },
    windowsHide: true,
  })
  return JSON.parse(out)
}

test('русская раскладка в домене — подсказка с исправленным адресом', () => {
  const [anna, full] = check(['annakonstantinowa0705@mail.кг', 'ivan@ьфшдюкг'])
  assert.match(anna, /русской раскладке/)
  assert.match(anna, /annakonstantinowa0705@mail\.ru\?/)
  assert.match(full, /ivan@mail\.ru\?/)
})

test('битый адрес с @ — ошибка без выдуманной подсказки', () => {
  const [noTld, cyr] = check(['ivan@gmail', 'ivan@ЯНДЕКС.КГ'])
  assert.match(noTld, /Проверьте адрес почты/)
  assert.match(cyr, /Проверьте адрес почты/)
  assert.doesNotMatch(cyr, /Может быть/)
})

test('телефон, телеграм, рабочая почта, «почта или телеграм», почта.рф — проходят', () => {
  const res = check(['ivan@mail.ru', '@ivan', '+7 900 000-00-00', 'ivan@mail.ru или @ivan', 'ivan@почта.рф', ''])
  assert.deepEqual(res, [null, null, null, null, null, null])
})

test('страж стоит в обеих формах сразу после проверки «контакт пуст»', () => {
  const order = read('site-excel/public/order.php')
  const guard = order.indexOf('intake_email_typo($contact)')
  assert.ok(guard > 0 && guard < order.indexOf('order_confirm_needed('), 'order.php: до подтверждения адреса')
  assert.ok(order.indexOf("require_once __DIR__ . '/order-intake.php'") < guard, 'order.php: библиотека подключена до вызова')
  const intake = read('public/excel-to-app.php')
  const g2 = intake.indexOf('intake_email_typo($contact)')
  assert.ok(g2 > 0 && g2 < intake.indexOf('intake_is_email($contact)'), 'excel-to-app.php: до подтверждения адреса')
})
