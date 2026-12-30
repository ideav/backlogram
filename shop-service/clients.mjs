import { randomUUID } from 'node:crypto'

export function clients(db, { body, check, transaction, commerce, session, env = process.env }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS credit(
      id INTEGER PRIMARY KEY, buyer INTEGER REFERENCES buyers(id) NOT NULL, amount INTEGER NOT NULL,
      sale INTEGER REFERENCES orders(id), reason TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP,
      reference TEXT NOT NULL UNIQUE
    ) STRICT;
    CREATE INDEX IF NOT EXISTS credit_buyer ON credit(buyer);
    CREATE TABLE IF NOT EXISTS correspondence(
      id INTEGER PRIMARY KEY, buyer INTEGER REFERENCES buyers(id) NOT NULL, author TEXT NOT NULL,
      message TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP
    ) STRICT;
    CREATE TABLE IF NOT EXISTS communications(
      buyer INTEGER PRIMARY KEY REFERENCES buyers(id), email TEXT NOT NULL UNIQUE, subscribed INTEGER DEFAULT 0,
      confirmKey TEXT UNIQUE, unsubscribeKey TEXT NOT NULL UNIQUE, confirmed INTEGER DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS mail_queue(
      id INTEGER PRIMARY KEY, recipient TEXT NOT NULL, subject TEXT NOT NULL, message TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'queued', created TEXT DEFAULT CURRENT_TIMESTAMP, campaign INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sale_email(sale INTEGER PRIMARY KEY REFERENCES orders(id), email TEXT NOT NULL) STRICT;
  `)
  const address = value => {
    check(typeof value === 'string' && value.length < 200 && /^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(value),
      'Проверьте адрес электронной почты.')
    return value.toLowerCase()
  }
  const site = /^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(env.SHOP_URL || '') ? new URL(env.SHOP_URL).origin : ''
  const mail = !!(site && env.SMTP_HOST && env.SMTP_FROM && env.SMTP_USER && env.SMTP_PASSWORD)
  const queue = db.prepare('INSERT INTO mail_queue(recipient,subject,message,campaign) VALUES(?,?,?,?)')
  function notify(sale, email) {
    if (!mail) return
    const row = db.prepare('SELECT status,total,paid FROM orders WHERE id=?').get(sale)
    if (email) db.prepare('INSERT INTO sale_email VALUES(?,?)').run(sale,address(email))
    const recipient = db.prepare('SELECT email FROM sale_email WHERE sale=?').get(sale)?.email
    const subject = 'Заказ №' + sale
    const status = {new:'Принят',processing:'В работе',cancelled:'Отменён',completed:'Завершён'}[row.status]
    const message = [subject,status,(row.total / 100).toFixed(2) + ' ₽',row.paid ? 'Оплачен' : 'Не оплачен',site].join('\n')
    if (recipient) queue.run(recipient,subject,message,0)
    if (env.SHOP_MANAGER_EMAIL) queue.run(address(env.SHOP_MANAGER_EMAIL),subject,message,0)
  }

  const balance = buyer => db.prepare('SELECT coalesce(sum(amount),0) value FROM credit WHERE buyer=?').get(buyer).value
  const internal = sale => db.prepare('SELECT buyer,amount FROM credit WHERE reference=?').get('pay:'+sale)
  const record = db.prepare('INSERT INTO credit(buyer,amount,sale,reason,reference) VALUES(?,?,?,?,?)')
  function guard(order,status,paid) {
    const prior = internal(order.id)
    if (!prior) return paid
    check(Boolean(order.paid) === paid, 'Внутренний платёж меняется при отмене заказа.',409)
    if (status === 'cancelled' && order.status !== status) {
      record.run(prior.buyer,-prior.amount,order.id,'Возврат','refund:'+order.id)
      return false
    }
    return paid
  }
  function message(value, limit = 2000) {
    check(typeof value === 'string' && value.trim() && value.length <= limit, 'Проверьте текст.')
    return value.trim()
  }
  function profile(buyer) {
    const user = db.prepare('SELECT login FROM buyers WHERE id=?').get(buyer)
    check(user,'Покупатель не найден.',404)
    return { ...user, balance: balance(buyer), mail,
      contact: db.prepare('SELECT email,subscribed,confirmed FROM communications WHERE buyer=?').get(buyer),
      ledger: db.prepare('SELECT amount,sale,reason,created FROM credit WHERE buyer=? ORDER BY id DESC LIMIT 50').all(buyer),
      messages: db.prepare('SELECT message,author,created FROM correspondence WHERE buyer=? ORDER BY id DESC LIMIT 100').all(buyer) }
  }
  async function api(req, path, admin = false) {
    const data = req.method === 'POST' ? await body(req) : null
    if (!admin && data && ['confirm','unsubscribe'].includes(path)) {
      const key = message(data.key,36)
      if (path === 'confirm') db.prepare('UPDATE communications SET subscribed=1,confirmed=1,confirmKey=NULL WHERE confirmKey=?').run(key)
      else db.prepare('UPDATE communications SET subscribed=0,confirmKey=NULL WHERE unsubscribeKey=?').run(key)
      return {ok:true}
    }
    if (admin && req.method === 'GET' && path === 'list') {
      return { buyers:db.prepare(`SELECT b.id,b.login,max(c.id) latest FROM buyers b LEFT JOIN correspondence c ON c.buyer=b.id
        GROUP BY b.id ORDER BY latest DESC,b.id DESC`).all(), mail,
        subscribed:db.prepare('SELECT count(*) n FROM communications WHERE subscribed=1').get().n,
        queue:db.prepare('SELECT state,count(*) n FROM mail_queue GROUP BY state').all() }
    }
    if (admin && mail && data && path === 'campaign') return transaction(db, () => {
      const subject = message(data.subject,100)
      check(!/[\r\n]/.test(subject),'Проверьте тему.')
      const content = message(data.message,10000)
      for (const row of db.prepare('SELECT * FROM communications WHERE subscribed=1 AND confirmed=1').all()) {
        queue.run(row.email, subject, content + '\n\nОтписаться ' + site + '/#unsubscribe/' + row.unsubscribeKey,1)
      }
      return {ok:true}
    })
    const buyer = admin ? data?.buyer : session(req)
    check(Number.isSafeInteger(buyer) && buyer > 0,'Войдите в кабинет покупателя.',403)
    if (path === 'profile') return profile(buyer)
    check(data,'Неверный метод.',405)
    return transaction(db, () => {
      check(db.prepare('SELECT id FROM buyers WHERE id=?').get(buyer),'Покупатель не найден.',404)
      if (path === 'message') {
        db.prepare('INSERT INTO correspondence(buyer,author,message) VALUES(?,?,?)')
          .run(buyer, admin ? 'Магазин' : 'Покупатель', message(data.message))
      } else if (admin && path === 'credit') {
        check(Number.isSafeInteger(data.amount) && data.amount > 0 && balance(buyer)+data.amount <= 1e12,
          'Проверьте сумму.')
        const ref = 'deposit:' + message(data.ref,100)
        check(!db.prepare('SELECT id FROM credit WHERE reference=?').get(ref),'Документ уже проведён.',409)
        record.run(buyer,data.amount,null,ref.slice(8),ref)
      } else if (!admin && path === 'pay') {
        check(Number.isSafeInteger(data.id),'Проверьте заказ.')
        const order = db.prepare('SELECT o.* FROM orders o JOIN purchases p ON p.sale=o.id WHERE o.id=? AND buyer=?').get(data.id,buyer)
        check(order && !order.paid && ['new','processing'].includes(order.status) &&
          ['cash','card'].includes(commerce.detail(data.id)?.payment),'Оплата недоступна.',409)
        check(balance(buyer) >= order.total, 'Недостаточно средств.',409)
        record.run(buyer,-order.total,order.id,'Оплата','pay:'+order.id)
        db.prepare('UPDATE orders SET paid=1 WHERE id=?').run(order.id)
        notify(order.id)
      } else if (!admin && path === 'subscribe' && mail) {
        const email = address(data.email)
        const current = db.prepare('SELECT * FROM communications WHERE email=?').get(email)
        check(!current || current.buyer === buyer, 'Адрес уже используется.',409)
        const key = randomUUID()
        db.prepare('INSERT OR REPLACE INTO communications(buyer,email,confirmKey,unsubscribeKey) VALUES(?,?,?,?)')
          .run(buyer,email,key,randomUUID())
        queue.run(email,'Подтвердите подписку','Для подтверждения перейдите по ссылке '+site+'/#confirm/'+key,0)
      } else if (!admin && path === 'stop') {
        db.prepare('UPDATE communications SET subscribed=0,confirmKey=NULL WHERE buyer=?').run(buyer)
      } else check(false,'Не найдено.',404)
      return {ok:true}
    })
  }
  return { api, guard, notify, internal, mail }
}
