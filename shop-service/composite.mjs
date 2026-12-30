import { createHash } from 'node:crypto'

// Only cache anonymous representations. Cart, permissions, order details and
// experimentation state have separate endpoints and never enter the page key.
export function composite(db, { now = Date.now, limit = 16 * 1024 * 1024, enabled = true } = {}) {
  const revisions = ['pages','cms_sites','cms_comments','cms_votes','cms_lists','cms_records',
    'storefront_config','theme_selection','products','photos','attributes','commerce_settings','extensions','extension_packages']
  if (!enabled) return {
    stats:()=>({enabled:false,hits:0,misses:0,invalidations:0,bypassed:0,bytes:0,limit,entries:0}),
    clear(){},
    visit(req,url,res,build,mime='text/html'){
      res.setHeader('X-Store-Cache','BYPASS')
      res.setHeader('Content-Type',mime+'; charset=utf-8')
      res.end(build())
    }
  }
  db.exec('CREATE TEMP TABLE public_epoch (n INTEGER); INSERT INTO public_epoch VALUES(0)')
  for (const table of revisions) {
    if (!db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name=?").get(table)) continue
    for (const op of ['INSERT','UPDATE','DELETE']) {
      db.exec(`CREATE TEMP TRIGGER invalidate_${table}_${op} AFTER ${op} ON main.${table}
        BEGIN UPDATE public_epoch SET n=n+1; END`)
    }
  }
  const epoch = db.prepare('SELECT n FROM public_epoch')
  const external = db.prepare('PRAGMA data_version')
  const boundary = db.prepare(`SELECT min(at) AS next FROM (
    SELECT json_extract(details,'$.start') AS at FROM pages
    UNION ALL SELECT json_extract(details,'$.end') FROM pages
  ) WHERE at>?`)
  const entries = new Map()
  let bytes = 0, hits = 0, misses = 0, invalidations = 0, bypassed = 0
  let revision, validUntil = 0, created = 0
  function clear() {
    bytes = 0
    entries.clear()
    revision = null
    invalidations++
  }
  function stats() {
    return {enabled, hits, misses, invalidations, bypassed, bytes, limit, entries:entries.size}
  }
  function visit(req, url, res, build, mime = 'text/html') {
    const path = url.pathname
    const anonymous = !req.headers.authorization && !req.headers.cookie && !req.headers['x-buyer']
    const shared = enabled && anonymous && !url.search && !path.endsWith('/search')
    const time = now()
    let cached
    if (shared) {
      const key = epoch.get().n + ':' + external.get().data_version
      if (key !== revision || time >= validUntil || time < created) {
        if (revision != null) clear()
        revision = key
        created = time
        const next = boundary.get(new Date(time).toISOString()).next
        const day = new Date(time)
        validUntil = Math.min(next ? Date.parse(next) : Infinity, day.setUTCHours(24,0,0,0))
      }
      cached = entries.get(path)
    }
    if (cached) {
      hits++
      entries.delete(path)
      entries.set(path,cached)
      res.setHeader('X-Store-Cache','HIT')
    } else {
      if (shared) misses++
      else bypassed++
      res.setHeader('X-Store-Cache',shared ? 'MISS' : 'BYPASS')
      const content = Buffer.from(build())
      const tag = '"' + createHash('sha256').update(content).digest('base64url') + '"'
      cached = {content, tag}
      if (shared && content.length <= limit && now() < validUntil) {
        while (entries.size && (entries.size >= 512 || bytes + content.length > limit)) {
          const first = entries.keys().next().value
          bytes -= entries.get(first).content.length
          entries.delete(first)
        }
        bytes += content.length
        entries.set(path,cached)
      }
    }
    res.setHeader('Content-Type',mime+'; charset=utf-8')
    if (shared) {
      res.setHeader('Vary','Authorization, Cookie, X-Buyer')
      res.setHeader('Cache-Control','public, no-cache')
      res.setHeader('ETag',cached.tag)
      if (req.headers['if-none-match'] === cached.tag) return res.writeHead(304).end()
    }
    res.end(cached.content)
  }
  return { visit, stats, clear }
}
