import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createShop } from './server.mjs'

const token = randomUUID()
const server = createShop({ token, name: 'Мастерская света' })
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port
async function add(type, data) {
  const response = await fetch(url + '/api/' + type, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(data),
  })
  if (!response.ok) throw new Error('Не удалось подготовить пример')
}

await add('pages', { title: 'Как получить заказ', slug: 'delivery', text: 'Выберите самовывоз или доставку. Время согласуем по телефону.' })
await add('products', { name: 'Лампа «Луч»', description: 'Направленный свет для рабочего стола.', category: 'Настольные', price: 120000, stock: 5 })
await add('products', { name: 'Бра «Луна»', description: 'Матовое стекло, тёплый свет.', category: 'Настенные', price: 230000, stock: 1 })
await add('products', { name: 'Лампа «Утро»', description: 'Регулируемая высота, дубовое основание.', category: 'Настольные', price: 189000, stock: 0 })
console.log(`Витрина ${url}/
Кабинет владельца ${url}/#orders
Временный пароль ${token}
Демонстрация на этом компьютере. Используйте вымышленные данные. Ctrl+C завершит показ и удалит данные демо из памяти сервера.`)
