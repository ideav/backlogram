/**
 * bl#1187: контакт за шаблон — A/B на страницах «нужна табличка», почта с
 * подтверждением, «Лид» в ideav.ru/my, цепочка писем и отписка.
 *
 * Сквозной путь гоняется на `php -S` лендинга и моке API «Лида»
 * (tests/fixtures/tpl-leads-mock.php); письма пишутся файловым транспортом.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import net from 'node:net'

const root = fileURLToPath(new URL('..', import.meta.url))
const landingDir = join(root, 'site-excel/public')
const read = rel => readFileSync(join(root, rel), 'utf8')
const T = { channel: 241826, source: 241830, ab: 241832, confirmed: 241838, consent: 241840, step: 241842, next: 241844, unsub: 241846 }

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })
}

async function waitForPort(port, timeoutMs = 8000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const up = await new Promise(resolve => {
      const sock = net.connect(port, '127.0.0.1')
      sock.on('connect', () => { sock.destroy(); resolve(true) })
      sock.on('error', () => resolve(false))
    })
    if (up) return
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error(`port ${port} did not open in time`)
}

function jsonLines(file) {
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l))
}

function decodeSubject(subject) {
  return subject.split(/\r\n /).map(w => {
    const m = /^=\?UTF-8\?B\?(.*)\?=$/i.exec(w)
    return m ? Buffer.from(m[1], 'base64').toString('utf8') : w
  }).join('')
}

async function startStand(extraEnv = {}) {
  const mockPort = await freePort()
  const appPort = await freePort()
  const workdir = mkdtempSync(join(tmpdir(), 'tpl-contact-'))
  const stateFile = join(workdir, 'leads.json')
  const mailFile = join(workdir, 'mail.log')
  const mockProc = spawn('php', ['-S', `127.0.0.1:${mockPort}`, join(root, 'tests/fixtures/tpl-leads-mock.php')], {
    env: { ...process.env, MOCK_STATE: stateFile },
    stdio: 'ignore',
  })
  const env = {
    ...process.env,
    TMPDIR: workdir,
    TMP: workdir,
    TEMP: workdir,
    LEADS_TOKEN: 'leads-test-key',
    LEADS_API_BASE: `http://127.0.0.1:${mockPort}/my`,
    LEADS_SECRET: 'link-secret',
    INTAKE_SITE_URL: `http://127.0.0.1:${appPort}`,
    TELEGRAM_BOT_TOKEN: '',
    ORDER_EMAIL_TO: '',
    INTAKE_MAIL_TRANSPORT: 'file',
    INTAKE_MAIL_FILE: mailFile,
    ...extraEnv,
  }
  const appProc = spawn('php', ['-S', `127.0.0.1:${appPort}`, '-t', landingDir], { env, stdio: 'ignore' })
  await waitForPort(mockPort)
  await waitForPort(appPort)
  const base = `http://127.0.0.1:${appPort}`
  return {
    base,
    env,
    mail: () => jsonLines(mailFile),
    rows: () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')).rows : {}),
    patch(id, reqs) {
      const s = JSON.parse(readFileSync(stateFile, 'utf8'))
      Object.assign(s.rows[id].reqs, reqs)
      writeFileSync(stateFile, JSON.stringify(s))
    },
    drip: () => execFileSync('php', [join(landingDir, 'tpl-drip.php')], { encoding: 'utf8', env }),
    async submit(fields) {
      const form = new FormData()
      form.set('kind', 'tpl')
      form.set('consent', 'on')
      for (const [k, v] of Object.entries(fields)) form.set(k, v)
      const res = await fetch(`${base}/order.php`, { method: 'POST', body: form, headers: { Referer: `${base}/` } })
      return { status: res.status, json: await res.json() }
    },
    stop() {
      mockProc.kill()
      appProc.kill()
      rmSync(workdir, { recursive: true, force: true })
    },
  }
}

const linkIn = (body, page) => body.match(new RegExp(`https?://\\S+/${page}\\?\\S+`))?.[0]
const post = url => fetch(url, { method: 'POST', redirect: 'manual' })

test('почта за шаблон: письмо → подтверждение → цепочка +2/+5 → отписка', async () => {
  const st = await startStand()
  try {
    const email = `drip-${Date.now()}@example.com`
    const r = await st.submit({ tpl: 'zhurnal-vydachi-materialov', contact: email, ab: 'B', marketing: '1', utm: 'utm_source=yandex' })
    assert.equal(r.status, 200, JSON.stringify(r.json))
    assert.equal(r.json.status, 'pending_confirmation')
    assert.equal(r.json.saved, undefined, 'без saved: платная цель lead не шлётся')

    const [id, row] = Object.entries(st.rows())[0]
    assert.equal(row.val, email)
    assert.equal(row.reqs[T.channel], 'email')
    assert.equal(row.reqs[T.source], 'tpl:zhurnal-vydachi-materialov')
    assert.equal(row.reqs[T.ab], 'B')
    assert.equal(row.reqs[T.confirmed], '', 'до ссылки не подтверждён')
    assert.equal(row.reqs[T.consent], '', 'согласие пишется только после ссылки')

    const confirmMail = st.mail().at(-1)
    assert.equal(confirmMail.to, email)
    assert.match(decodeSubject(confirmMail.subject), /Журнал выдачи материалов/)
    const link = linkIn(confirmMail.body, 'tpl-confirm.php')
    assert.ok(link, confirmMail.body)

    // GET — только кнопка: сканер почты ничего не подтверждает.
    const get = await fetch(link)
    assert.equal(get.status, 200)
    assert.match(await get.text(), /<form method="post"/)
    assert.equal(st.rows()[id].reqs[T.confirmed], '')

    const ok = await post(link)
    assert.equal(ok.status, 200)
    const okHtml = await ok.text()
    assert.match(okHtml, /\/files\/zhurnal-vydachi-materialov\.xlsx/)
    let reqs = st.rows()[id].reqs
    const confirmed = Number(reqs[T.confirmed])
    assert.ok(confirmed > 0)
    assert.ok(Number(reqs[T.consent]) > 0)
    assert.equal(Number(reqs[T.next]), confirmed + 2 * 86400)

    // Повторный клик ничего не сдвигает.
    await post(link)
    assert.equal(st.rows()[id].reqs[T.confirmed], String(confirmed))

    // Крон до срока молчит.
    const before = st.mail().length
    st.drip()
    assert.equal(st.mail().length, before)

    // Срок письма 1.
    st.patch(id, { [T.next]: String(Math.floor(Date.now() / 1000) - 60) })
    st.drip()
    const m1 = st.mail().at(-1)
    assert.equal(st.mail().length, before + 1)
    assert.match(decodeSubject(m1.subject), /без путаницы/)
    assert.match(m1.headers, /List-Unsubscribe: <http:\/\/127\.0\.0\.1:\d+\/tpl-unsub\.php\?l=\d+&s=[0-9a-f]+>/)
    assert.match(m1.headers, /List-Unsubscribe-Post: List-Unsubscribe=One-Click/)
    assert.match(m1.body, /ideav\.ru\/zhurnalvydachi\/table\/466/)
    reqs = st.rows()[id].reqs
    assert.equal(reqs[T.step], '1')
    assert.equal(Number(reqs[T.next]), confirmed + 5 * 86400)

    // Повторный прогон не дублирует письмо.
    st.drip()
    assert.equal(st.mail().length, before + 1)

    // Срок письма 2 — последнее, следующее касание снимается.
    st.patch(id, { [T.next]: String(Math.floor(Date.now() / 1000) - 60) })
    st.drip()
    const m2 = st.mail().at(-1)
    assert.match(decodeSubject(m2.subject), /приложение из вашего файла/)
    assert.match(m2.body, /\?from=zhurnal-vydachi-materialov&utm_source=email/)
    assert.equal(st.rows()[id].reqs[T.step], '2')
    assert.equal(st.rows()[id].reqs[T.next], '')

    // Отписка: GET — кнопка, POST — отметка.
    const unsub = linkIn(m2.body, 'tpl-unsub.php')
    assert.equal((await fetch(unsub)).status, 200)
    assert.equal(st.rows()[id].reqs[T.unsub], '')
    assert.equal((await post(unsub)).status, 200)
    assert.ok(Number(st.rows()[id].reqs[T.unsub]) > 0)

    // Подделанная подпись.
    assert.equal((await fetch(unsub.replace(/s=[0-9a-f]+/, 's=00'))).status, 400)
    assert.equal((await post(link.replace(/m=1/, 'm=0'))).status, 400, 'm подписан')
  } finally {
    st.stop()
  }
})

test('без галочки рассылки — файл есть, цепочки нет; повтор той же почты — та же строка', async () => {
  const st = await startStand()
  try {
    const email = `nomkt-${Date.now()}@example.com`
    assert.equal((await st.submit({ tpl: 'tabel-ucheta-rabochego-vremeni', contact: email, ab: 'A' })).status, 200)
    assert.equal((await st.submit({ tpl: 'tabel-ucheta-rabochego-vremeni', contact: email, ab: 'B' })).status, 200)
    const rows = Object.entries(st.rows())
    assert.equal(rows.length, 1)
    const [id, row] = rows[0]
    assert.equal(row.reqs[T.ab], 'A', 'ветка первого визита не перезаписывается')
    const link = linkIn(st.mail().at(-1).body, 'tpl-confirm.php')
    assert.match(link, /m=0/)
    assert.equal((await post(link)).status, 200)
    const reqs = st.rows()[id].reqs
    assert.ok(Number(reqs[T.confirmed]) > 0)
    assert.equal(reqs[T.consent], '')
    assert.equal(reqs[T.next], '')
  } finally {
    st.stop()
  }
})

test('kind=tpl: чужой шаблон, телефон вместо почты, лежащий API', async () => {
  const st = await startStand()
  try {
    assert.equal((await st.submit({ tpl: 'nety-takogo', contact: 'a@example.com' })).status, 400)
    assert.equal((await st.submit({ tpl: 'tabel-ucheta-rabochego-vremeni', contact: '+79990001122' })).status, 400)
    assert.equal((await st.submit({ tpl: 'tabel-ucheta-rabochego-vremeni', contact: 'a@example.com', consent: '' })).status, 400)
  } finally {
    st.stop()
  }
  // API «Лида» не отвечает — 503: страница откроет прямую ссылку на файл.
  const down = await startStand({ LEADS_API_BASE: 'http://127.0.0.1:9/my' })
  try {
    const r = await down.submit({ tpl: 'tabel-ucheta-rabochego-vremeni', contact: `down-${Date.now()}@example.com` })
    assert.equal(r.status, 503)
    assert.equal(down.mail().length, 0)
  } finally {
    down.stop()
  }
})

test('каталог tpl-lib.php совпадает с site-excel/tpl/*.json', () => {
  const php = `require '${join(landingDir, 'tpl-lib.php').replace(/\\/g, '/')}'; echo json_encode(tpl_catalog(), JSON_UNESCAPED_UNICODE);`
  const catalog = JSON.parse(execFileSync('php', ['-r', php], { encoding: 'utf8', cwd: landingDir }))
  const files = readdirSync(join(root, 'site-excel/tpl')).filter(f => f.endsWith('.json'))
  assert.deepEqual(Object.keys(catalog).sort(), files.map(f => f.replace(/\.json$/, '')).sort())
  for (const f of files) {
    const j = JSON.parse(read(`site-excel/tpl/${f}`))
    const c = catalog[j.slug]
    assert.equal(c.name, j.crumb, j.slug)
    assert.equal(c.xlsx, j.xlsx, j.slug)
    assert.equal(c.demo, j.demo, j.slug)
    assert.equal(c.offer, j.nextStep.replace(/^Файл скачан\.\s*/, ''), j.slug)
    assert.ok(existsSync(join(landingDir, j.xlsx)), j.xlsx)
  }
})

