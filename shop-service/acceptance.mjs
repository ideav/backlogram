// Strict offline acceptance. The normal suite also supports partial developer installs.
import { run } from 'node:test'
import { resolve,join } from 'node:path'
import { existsSync,readdirSync } from 'node:fs'

const [xml2,xml3,basic,modules] = process.argv.slice(2)
if (!xml2 || !xml3 || !basic || !modules) {
  console.error('Укажите пути к папкам схем 2.10 и двух вариантов 3.1 и к каталогу исходников двух модулей. См. ACCEPTANCE.md.')
  process.exit(2)
}
for (const path of [join(xml2,'2.10.xsd'),join(xml3,'3.1.xsd'),join(basic,'3.1.xsd'),
  join(modules,'sprint.editor','include.php'),join(modules,'uplab.tilda','include.php')]) {
  if (!existsSync(path)) throw new Error('Не найден файл '+path)
}
// Tests use their own synthetic credentials and transports, including after a restart.
for (const key of Object.keys(process.env)) {
  if (/^(SHOP_|HOSTING_|SMTP_|YOOKASSA_|TEST_CML_)/i.test(key)) delete process.env[key]
}
process.env.TEST_CML_210_DIR=resolve(xml2)
process.env.TEST_CML_31_DIR=resolve(xml3)
process.env.TEST_CML_31_BASIC_DIR=resolve(basic)
process.env.SHOP_TEST_MODULES=resolve(modules)
if (process.platform==='win32') process.env.SHOP_TEST_WSL_PHP='1'

const files = readdirSync(import.meta.dirname).filter(file=>file.endsWith('.test.mjs'))
for (const expected of ['cluster','marketplace','marketplace-vendors','exchange']) {
  if (!files.includes(expected+'.test.mjs')) throw new Error('Отсутствует тест '+expected)
}
let passed=0,failed=0,skipped=0
for await (const {type,data} of run({files:files.map(f=>join(import.meta.dirname,f)),concurrency:4})) {
  if (type==='test:fail') {
    failed++
    console.error('FAIL',data.name,data.details.error)
  } else if (type==='test:pass') {
    if (data.skip || data.todo) {
      skipped++
      console.error('SKIP',data.name,data.skip || data.todo)
    } else {
      passed++
      console.log('OK',data.name)
    }
  } else if (type==='test:diagnostic') console.log(data.message)
}
console.log('Пройдено',passed,'Ошибок',failed,'Пропущено',skipped)
if (failed || skipped || !passed) process.exitCode=1
