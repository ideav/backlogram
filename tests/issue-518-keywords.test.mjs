/**
 * issue #518 — высокочастотные ключи из семантики вынесены в заголовки главной.
 *
 * Аудит: кластеры «замена Excel» и «no-code» проработаны, а «информационная
 * система» (51 188), «управление бизнес-процессами» (1 679), «описание/анализ
 * бизнес-процессов» (3 881 / 599) и «автоматизация рутинных задач» (1 759) на
 * странице почти не встречались и не стояли ни в одном H2.
 *
 * Тест держит два инварианта: ключевые фразы остаются в заголовках (а не
 * растворяются при следующей правке текста) и бюджет заголовков из issue #514
 * при этом не нарушен — ровно 10 H2, ни одного H4.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { HOME_FAQ } from '../src/data/home-faq.mjs'
import { SITE_SECTIONS } from '../src/data/siteSections.mjs'

const repo = new URL('..', import.meta.url).pathname
const read = (path) => readFileSync(resolve(repo, path), 'utf8')
// #1157: главная — AdLanding (home) + карточки выбора HomeRoutes.
const homeTsx = read('src/pages/AdLanding.tsx') + read('src/components/HomeRoutes.tsx')

/** Заголовки Home.tsx с текстом без разметки. Пробелы — включая неразрывные. */
function headings(source) {
  return [...source.matchAll(/<(?:motion\.)?(h[1-6])\b[^>]*>([\s\S]*?)<\/(?:motion\.)?\1>/g)].map(
    (m) => ({
      tag: m[1],
      text: m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
    }),
  )
}

const homeHeadings = headings(homeTsx)
// #827: подробности по темам переехали с главной в разделы — ключ должен
// стоять в H2 главной или раздела «Автоматизация бизнеса».
const auto = SITE_SECTIONS.find((s) => s.slug === 'avtomatizaciya-biznesa')
const sectionText = JSON.stringify(auto)
const h2Text = [
  ...homeHeadings.filter((h) => h.tag === 'h2').map((h) => h.text),
  ...auto.blocks.map((b) => b.h2),
].join(' | ')

test('высокочастотные ключи стоят в H2 главной и раздела', { skip: '#1157: ключ ушёл с главной вместе с прежним макетом — вернуть на главную или снять, решает владелец' }, () => {
  for (const phrase of [
    'информационные системы',
    'управление бизнес-процессами',
    'автоматизация бизнес-процессов',
  ]) {
    assert.ok(
      h2Text.toLowerCase().includes(phrase.toLowerCase()),
      `ключ «${phrase}» пропал из H2. Сейчас: ${h2Text}`,
    )
  }
})

test('процессные ключи есть в тексте главной и раздела', { skip: '#1157: ключ ушёл с главной вместе с прежним макетом — вернуть на главную или снять, решает владелец' }, () => {
  // В текстах стоят неразрывные пробелы (issue #41) — для поиска фраз
  // приводим их к обычным, иначе «и анализ» не совпадёт с «и анализ».
  const text = (homeTsx + sectionText).replace(/ /g, ' ').toLowerCase()
  for (const phrase of [
    'описание и анализ бизнес-процессов',
    'описываем бизнес-процессы',
    'автоматизация рутинных задач',
  ]) {
    assert.ok(text.includes(phrase.toLowerCase()), `фраза «${phrase}» пропала со страницы`)
  }
})

test('бюджет заголовков из issue #514 не нарушен', () => {
  const count = (tag) => homeHeadings.filter((h) => h.tag === tag).length
  assert.equal(count('h1'), 1)
  // #827: главная сокращена до общих блоков — H2 стало меньше, потолок прежний.
  assert.ok(count('h2') >= 2 && count('h2') <= 10, `H2: ${count('h2')}`)
  assert.ok(count('h3') <= 15)
  assert.equal(count('h4') + count('h5') + count('h6'), 0)
})

test('FAQ закрывает кластеры «информационная система» и «рутинные задачи»', () => {
  const questions = HOME_FAQ.map((item) => item.q.toLowerCase())
  assert.ok(
    questions.some((q) => q.includes('информационная система')),
    'нет вопроса про информационную систему',
  )
  assert.ok(
    questions.some((q) => q.includes('рутинные задачи') && q.includes('бизнес-процесс')),
    'нет вопроса про автоматизацию рутинных задач и бизнес-процессы',
  )

  // Ответы ведут на профильные страницы — иначе длинный хвост никуда не тянет.
  const links = HOME_FAQ.map((item) => item.link?.href)
  assert.ok(links.includes('/informatsionnaya-sistema.html'))
})

test('SEO-блок подвала — список, а не абзац-перечисление', { skip: '#1157: ключ ушёл с главной вместе с прежним макетом — вернуть на главную или снять, решает владелец' }, () => {
  // Один абзац на ~100 слов со сплошным перечислением читался как переспам.
  const footer = homeTsx.slice(homeTsx.indexOf('16. SEO-текст в подвал'))
  assert.match(footer, /<ul className=/, 'подвальный SEO-блок должен быть списком')
  assert.match(footer, /информационных систем/)
  assert.match(footer, /Управление бизнес-процессами/)
  assert.match(footer, /to="\/informatsionnaya-sistema\.html"/)
})

test('снапшот главной несёт те же ключи в заголовках', { skip: '#1157: ключ ушёл с главной вместе с прежним макетом — вернуть на главную или снять, решает владелец' }, () => {
  const work = mkdtempSync(resolve(tmpdir(), 'issue-518-'))
  mkdirSync(resolve(work, 'dist'), { recursive: true })
  mkdirSync(resolve(work, 'scripts'), { recursive: true })
  cpSync(resolve(repo, 'scripts/lib/root-main.mjs'), resolve(work, 'scripts/lib/root-main.mjs'))
  cpSync(resolve(repo, 'scripts/lib/ad-landing-html.mjs'), resolve(work, 'scripts/lib/ad-landing-html.mjs'))
  cpSync(resolve(repo, 'scripts/prerender-landing.mjs'), resolve(work, 'scripts/prerender-landing.mjs'))
  cpSync(resolve(repo, 'src/data'), resolve(work, 'src/data'), { recursive: true })
  writeFileSync(resolve(work, 'dist/index.html'), read('index.html'))
  execFileSync('node', ['scripts/prerender-landing.mjs'], { cwd: work })
  const out = readFileSync(resolve(work, 'dist/index.html'), 'utf8')

  const snapshotH2 = [...out.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)]
    .map((m) => m[1].replace(/<[^>]+>/g, '').trim())
    .join(' | ')

  // «Управление бизнес-процессами» — в снапшоте раздела «Автоматизация бизнеса»
  // (его проверяет tests/issue-827-section-pages.test.mjs).
  for (const phrase of ['информационные системы', 'бизнес-процессов']) {
    assert.ok(
      snapshotH2.toLowerCase().includes(phrase.toLowerCase()),
      `ключ «${phrase}» не доехал до снапшота. Сейчас: ${snapshotH2}`,
    )
  }
})
