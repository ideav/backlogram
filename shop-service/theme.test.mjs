import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import sharp from 'sharp'
import { createShop } from './server.mjs'

async function shop(t) {
  const token = randomUUID()
  const editor = randomUUID()
  const server = createShop({ token, staff: { editor } })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const url = 'http://127.0.0.1:' + server.address().port
  const request = async (path, data, status = 200, key = token) => {
    const res = await fetch(url + path, {
      method: data ? path === '/api/theme' ? 'PUT' : 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(path === '/' ? {} : { Authorization: 'Bearer ' + key }) },
      body: JSON.stringify(data),
    })
    assert.equal(res.status, status, path)
    if (res.headers.get('content-type').includes('image/')) return Buffer.from(await res.arrayBuffer())
    return path.startsWith('/api/') ? res.json() : res.text()
  }
  async function load(templates, status = 200) {
    const bundle = { format: 'integram-shop-1', templates }
    const { digest } = await request('/api/transfer', { bundle, action: 'preview' }, status)
    if (status === 200) await request('/api/transfer', { bundle, action: 'apply', digest })
  }
  return { request, load, editor }
}

test('Only the selected theme is public. Reset and repeated migration preserve the owner’s selection', async t => {
  const { load, request, editor } = await shop(t)
  const png = await sharp({ create: { width: 20, height: 15, channels: 4, background: 'green' } }).png().toBuffer()
  const themes = [
    { id: 'a', name: 'Весна', header: 'Загружаем магазин…', footer: '<b>Луч</b>', active: true,
      accent: '#123456', font: 'Arial', columns: 4, logo: 'data:image/png;base64,' + png.toString('base64') },
    { id: 'b', name: 'Зима', footer: 'Пример зимы' },
  ]
  await load(themes)
  await request('/api/theme', undefined, 403, editor)
  await request('/api/theme', { selected: 'b', revision: 1 }, 403, editor)
  const html = await request('/')
  assert.match(html, /&lt;b&gt;Луч&lt;\/b&gt;/)
  assert.doesNotMatch(html, /Пример зимы/)
  assert.match(html, /theme-logo\?v=1/)
  assert.equal((await sharp(await request('/theme-logo?v=1')).metadata()).format, 'webp')
  const css = await request('/theme.css?v=1')
  assert.match(css, /#123456/)
  assert.match(css, /repeat\(4,/)
  await request('/api/theme', { selected: 'b', revision: 1 })
  await request('/api/theme', { selected: 'a', revision: 1 }, 409)
  await request('/theme-logo?v=1', undefined, 404)
  assert.match(await request('/'), /Пример зимы/)
  await load(themes)
  assert.equal((await request('/api/theme')).selected, 'b')
  await request('/api/theme', { selected: null, revision: 2 })
  await load(themes)
  assert.equal((await request('/api/shop')).theme, null)
  assert.doesNotMatch(await request('/'), /data-shop-theme/)
})

test('Reject invalid CSS, binary content, duplicate IDs and silent replacement', async t => {
  const { load, request } = await shop(t)
  const item = { id: 'one', name: 'Витрина', active: true }
  for (const fields of [{ font: 'X";}' }, { accent: 'url(x)' }, { logo: 'data:image/png;base64,AAAA' },
    { logo: 'https://example.org/logo.jpg' }, { columns: 18 }]) await load([{ ...item, ...fields }], 400)
  await load([item, item], 400)
  await load([item, { ...item, id: 'two' }], 400)
  assert.equal((await request('/api/theme')).templates.length, 0)
  await load([item])
  await load([{ ...item, footer: 'Изменение' }], 409)
})
