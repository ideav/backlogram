import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// backlogram#1121: на русских страницах мы — «Интеграм», не «Integram».
// Исключения: хэндл бота @Integrammbot, адреса и имена в коде/разметке JSON-LD.
const repo = fileURLToPath(new URL('..', import.meta.url))
const FILES = [
  'public/bitrix24-demo/index.html',
  'public/bitrix24-demo/kak-eto-rabotaet.html',
  'src/data/helpCenter.mjs',
  'src/data/pereezd.mjs',
  'src/lib/pereezdCalc.mjs',
  'src/pages/PereezdBitrix24.tsx',
  'src/pages/ExcelToApp.tsx',
  'scripts/prerender-pereezd.mjs',
]

test('видимых «Integram» латиницей нет (#1121)', () => {
  for (const f of FILES) {
    const text = readFileSync(resolve(repo, f), 'utf8').replace(/Integrammbot/g, '')
    assert.doesNotMatch(text, /Integram(?![-_A-Za-z])/, f)
  }
})
