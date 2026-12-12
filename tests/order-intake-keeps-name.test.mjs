/**
 * order-intake.php подключается из order.php на верхнем уровне, уже после
 * того как имя клиента прочитано в $name. Подключение не должно затирать
 * переменные вызывающего: с 03.12 в заявках стояло «Имя: INTAKE_SITE_URL».
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const landingDir = fileURLToPath(new URL('../site-excel/public', import.meta.url))

test('подключение order-intake.php не меняет $name и $value вызывающего', () => {
  const out = execFileSync('php', ['-r', `$name = 'Анна'; $value = 'v'; require 'order-intake.php'; echo $name, '|', $value;`], {
    cwd: landingDir,
    encoding: 'utf8',
  })
  assert.equal(out, 'Анна|v')
})
