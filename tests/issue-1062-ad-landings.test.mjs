// Рекламные лендинги «Автоматизация по вашим правилам» (backlogram#1062).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  AD_BLOCKS, AD_DIRECTIONS, AD_FAQ, AD_LANDINGS, AD_RESULTS, adLandingById, adLandingBySlug,
} from '../src/data/adLandings.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (p) => readFileSync(root + p, 'utf8')

// Размеры PNG из IHDR / WebP VP8 — чтобы width/height в данных не врали (CLS).
function imageSize(p) {
  const b = readFileSync(root + 'public' + p)
  if (p.endsWith('.png')) return [b.readUInt32BE(16), b.readUInt32BE(20)]
  const chunk = b.toString('ascii', 12, 16)
  if (chunk === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
  if (chunk === 'VP8L') {
    const bits = b.readUInt32LE(21)
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]
  }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
}

test('варианты: уникальные id и slug, блоки из списка, без повторов', () => {
  assert.ok(AD_LANDINGS.length >= 2, 'для A/B нужно не меньше двух вариантов')
  assert.equal(new Set(AD_LANDINGS.map((l) => l.id)).size, AD_LANDINGS.length)
  assert.equal(new Set(AD_LANDINGS.map((l) => l.slug)).size, AD_LANDINGS.length)
  for (const l of AD_LANDINGS) {
    assert.match(l.slug, /^[a-z0-9-]+$/)
    assert.equal(adLandingBySlug(l.slug), l)
    assert.equal(l.h1.length, 2)
    assert.ok(l.blocks.length >= 4, `${l.id}: мало блоков`)
    assert.equal(new Set(l.blocks).size, l.blocks.length, `${l.id}: блок повторяется`)
    for (const b of l.blocks) assert.ok(AD_BLOCKS.includes(b), `${l.id}: неизвестный блок ${b}`)
    assert.ok(l.blocks.includes('faq'), `${l.id}: нет FAQ`)
  }
})

test('мета в пределах выдачи: title ≤ 70, description ≤ 160', () => {
  for (const l of AD_LANDINGS) {
    assert.ok(l.seoTitle.length <= 70, `${l.id}: title ${l.seoTitle.length}`)
    assert.ok(l.metaDescription.length <= 160, `${l.id}: description ${l.metaDescription.length}`)
  }
})

test('slug не занят другими страницами сайта', () => {
  const router = read('src/router.tsx')
  for (const l of AD_LANDINGS) {
    assert.ok(!existsSync(root + `public/${l.slug}.html`), `${l.slug}: есть файл в public`)
    assert.equal(router.split(`'${l.slug}.html'`).length - 1, 0, `${l.slug}: занят другим маршрутом`)
  }
})

test('направления ведут на существующие варианты', () => {
  for (const d of AD_DIRECTIONS) assert.ok(adLandingById(d.id), `нет варианта ${d.id}`)
})

test('картинки существуют, размеры в данных совпадают с файлами', () => {
  const shots = [...AD_LANDINGS.map((l) => l.shot), ...AD_RESULTS.cases]
  for (const s of shots) {
    assert.ok(existsSync(root + 'public' + s.image), `нет файла ${s.image}`)
    assert.deepEqual(imageSize(s.image), [s.width, s.height], s.image)
  }
})

test('в «Реальных результатах» нет непроверенных процентов из макета', () => {
  // Цифры макета (-70 %, +22 %, -40 %) клиентом не подтверждены — до подтверждения не публикуем.
  for (const c of AD_RESULTS.cases) {
    for (const f of c.facts) assert.doesNotMatch(`${f.value} ${f.text}`, /%/, `${c.title}: ${f.value}`)
  }
  assert.ok(AD_FAQ.items.length >= 3)
})

test('маршруты, сборка, подписи заявок; noindex-страницы вне sitemap и llms.txt', () => {
  const router = read('src/router.tsx')
  assert.match(router, /AD_LANDINGS\.flatMap/)
  // #1157: шаблон — он же главная, поэтому импортируется в основной бандл.
  assert.match(router, /import AdLanding from '\.\/pages\/AdLanding'/)
  const build = JSON.parse(read('package.json')).scripts.build
  const at = build.indexOf('prerender-ad-landings.mjs')
  assert.ok(at > 0 && at < build.indexOf('prerender-landing.mjs'), 'пререндер должен идти до prerender-landing.mjs')
  const php = read('public/telegram-notify.php')
  const sitemap = read('public/sitemap.xml')
  const llms = read('public/llms.txt')
  for (const l of AD_LANDINGS) {
    assert.match(php, new RegExp(`'ad-${l.id}'\\s*=>`), `нет подписи источника ad-${l.id}`)
    assert.ok(!sitemap.includes(l.slug), `${l.slug} в sitemap`)
    assert.ok(!llms.includes(l.slug), `${l.slug} в llms.txt`)
  }
})

test('крючки первого экрана (python2node#1547): 2–4 коротких фразы, без процентов', () => {
  const withHooks = AD_LANDINGS.filter((l) => l.hooks)
  assert.ok(withHooks.length >= 5, 'варианты с триггерными фразами')
  for (const l of withHooks) {
    assert.ok(l.hooks.length >= 2 && l.hooks.length <= 4, `${l.id}: ${l.hooks.length} крючков`)
    for (const h of l.hooks) {
      assert.ok(h.length <= 48, `${l.id}: длинный крючок «${h}»`)
      assert.doesNotMatch(h, /%/, `${l.id}: процент в крючке`)
    }
  }
})
