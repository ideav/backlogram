import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// ideav/crm#6065: помощник https://ideav.ru/mfo/app — мини-приложение Telegram-бота @ideav_finhelp_bot.
// Веб-клиенты Telegram открывают его во фрейме, а общие заголовки вебрута (python2node#1142) пускают во фрейм
// только свой домен и Вебвизор — Telegram показывал «ideav.ru refused to connect». Исключение — только для
// /mfo/app: остальной сайт по-прежнему не встраивается чужими доменами.

const repo = fileURLToPath(new URL('..', import.meta.url))
const htaccess = readFileSync(process.env.HTACCESS_PATH || resolve(repo, 'public/.htaccess'), 'utf8')

/** Блоки <If "условие"> … </If> с директивами Header внутри. */
function ifBlocks(text) {
  const out = []
  let cur = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const open = line.match(/^<If\s+"(.*)">$/i)
    if (open) { cur = { cond: open[1], headers: [] }; continue }
    if (/^<\/If>/i.test(line)) { if (cur) out.push(cur); cur = null; continue }
    if (cur) {
      const m = line.match(/^Header\s+always\s+(set|unset)\s+(\S+)(?:\s+"([^"]*)")?/i)
      if (m) cur.headers.push({ op: m[1].toLowerCase(), name: m[2].toLowerCase(), value: m[3] || '' })
    }
  }
  return out
}

/** Условие вида %{THE_REQUEST} =~ m!…! → проверка строки запроса «GET <uri> HTTP/1.1».
    Именно THE_REQUEST: страницы базы переписываются на index.php, и REQUEST_URI в <If> уже /index.php. */
function requestMatcher(cond) {
  const m = cond.match(/^%\{THE_REQUEST\}\s*=~\s*m!(.*)!$/)
  if (!m) return null
  assert.ok(!m[1].includes('!'), 'разделитель «!» внутри выражения сломает .htaccess (500 на весь сайт)')
  const re = new RegExp(m[1])
  return uri => re.test('GET ' + uri + ' HTTP/1.1')
}

const blocks = ifBlocks(htaccess).filter(b => b.headers.some(h => h.name === 'content-security-policy'))

function cspFor(uri) {
  const b = blocks.find(x => requestMatcher(x.cond)?.(uri))
  return b ? b.headers.find(h => h.name === 'content-security-policy' && h.op === 'set')?.value : null
}

test('/mfo/app пускает во фрейм веб-клиенты Telegram, сохраняя self и Вебвизор', () => {
  const csp = cspFor('/mfo/app')
  assert.ok(csp, 'для /mfo/app нет своего frame-ancestors')
  const src = csp.replace(/^frame-ancestors\s+/, '').split(/\s+/)
  assert.ok(src.includes("'self'"))
  assert.ok(src.includes('https://web.telegram.org'))
  assert.ok(src.some(s => /webvisor\.com$/.test(s)))
  assert.ok(!src.includes('*') && !src.includes('https:'))
})

test('условие — по исходной строке запроса, а не по REQUEST_URI', () => {
  assert.ok(blocks.length, 'нет блока <If> с CSP')
  for (const b of blocks) assert.ok(requestMatcher(b.cond), 'условие не по THE_REQUEST: ' + b.cond)
  assert.ok(cspFor('/mfo/app?a=e30'), 'ссылка с параметрами')
})

test('исключение не распространяется на остальной сайт и на другие страницы базы mfo', () => {
  for (const uri of ['/', '/mfo/', '/mfo/requests', '/mfo/table/476', '/my/', '/blog/', '/mfo/application', '/xmfo/app'])
    assert.equal(cspFor(uri), null, uri)
})
