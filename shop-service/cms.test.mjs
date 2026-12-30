import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createShop } from './server.mjs'

async function shop(t) {
  const editor = randomUUID()
  const token = randomUUID()
  const server = createShop({ token, staff: { editor } })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port
  return async (route, method = 'GET', data, status = 200, auth = route.startsWith('cms')) => {
    const headers = { 'Content-Type': 'application/json' }
    if (auth) headers.Authorization = 'Bearer ' + (auth === 'owner' ? token : editor)
    const html = route.startsWith('/')
    const result = await fetch(base + (html ? '' : '/api/') + route, { method, headers, body: JSON.stringify(data) })
    const text = await result.text()
    assert.equal(result.status, status, route + ' ' + text.slice(0, 200))
    return html ? text : JSON.parse(text)
  }
}

const page = { slug: 'start', title: 'Гид', text: 'Путеводитель' }

test('#1278 CMS: language switcher lists only published translations and inbox is owner-only', async t => {
  const call = await shop(t)
  const webForm = { title: 'Напишите нам', fields: [{ type: 'email', label: 'Почта', required: true }] }
  await call('cms/pages', 'POST', { ...page, translation: 'guide', webForm })
  const en = { ...page, title: 'Guide', slug: 'guide', translation: 'guide', lang: 'en' }
  await call('cms/pages', 'POST', { ...en, status: 'draft' })
  assert.doesNotMatch(await call('/page/start'), /hreflang="en"/)
  await call('cms/pages/2', 'PUT', { ...en, version: 1 })
  await call('cms/pages', 'POST', { ...en, slug: 'alternate' }, 409)
  assert.match(await call('/page/start'), /hreflang="en" href="\/page\/guide"/)
  assert.match(await call('/page/guide'), /hreflang="ru"/)
  const data = { page: 1, version: 1, answers: ['reader@example.test'] }
  await call('submissions', 'POST', { ...data, answers: ['bad'] }, 400)
  await call('submissions', 'POST', { ...data, version: 2 }, 409)
  await call('submissions', 'POST', data)
  await call('cms/submissions', 'GET', undefined, 401, false)
  await call('cms/submissions', 'GET', undefined, 403)
  await call('cms/submissions/1', 'DELETE', undefined, 403)
  assert.doesNotMatch(JSON.stringify(await call('cms')), /reader@example/)
  assert.doesNotMatch(await call('/page/start'), /reader@example/)
  await call('cms/pages/1', 'DELETE')
  await call('submissions', 'POST', data, 404)
  const inbox = () => call('cms/submissions', 'GET', undefined, 200, 'owner')
  assert.equal((await inbox())[0].answers[0].value, data.answers[0])
  await call('cms/submissions/1', 'DELETE', undefined, 200, 'owner')
  assert.deepEqual(await inbox(), [])
})

test('#1278 CMS: nested drafts, schedules, cycles, concurrency and history', async t => {
  const call = await shop(t)
  await call('cms', 'GET', undefined, 401, false)
  await call('orders', 'GET', undefined, 403, true)
  await call('cms/pages', 'POST', { ...page, status: 'draft' })
  await call('cms/pages', 'POST', { ...page, slug: 'child', parent: 1, kind: 'blog', comments: true })
  assert.deepEqual((await call('shop')).pages, [])
  await call('/page/child', 'GET', undefined, 404)
  await call('content?path=/page/child', 'GET', undefined, 404)
  await call('comments', 'POST', { page: 2, author: '1', text: '1' }, 404)
  assert.doesNotMatch(await call('/blog'), /Путеводитель/)
  await call('cms/pages/1', 'DELETE', undefined, 409)
  await call('cms/pages/1', 'PUT', { ...page, parent: 2, version: 1 }, 400)
  await call('cms/pages/1', 'PUT', { ...page, version: 1, start: '2099-01-01T00:00:00Z' })
  await call('/page/child', 'GET', undefined, 404)
  await call('cms/pages/1', 'PUT', { ...page, version: 1 }, 409)
  await call('cms/pages/1', 'PUT', { ...page, version: 2 })
  assert.equal((await call('cms/history/1')).length, 2)
  assert.match(await call('/blog'), /Путеводитель/)
  assert.match(await call('/page/child'), /href="\/page\/start"/)
  await call('cms/pages/1', 'PUT', { ...page, version: 3, end: '2000-01-01T00:00:00Z' })
  assert.deepEqual((await call('shop')).pages, [])
})

