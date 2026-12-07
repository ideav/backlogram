import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Имя реального клиента не должно попадать в тексты сайтов и справки.
// Адреса (/keysy/atex/, uc-atex-N.png) остаются: их менять нельзя, чтобы не ломать ссылки.
const ROOTS = ['site-excel/src', 'src/data/help', 'src/data/knowledgeBase.ts', 'blog-v2/src/content']
const NAME = /(?<![a-zа-яё])(атех|атэх|атекс|ateh\d*|atex|a-tex)(?![a-zа-яё])/gi
const ADDRESSES = [/\/keysy\/atex\//g, /uc-atex-\d\.png/g]

function files(p) {
  if (statSync(p).isFile()) return [p]
  return readdirSync(p).flatMap((n) => files(join(p, n)))
}

test('в текстах сайтов и справки нет имени реального клиента', () => {
  const hits = []
  for (const root of ROOTS) {
    for (const f of files(root)) {
      if (!/\.(ts|tsx|mjs|md|mdx|json)$/.test(f)) continue
      let text = readFileSync(f, 'utf8')
      for (const a of ADDRESSES) text = text.replace(a, '')
      for (const m of text.matchAll(NAME)) hits.push(`${f}: ${m[0]}`)
    }
  }
  assert.deepEqual(hits, [])
})
