// Store configuration is public. Secrets and credentials are never stored in this table.
export function setup(db,{body,check,requestScoped}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS storefront_config(
      id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, config TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL) STRICT;
    INSERT OR IGNORE INTO notifications VALUES(1,0);
    CREATE TRIGGER IF NOT EXISTS order_arrival AFTER INSERT ON orders BEGIN
      UPDATE notifications SET revision=revision+1;
    END;
    CREATE TRIGGER IF NOT EXISTS order_change AFTER UPDATE ON orders BEGIN
      UPDATE notifications SET revision=revision+1;
    END;
  `)
  const current = () => db.prepare('SELECT * FROM storefront_config').get()
  const config = () => {
    const row = current()
    return row ? { ...JSON.parse(row.config), version:row.version } : { version:0, heading:'', phone:'', address:'', hours:'' }
  }
  async function save(req) {
    check(req.method === 'PUT','Метод недоступен.',405)
    const data = await body(req)
    const updated = {}
    for (const [key,limit] of Object.entries({heading:80,phone:40,address:300,hours:120})) {
      check(typeof data[key] === 'string' && data[key].length <= limit,'Проверьте поля.')
      updated[key] = data[key].trim()
    }
    const result = db.prepare(`INSERT INTO storefront_config(id,version,config)
      SELECT 1,?,? WHERE ?=coalesce((SELECT version FROM storefront_config WHERE id=1),0)
      ON CONFLICT(id) DO UPDATE SET version=excluded.version,config=excluded.config`)
      .run(data.version+1, JSON.stringify(updated), data.version)
    check(result.changes,'Настройки изменились. Обновите страницу.',409)
    return config()
  }
  const revision = () => db.prepare('SELECT revision FROM notifications').get().revision
  const waiting = new Set()
  function poll(req, previous) {
    check(req.method === 'GET','Метод недоступен.',405)
    const now = revision()
    if (requestScoped) return {revision:now,pollAfter:5000}
    if (String(now) !== previous) return {revision:now}
    check(waiting.size < 200,'Слишком много подключений.',429)
    return new Promise(resolve => {
      const finish = () => {
        clearTimeout(timeout)
        req.socket.off('close',finish)
        if (!waiting.delete(finish)) return
        resolve({revision:revision()})
      }
      const timeout = setTimeout(finish,20000)
      req.socket.once('close',finish)
      waiting.add(finish)
    })
  }
  function observe(res) {
    if (!waiting.size) return
    const before = revision()
    res.once('finish',() => {
      if (waiting.size && before !== revision()) for (const finish of waiting) finish()
    })
  }
  const close = () => { for (const finish of waiting) finish() }
  return {config,save,poll,observe,close}
}