test('#1278 CMS: site isolation, SEO, public search, safe blocks and moderation', async t => {
  const call = await shop(t)
  await call('cms/sites', 'POST', { slug: 'second', theme: 'forest', name: 'Дача' })
  await call('cms/pages', 'POST', page)
  await call('cms/pages', 'POST', { ...page, site: 2, parent: 1 }, 400)
  await call('cms/pages', 'POST', { ...page, site: 2, blocks: [{ type: 'link', href: 'javascript:alert(1)', text: 'X' }] }, 400)
  await call('cms/pages', 'POST', { ...page, site: 2, kind: 'news', comments: true,
    seo: 'Привет <b>', description: '"<script>', noindex: true, layout: 'cover',
    blocks: [{ type: 'h2', text: 'Мастерская' }, { type: 'list', text: 'Лён\nЧай' }] })
  const html = await call('/sites/second/page/start')
  assert.match(html, /<title>Привет &lt;b&gt;<\/title>/)
  assert.match(html, /content="&quot;&lt;script&gt;"/)
  assert.match(html, /noindex/)
  assert.match(html, /<li>Лён<\/li>/)
  assert.match(await call('/sites/second/news'), /\/sites\/second\/page\/start/)
  assert.doesNotMatch(await call('/search?q=ЛЁН'), /Мастерская/)
  assert.match(await call('/sites/second/search?q=ЛЁН'), /Мастерская/)
  const comment = { site: 2, page: 2, author: 'Гость', text: '<script>Тест</script>' }
  await call('comments', 'POST', comment)
  assert.doesNotMatch(await call('/sites/second/page/start'), /Гость/)
  await call('cms/comments/1', 'PATCH', { state: 'approved' })
  assert.match(await call('/sites/second/page/start'), /&lt;script&gt;Тест/)
  await call('cms/comments/1', 'PATCH', { state: 'rejected' })
  assert.doesNotMatch(await call('/sites/second/page/start'), /Гость/)
})

test('#1278 CMS: voting once per browser identifier, immutable answers after a vote, closing', async t => {
  const call = await shop(t)
  const poll = { question: 'Свет?', answers: ['Тёплый', 'Холодный'] }
  const vote = { page: 1, voter: randomUUID(), choice: 1, version: 1 }
  await call('cms/pages', 'POST', { ...page, poll })
  await call('votes', 'POST', { ...vote, choice: 3 }, 400)
  await call('votes', 'POST', vote)
  await call('votes', 'POST', vote, 409)
  assert.deepEqual((await call('cms')).pages[0].counts, [0, 1])
  await call('cms/pages/1', 'PUT', { ...page, version: 1 }, 409)
  await call('cms/pages/1', 'PUT', { ...page, poll: { ...poll, closed: true }, version: 1 })
  await call('votes', 'POST', { ...vote, voter: randomUUID(), version: 2 }, 409)
  assert.match(await call('/page/start'), /Холодный · 1/)
})

test('#1278 CMS: typed lists, visibility, indexed prefix search and pagination', async t => {
  const call = await shop(t)
  const list = { name: 'Адреса', site: 1, slug: 'places', published: false,
    fields: [{ type: 'text', label: 'Город', required: true }, { type: 'date', label: 'Дата', required: false },
      { type: 'number', label: 'Зал', required: true }] }
  const url = 'cms/lists/1/records'
  const item = { values: ['Челябинск', '2028-02-29', '1'], published: true, listVersion: 1 }
  await call('cms/lists', 'POST', list, 401, false)
  await call('cms/lists', 'POST', list)
  await call(url, 'POST', { ...item, values: ['', '', '1'] }, 400)
  await call(url, 'POST', { ...item, values: ['X', '2029-02-29', '1'] }, 400)
  await call(url, 'POST', { ...item, values: ['X', '', 'abc'] }, 400)
  await call(url, 'POST', item)
  await call('/list/places', 'GET', undefined, 404)
  assert.deepEqual((await call('shop')).lists, [])
  await call('cms/lists/1', 'PUT', { ...list, fields: list.fields.slice(1), version: 1 }, 409)
  await call('cms/lists/1', 'PUT', { ...list, published: true, version: 1 })
  await call(url, 'POST', item, 409)
  for (let i = 0; i < 20; i++) {
    await call(url, 'POST', { ...item, listVersion: 2, values: ['Ярославль', '', String(i)] })
  }
  await call(url, 'POST', { ...item, listVersion: 2, values: ['Скрыто', '', '1'], published: false })
  const first = await call(url)
  assert.equal(first.rows.length, 20)
  assert.equal(first.more, true)
  assert.equal((await call(url + '?page=2')).rows.length, 2)
  assert.doesNotMatch(await call('/list/places'), /Челябинск|Скрыто/)
  assert.match(await call('/list/places?page=2'), /Челябинск/)
  assert.match(await call('/list/places?q=ЧЕЛЯ'), /Челябинск/)
  assert.doesNotMatch(await call('/list/places?q=Скрыто'), /<article>/)
  assert.match(await call('/search?q=ЧЕЛЯ'), /\/list\/places\?q=/)
  await call(url + '/1', 'PUT', { ...item, values: ['<Новгород>', '', '2'], version: 1, listVersion: 2 })
  assert.equal((await call(url + '?q=ЧЕЛЯ')).rows.length, 0)
  assert.match(await call('/list/places?q=нов'), /&lt;Новгород&gt;/)
  await call(url + '/1', 'DELETE')
  assert.equal((await call(url + '?q=нов')).rows.length, 0)
  await call('cms/lists/1', 'DELETE', undefined, 409)
})
