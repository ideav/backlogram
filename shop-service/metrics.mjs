import { randomInt, randomUUID } from 'node:crypto'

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
function monitor(now, clock) {
  const window = new Map()
  function currentMinute() {
    const minute = Math.floor(now() / 60000)
    for (const key of window.keys()) if (key <= minute - 15 || key > minute) window.delete(key)
    return minute
  }
  function observe(req, res) {
    const start = clock()
    const category = group(req)
    function done() {
      res.off('finish', done)
      res.off('close', done)
      const minute = currentMinute()
      if (!window.has(minute)) window.set(minute, new Map())
      const categories = window.get(minute)
      if (!categories.has(category)) categories.set(category, bucket())
      const row = categories.get(category)
      const elapsed = Math.max(0, clock() - start)
      const index = bounds.findIndex(bound => elapsed <= bound)
      row.bins[index < 0 ? bounds.length : index]++
      row.total += elapsed
      row.max = Math.max(row.max, elapsed)
      row.count++
      if (!res.writableFinished) row.aborted++
      else if (res.statusCode >= 500) row.failed++
      else if (res.statusCode >= 400) row.errors++
    }
    res.once('finish', done)
    res.once('close', done)
  }
  function report() {
    currentMinute()
    const all = new Map()
    for (const categories of window.values()) {
      for (const [category, part] of categories) {
        if (!all.has(category)) all.set(category, bucket())
        const row = all.get(category)
        for (const k of ['count', 'total', 'errors', 'failed', 'aborted']) row[k] += part[k]
        row.max = Math.max(row.max, part.max)
        part.bins.forEach((n, i) => { row.bins[i] += n })
      }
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

export function createMetrics(db, { body, check, transaction, now = Date.now, clock = () => performance.now(), flip = () => randomInt(2) }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS catalog_runs (
      id INTEGER PRIMARY KEY, started INTEGER NOT NULL, ended INTEGER,
      titleA TEXT NOT NULL, titleB TEXT NOT NULL,
      viewsA INTEGER NOT NULL DEFAULT 0, viewsB INTEGER NOT NULL DEFAULT 0,
      salesA INTEGER NOT NULL DEFAULT 0, salesB INTEGER NOT NULL DEFAULT 0,
      CHECK(salesA <= viewsA AND salesB <= viewsB)
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS one_current_run ON catalog_runs((1)) WHERE ended IS NULL;
    CREATE TEMP TABLE IF NOT EXISTS converted_views (seq INTEGER PRIMARY KEY) STRICT;
  `)
  db.prepare(`INSERT INTO catalog_runs(started,titleA,titleB)
    SELECT ?, 'Каталог', '' WHERE NOT EXISTS(SELECT 1 FROM catalog_runs WHERE ended IS NULL)`).run(now())
  const active = db.prepare('SELECT * FROM catalog_runs WHERE ended IS NULL')
  const perf = monitor(now, clock)
  const views = new Map()
  let sequence = 0
  const forget = db.prepare('DELETE FROM converted_views WHERE seq=?')
  function expire() {
    for (const [key, entry] of views) {
      if (entry.until > now()) break
      views.delete(key)
      forget.run(entry.seq)
    }
  }
  async function exposure(req) {
    check(req.method === 'POST', 'Метод недоступен.', 405)
    const { key } = await body(req, 512)
    expire()
    const run = active.get()
    const previous = views.get(key)
    if (previous?.run === run.id) return { key, title: previous.title }
    if (views.size >= capacity) return { title: run.titleA }
    const variant = run.titleB && flip() ? 'B' : 'A'
    const title = run['title' + variant]
    const next = randomUUID()
    db.prepare(`UPDATE catalog_runs SET views${variant}=views${variant}+1 WHERE id=?`).run(run.id)
    views.set(next, { run: run.id, variant, title, until: now() + lifetime, seq: ++sequence })
    return { key: next, title }
  }

  // Called only for a new order, inside checkout's transaction. A rollback also
  // rolls back the anonymous claim, so a subsequent valid order can still count.
  function convert(key) {
    const entry = views.get(key)
    if (!entry || entry.until <= now() || entry.run !== active.get().id) return
    if (!db.prepare('INSERT OR IGNORE INTO converted_views VALUES (?)').run(entry.seq).changes) return
    const col = 'sales' + entry.variant
    db.prepare(`UPDATE catalog_runs SET ${col}=${col}+1 WHERE id=?`).run(entry.run)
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
      db.exec('DELETE FROM converted_views')
    })
    views.clear()
    return report()
  }
  return { admin, exposure, convert, observe: perf.observe }
}
