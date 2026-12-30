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
async function add(type, data, method = 'POST') {
  const response = await fetch(url + '/api/' + type, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(data),
  })
  if (!response.ok) throw new Error('Не удалось подготовить пример')
}

await add('extensions', {id:'favorites',enable:true}, 'PUT')
await add('extensions', {id:'compare',enable:true}, 'PUT')
await add('pages', { title: 'Как получить заказ', slug: 'delivery', text: 'Выберите самовывоз или доставку. Время согласуем по телефону.' })
await add('products', { name: 'Лампа «Луч»', description: 'Направленный свет для рабочего стола.', category: 'Настольные', model:'Лампа', specs:'Металл · 40 см', price: 120000, stock: 5 })
await add('products', { name: 'Бра «Луна»', description: 'Матовое стекло, тёплый свет.', category: 'Настенные', price: 230000, stock: 1 })
await add('products', { name: 'Лампа «Утро»', description: 'Регулируемая высота, дубовое основание.', category: 'Настольные', price: 189000, stock: 0 })
await add('products', { name: 'Лампа «Луч» с зажимом', description: 'Крепится к краю стола.', category:'Настольные', model:'Лампа', specs:'Металл · 55 см', price: 150000, stock: 3 })
await add('manage-commerce/settings', {
  version:1, cash:true, card:true, online:false, invoice:false, instructions:'',
  tariffs:[{name:'Курьер',fee:30000,freeFrom:300000}],
  discounts:[{code:'СВЕТ',until:'',percent:10,fixed:0,minimum:0,limit:0,product:0,gift:0,quantity:0}]
},'PUT')
console.log(`Витрина ${url}/
Кабинет владельца ${url}/#orders
Временный пароль ${token}
Промокод СВЕТ даёт скидку 10 %.
Демонстрация на этом компьютере. Используйте вымышленные данные. Ctrl+C завершит показ и удалит данные демо из памяти сервера.`)
