import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'

export async function deliver(db, send) {
  const pending = db.prepare("SELECT * FROM mail_queue WHERE state='queued' ORDER BY id LIMIT 100").all()
  const claim = db.prepare("UPDATE mail_queue SET state='sending' WHERE id=? AND state='queued'")
  const finish = db.prepare("UPDATE mail_queue SET state=? WHERE id=?")
  for (const row of pending) {
    if (!claim.run(row.id).changes) continue
    const consent = row.campaign && db.prepare('SELECT unsubscribeKey FROM communications WHERE subscribed=1 AND confirmed=1 AND email=?').get(row.recipient)
    if (row.campaign && (!consent || !row.message.endsWith('/#unsubscribe/' + consent.unsubscribeKey))) {
      finish.run('skipped',row.id)
      continue
    }
    try {
      await send({ to:row.recipient, subject:row.subject, text:row.message })
      finish.run('sent',row.id)
    } catch {
      // Ambiguous SMTP delivery requires operator reconciliation instead of duplicate mail.
      finish.run('review',row.id)
    }
  }
}

if (import.meta.main) {
  const {SMTP_HOST,SMTP_FROM,SMTP_USER,SMTP_PASSWORD,SMTP_PORT='465',SHOP_DB} = process.env
  if (!SMTP_HOST || !SMTP_FROM || !SMTP_USER || !SMTP_PASSWORD) throw new Error('Настройте SMTP.')
  const { default: mailer } = await import('nodemailer')
  const client = mailer.createTransport({ host: SMTP_HOST,port:Number(SMTP_PORT), secure: SMTP_PORT==='465',
    requireTLS:true,auth:{user:SMTP_USER,pass:SMTP_PASSWORD},disableFileAccess:true,disableUrlAccess:true })
  const db = new DatabaseSync(SHOP_DB || join(import.meta.dirname,'data','shop.sqlite'))
  db.exec('PRAGMA busy_timeout=3000')
  try { await deliver(db, mail => client.sendMail({...mail,from:SMTP_FROM})) }
  finally { db.close(); client.close() }
}