test('страница шаблона: блок контакта, отдельная галочка рассылки, скрипт A/B', () => {
  const page = read('site-excel/src/pages/TplPage.tsx')
  assert.match(page, /data-tpl-capture=""\s+hidden/)
  assert.match(page, /name="kind" value="tpl"/)
  assert.match(page, /name="marketing"/)
  assert.doesNotMatch(page, /name="marketing"[^>]*required/, 'согласие на рассылку не обязательно')
  assert.match(page, /t\.me\/Integrammbot\?start=tpl_\$\{page\.slug\}/)
  assert.match(page, /data-tpl-free=""/)

  const pre = read('scripts/prerender-site-excel.mjs')
  assert.match(pre, /tplCaptureScript\(page\.tpl\)/)
  const fn = pre.slice(pre.indexOf('function tplCaptureScript'), pre.indexOf('function praktikumScript'))
  // B перехватывает скачивание до обработчиков tplScript (фаза захвата).
  assert.match(fn, /addEventListener\('click',function\(e\)\{[^}]*closest\('a\[data-tpl-download\]'\)/)
  assert.match(fn, /stopPropagation\(\)/)
  assert.match(fn, /\},true\)/)
  assert.match(fn, /localStorage\.setItem\('tpl_ab'/)
  assert.match(fn, /'params',\{tpl_ab:v\}/)
  for (const goal of ['tpl_gate', 'tpl_capture_show', 'tpl_capture_email', 'tpl_capture_tg']) {
    assert.ok(fn.includes(`'${goal}'`), goal)
  }
  // Платные цели Директа этот скрипт не трогает.
  assert.doesNotMatch(fn, /'tpl_download'|'lead'/)
})

test('order.php знает kind=tpl и уводит его в tpl-lib до проверок заявки', () => {
  const order = read('site-excel/public/order.php')
  assert.match(order, /\['demo', 'express', 'copy', 'buy', 'tpl'\]/)
  const branch = order.indexOf("if ($kind === 'tpl')")
  assert.ok(branch > order.indexOf('excel-order-'), 'после лимита по IP')
  assert.ok(branch < order.indexOf('Приложите файл или напишите'), 'до требования файла/описания')
})
