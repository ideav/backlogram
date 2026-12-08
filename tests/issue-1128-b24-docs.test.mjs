// backlogram #1128 (типовое ТЗ) и #1129 (разбор «почему нельзя в Битрикс24»): md → public/bitrix24/*.html + PDF.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { DOCS, mdToHtml } from '../scripts/build-b24-docs.mjs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('страницы и PDF собраны из md', () => {
  for (const d of DOCS) {
    assert.ok(existsSync(new URL(`../${d.md}`, import.meta.url)), d.md)
    const html = read(`public/bitrix24/${d.slug}.html`)
    assert.match(html, new RegExp(`<link rel="canonical" href="https://ideav.ru/bitrix24/${d.slug}.html">`))
    assert.match(html, new RegExp(`href="/bitrix24/${d.slug}.pdf"`))
    assert.ok(existsSync(new URL(`../public/bitrix24/${d.slug}.pdf`, import.meta.url)), `${d.slug}.pdf`)
    assert.match(read('public/sitemap.xml'), new RegExp(`<loc>https://ideav.ru/bitrix24/${d.slug}.html</loc>`))
  }
})

test('метки ТЗ ведут на существующие разделы разбора', () => {
  const tz = read('public/bitrix24/tipovoe-tz.html')
  const why = read('public/bitrix24/pochemu-nelzya.html')
  const anchors = [...tz.matchAll(/class="lbl" href="\/bitrix24\/pochemu-nelzya\.html#([^"]+)"/g)].map((m) => m[1])
  assert.ok(anchors.length >= 39, `меток ${anchors.length}`)
  for (const a of new Set(anchors)) assert.ok(why.includes(`id="${a}"`), a)
  assert.doesNotMatch(tz.replace(/<a class="lbl"[^>]*>\[[^\]]+\]<\/a>/g, ''), /\[(Объёмы|Архитектура|Безопасность|Обновления|Ограничения|Стоимость)\]/)
})

test('о себе — только утверждённые цены и формулировки', () => {
  const why = read('docs/bitrix24/pochemu-nelzya-v-bitrix24.md')
  assert.match(why, /1 650/)
  assert.match(why, /в 2–3 раза дешевле/)
  for (const p of ['docs/bitrix24/tipovoe-tz.md', 'docs/bitrix24/pochemu-nelzya-v-bitrix24.md']) {
    const t = read(p)
    assert.doesNotMatch(t, /Integram/, `${p}: бренд кириллицей`)
    assert.doesNotMatch(t, /\b(30|40|15) ?%[^.]*партн/i, `${p}: партнёрских процентов нет`)
  }
})

test('mdToHtml: таблицы, вложенные списки, ссылки', () => {
  const { html, toc } = mdToHtml('# Т\n\n## Раз\n\n- a\n  - b\n\n| x | y |\n|---|---|\n| 1 | [s](https://e.ru) |')
  assert.match(html, /<ul><li>a<ul><li>b<\/li><\/ul><\/li><\/ul>/)
  assert.match(html, /<td><a href="https:\/\/e.ru" target="_blank" rel="noopener">s<\/a><\/td>/)
  assert.deepEqual(toc.map((t) => t.id), ['раз'])
})
