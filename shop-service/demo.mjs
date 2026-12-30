import { populate } from './sample.mjs'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createShop } from './server.mjs'

// Never connect a local demonstration to the operator's live integrations.
for (const key of Object.keys(process.env)) {
  if (/^(SHOP_|YOOKASSA_|SMTP_)/.test(key)) delete process.env[key]
}
const token = randomUUID()
const server = createShop({ token, name: 'Мастерская света' })
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port
await populate(url,token)
console.log(`Витрина ${url}/
Кабинет владельца ${url}/#orders
Временный пароль ${token}
Промокод СВЕТ даёт скидку 10 %.
Демонстрация на этом компьютере. Используйте вымышленные данные. Ctrl+C завершит показ и удалит данные демо из памяти сервера.`)
