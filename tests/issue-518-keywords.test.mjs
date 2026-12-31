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
import { fileURLToPath } from 'node:url'
import { HOME_FAQ } from '../src/data/home-faq.mjs'
import { footerNavGroups, staticNavLinks } from '../src/data/nav.mjs'
import { SITE_SECTIONS } from '../src/data/siteSections.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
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

// #1157: главная стала лендингом «по вашим правилам» — ключи прежней главной
// живут пунктами подвала (на каждой странице) и в статическом блоке ссылок.
const KEYS = [
  'Информационные системы без кода',
  'Автоматизация бизнес-процессов',
  'Управление бизнес-процессами',
  'Описание и анализ бизнес-процессов',
  'Автоматизация рутинных задач',
]

test('ключи прежней главной — пунктами подвала с рабочими ссылками', () => {
  const links = footerNavGroups.flatMap((g) => g.links)
  const ids = new Map(SITE_SECTIONS.map((s) => [`/${s.slug}.html`, new Set(s.blocks.map((b) => b.id))]))
  for (const key of KEYS) {
    const link = links.find((l) => l.name === key)
    assert.ok(link, `в подвале нет пункта «${key}»`)
    assert.ok(!link.more, `«${key}» не должен прятаться под «Ещё…»`)
    const [page, id] = link.href.split('#')
    if (id) assert.ok(ids.get(page)?.has(id), `«${key}»: нет блока #${id} в ${page}`)
  }
  // Пункты с собственным адресом попадают и в сырой HTML (статический блок ссылок).
  const names = staticNavLinks().map((l) => l.name)
  for (const key of ['Автоматизация бизнес-процессов', 'Управление бизнес-процессами', 'Описание и анализ бизнес-процессов']) {
    assert.ok(names.includes(key), `«${key}» нет в статическом блоке ссылок`)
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

