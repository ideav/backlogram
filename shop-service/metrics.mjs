import { createHash, randomInt, randomUUID } from 'node:crypto'

const lifetime = 30 * 60 * 1000
const capacity = 20000
const bounds = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 30000]

function group(req) {
  const path = req.url.split('?', 1)[0]
  if (path === '/api/orders' && req.method === 'POST') return 'Оформление'
  if (path === '/api/shop' || path === '/api/commerce/quote') return 'Каталог и расчёт'
  if (path.startsWith('/api/commerce/') || path.startsWith('/api/manage-commerce/')) return 'Оплата и доставка'
  if (path.startsWith('/api/')) return 'Прочие API'
  if (/^\/(photo|gallery)\//.test(path) || /\.(?:css|js)$/.test(path)) return 'Ресурсы'
  return 'Страницы и прочие запросы'
}

function bucket() {
  return { count: 0, total: 0, max: 0, errors: 0, failed: 0, aborted: 0, bins: Array(bounds.length + 1).fill(0) }
}

// Only 15 one-minute buckets per fixed route group, never full URLs or client attributes.
function monitor(db, now, clock, transaction) {
  function currentMinute() {
    const minute = Math.floor(now() / 60000)
    db.prepare('DELETE FROM request_latency WHERE minute <= ? OR minute > ?').run(minute - 15, minute)
    return minute
  }
  function observe(req, res) {
    const start = clock()
    const category = group(req)
    function done() {
      res.off('finish', done)
      res.off('close', done)
      if (!db.isOpen) return
      const elapsed = Math.max(0, clock() - start)
      try {
        transaction(db, () => {
          const minute = currentMinute()
          const saved = db.prepare('SELECT summary FROM request_latency WHERE minute=? AND category=?').get(minute, category)
          const row = saved ? JSON.parse(saved.summary) : bucket()
          const index = bounds.findIndex(bound => elapsed <= bound)
          row.bins[index < 0 ? bounds.length : index]++
          row.total += elapsed
          row.max = Math.max(row.max, elapsed)
          row.count++
          if (!res.writableFinished) row.aborted++
          else if (res.statusCode >= 500) row.failed++
          else if (res.statusCode >= 400) row.errors++
          db.prepare('INSERT OR REPLACE INTO request_latency VALUES (?,?,?)').run(minute, category, JSON.stringify(row))
        })
      } catch (error) {
        // An asynchronous response event must not crash the process on a storage error.
        console.error('Latency update failed', error.code ?? error.name)
      }
    }
    res.once('finish', done)
    res.once('close', done)
  }
  function report() {
    currentMinute()
    const all = new Map()
    for (const { category, summary } of db.prepare('SELECT category,summary FROM request_latency').all()) {
      const part = JSON.parse(summary)
      if (!all.has(category)) all.set(category, bucket())
      const row = all.get(category)
      for (const k of ['count', 'total', 'errors', 'failed', 'aborted']) row[k] += part[k]
      row.max = Math.max(row.max, part.max)
      part.bins.forEach((n, i) => { row.bins[i] += n })
    }
    return Array.from(all, ([category, { count, total, max, errors, failed, aborted, bins }]) => {
      let rank = Math.ceil(count * 0.95)
      const index = bins.findIndex(n => (rank -= n) <= 0)
      return { category, count, errors, failed, aborted, max: Math.ceil(max), mean: Math.round(total / count),
        p95: bounds[index] ?? null }
    }).sort((a, b) => b.count - a.count)
  }
  return { observe, report }
}

export function createMetrics(db, { body, check, transaction, requestScoped = false, now = Date.now, clock = () => performance.now(), flip = () => randomInt(2) }) {
  const storage = requestScoped ? 'main' : 'temp'
  db.exec(`
    CREATE TABLE IF NOT EXISTS catalog_runs (
      id INTEGER PRIMARY KEY, started INTEGER NOT NULL, ended INTEGER,
      titleA TEXT NOT NULL, titleB TEXT NOT NULL,
      viewsA INTEGER NOT NULL DEFAULT 0, viewsB INTEGER NOT NULL DEFAULT 0,
      salesA INTEGER NOT NULL DEFAULT 0, salesB INTEGER NOT NULL DEFAULT 0,
      CHECK(salesA <= viewsA AND salesB <= viewsB)
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS one_current_run ON catalog_runs((1)) WHERE ended IS NULL;
    CREATE TABLE IF NOT EXISTS ${storage}.request_latency (
      minute INTEGER NOT NULL, category TEXT NOT NULL, summary TEXT NOT NULL, PRIMARY KEY(minute,category)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS ${storage}.catalog_views (
      digest TEXT PRIMARY KEY, run INTEGER NOT NULL, variant TEXT NOT NULL CHECK(variant IN ('A','B')),
      expires INTEGER NOT NULL, converted INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE INDEX IF NOT EXISTS ${storage}.catalog_expiry ON catalog_views(expires);
  `)
  db.prepare(`INSERT INTO catalog_runs(started,titleA,titleB)
    SELECT ?, 'Каталог', '' WHERE NOT EXISTS(SELECT 1 FROM catalog_runs WHERE ended IS NULL)`).run(now())
  const active = db.prepare('SELECT * FROM catalog_runs WHERE ended IS NULL')
  const perf = monitor(db, now, clock, transaction)
  const digest = key => createHash('sha256').update(key).digest('hex')
  const expire = () => db.prepare('DELETE FROM catalog_views WHERE expires<=?').run(now())
  async function exposure(req) {
    check(req.method === 'POST', 'Метод недоступен.', 405)
    const { key } = await body(req, 512)
    return transaction(db, () => {
      expire()
      const run = active.get()
      if (typeof key === 'string') {
        const previous = db.prepare('SELECT variant FROM catalog_views WHERE digest=? AND run=?').get(digest(key), run.id)
        if (previous) return { key, title: run['title' + previous.variant] }
      }
      if (db.prepare('SELECT count(*) n FROM catalog_views').get().n >= capacity) return { title: run.titleA }
      const variant = run.titleB && flip() ? 'B' : 'A'
      const next = randomUUID()
      db.prepare(`UPDATE catalog_runs SET views${variant}=views${variant}+1 WHERE id=?`).run(run.id)
      db.prepare('INSERT INTO catalog_views(digest,run,variant,expires) VALUES (?,?,?,?)')
        .run(digest(next), run.id, variant, now() + lifetime)
      return { key: next, title: run['title' + variant] }
    })
  }

  // Checkout's transaction also rolls back the anonymous claim if the order fails.
  function convert(key) {
    if (typeof key !== 'string') return
    const run = active.get()
    const entry = db.prepare(`UPDATE catalog_views SET converted=1
      WHERE digest=? AND run=? AND expires>? AND converted=0 RETURNING variant`).get(digest(key), run.id, now())
    if (!entry) return
    const col = 'sales' + entry.variant
    db.prepare(`UPDATE catalog_runs SET ${col}=${col}+1 WHERE id=?`).run(run.id)
  }

  function report() {
    expire()
    return { runs: db.prepare('SELECT * FROM catalog_runs ORDER BY id DESC LIMIT 50').all(), latency: perf.report() }
  }
  async function admin(req) {
    if (req.method === 'GET') return report()
    check(req.method === 'POST', 'Метод недоступен.', 405)
    const data = await body(req, 4096)
    const start = data.action === 'start'
    check(start || data.action === 'stop', 'Проверьте действие.')
    const title = value => {
      check(typeof value === 'string' && value.trim() && value.length <= 120 && !/[\x00-\x1f]/.test(value), 'Укажите заголовок до 120 символов.')
      return value.trim()
    }
    const titleA = title(data.titleA)
    const titleB = start ? title(data.titleB) : ''
    check(titleA !== titleB, 'Заголовки должны различаться.')
    transaction(db, () => {
      const run = active.get()
      check(run.id === data.id && Boolean(run.titleB) !== start, 'Режим уже изменился. Обновите отчёт.', 409)
      check(start || [run.titleA, run.titleB].includes(titleA), 'Выберите один из заголовков теста.')
      const time = now()
      db.prepare('UPDATE catalog_runs SET ended=? WHERE id=?').run(time, run.id)
      db.prepare('INSERT INTO catalog_runs(started,titleA,titleB) VALUES (?,?,?)').run(time, titleA, titleB)
      db.exec('DELETE FROM catalog_views')
    })
    return report()
  }
  return { admin, exposure, convert, observe: perf.observe }
}
