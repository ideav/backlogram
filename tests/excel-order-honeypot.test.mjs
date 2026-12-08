// Ловушка формы заявки excel-to-app (08.12.2026): поле `website` заполнял сам
// встроенный браузер приложения Яндекса, живая заявка молча пропадала, а
// страница всё равно слала цель `lead` — и Директ платил за пустоту.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const orderPhp = read('site-excel/public/order.php')
const intakePhp = read('site-excel/public/order-intake.php')
const landing = read('site-excel/src/Landing.tsx')
const tplPage = read('site-excel/src/pages/TplPage.tsx')
const prerender = read('scripts/prerender-site-excel.mjs')

test('поле ловушки не называется так, чтобы его заполняло автозаполнение', () => {
  for (const [name, src] of [['Landing.tsx', landing], ['TplPage.tsx', tplPage]]) {
    assert.ok(src.includes('name="hp_extra"'), `${name}: новое имя поля`)
    assert.ok(!src.includes('name="website"'), `${name}: старое имя убрано`)
  }
  // Старые страницы в кэше шлют `website` — сервер проверяет оба имени.
  assert.match(orderPhp, /\$data\['hp_extra'\][\s\S]{0,80}\$data\['website'\]/)
})

test('срабатывание ловушки пишется в журнал, а не выбрасывается', () => {
  const trap = orderPhp.slice(orderPhp.indexOf("if ($trap !== '')"))
  const block = trap.slice(0, trap.indexOf('order_respond('))
  assert.ok(block.includes('order_trap_log('), 'журнал до ответа')
  assert.ok(block.includes("'contact'"), 'контакт сохраняется')
  assert.match(orderPhp, /function order_trap_log\(/)
})

test('ответ ловушки без saved, ответы сохранённой заявки — с saved', () => {
  const trap = orderPhp.slice(orderPhp.indexOf("if ($trap !== '')"))
  assert.match(trap.slice(0, trap.indexOf('}\n')), /order_respond\(200, \['ok' => true\]\)/)
  const tail = orderPhp.slice(orderPhp.indexOf('order_spool_save('))
  const ok200 = tail.match(/order_respond\(200, [^;]+;/g)
  assert.ok(ok200 && ok200.length >= 2)
  for (const r of ok200) assert.ok(r.includes("'saved' => true"), r)
  const intakeOk = intakePhp.match(/'payload' => \[\s*'ok'\s*=> true[^\]]*\]/g) ?? []
  assert.ok(intakeOk.length >= 2)
  for (const r of intakeOk) assert.ok(r.includes("'saved'"), r)
})

test('цель lead уходит только за сохранённую заявку', () => {
  const at = landing.indexOf('reachGoal(GOALS.lead,')
  assert.ok(landing.lastIndexOf('if (payload.saved)', at) > landing.lastIndexOf('if (!response.ok', at))
  assert.ok(prerender.includes('if(j.saved){${lead}}'), 'страница шаблона')
})
