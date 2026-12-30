import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { createShop } from '../shop-service/server.mjs'
import { shop } from '../src/data/shop.mjs'

test('#1278 магазин доступен со страницы услуг, карты сайта и статического лендинга', () => {
  const path = '/internet-magazin.html'
  for (const file of ['src/pages/Services.tsx', 'scripts/prerender-uslugi.mjs', 'public/sitemap.xml']) {
    assert.ok(readFileSync(new URL('../' + file, import.meta.url), 'utf8').includes(path.slice(1)))
  }
  assert.match(readFileSync(new URL('../public/internet-magazin.html', import.meta.url),'utf8'),/shop-start/)
  assert.equal(shop.price, '5 875 ₽ в год')
  assert.match(shop.limits, /ЮKassa.*1С.*проверка/)
})

test('#1278 прямые ссылки отдают публичный HTML с экранированием и корректным статусом', async t => {
  const token = 'example-only-shop-test-1278'
  const server = createShop({ token, name: 'Тест & магазин' })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const url = 'http://127.0.0.1:' + server.address().port
  for (const [type, data] of [
    ['products', { name: 'Чай <b>', description: 'Зелёный', stock: 5, price: 1050 }],
    ['pages', { title: 'Доставка', slug: 'delivery', text: '<script>alert(1)</script>' }],
  ]) {
    const response = await fetch(url + '/api/' + type, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
    assert.equal(response.status, 200)
  }
  const index = await (await fetch(url)).text()
  assert.match(index, /href="\/product\/1"/)
  assert.match(index, /href="\/page\/delivery"/)
  assert.match(await (await fetch(url + '/product/1')).text(), /Чай &lt;b&gt;.*10\.50 ₽/)
  assert.match(await (await fetch(url + '/page/delivery')).text(), /&lt;script&gt;/)
  assert.equal((await fetch(url + '/product/2')).status, 404)
})
