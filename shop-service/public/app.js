'use strict'

const main = document.querySelector('main')
const modal = document.querySelector('dialog')
const error = document.querySelector('#error')
const tabs = { orders: 'Заказы', products: 'Товары', pages: 'Сайт', warehouse: 'Склад', commerce: 'Оплата и доставка', exchange: 'Обмен', clients: 'Покупатели', setup: 'Настройка', metrics: 'Аналитика', extensions: 'Расширения' }
const statuses = { new: 'Новый', processing: 'В работе', completed: 'Выполнен', cancelled: 'Отменён' }
const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' })
const price = cents => money.format(cents / 100)
const html = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const route = () => location.hash.slice(1) || location.pathname.slice(1) || 'catalog'
const find = (list, id) => list.find(row => String(row.id) === String(id))
let shop, password, receipt
const ownerTools = document.querySelector('#owner-tools')
function forgetOwner() {
  try { sessionStorage.removeItem('shopOwner') } catch {}
  ownerTools.hidden = true
  const savedKey=document.querySelector('#store-key')
  if (savedKey) savedKey.textContent = ''
}
try {
  password = sessionStorage.getItem('shopOwner')
  if (password && sessionStorage.getItem('demoSession')===password) {
    const banner=document.querySelector('#owner-tools .bar')
    banner.querySelector('details').remove()
    const restart=banner.querySelector('.button')
    restart.href='/start'
    restart.textContent='Войти в демо заново'
    const notice=document.createElement('span')
    notice.textContent='Демо на час · Используйте вымышленные данные'
    banner.append(notice)
    ownerTools.hidden=false
  } else if (password && sessionStorage.getItem('lkShop')) {
    const banner=document.querySelector('#owner-tools .bar')
    banner.querySelector('details').remove()
    banner.querySelector('.button').textContent='Свой домен'
    const link=document.createElement('a')
    link.href='https://ideav.ru/my/?shop=1'
    link.textContent='Личный кабинет'
    banner.append(link)
    ownerTools.hidden=false
  } else if (password) {
    ownerTools.hidden = false
    document.querySelector('#store-address').textContent = location.origin + '/#orders'
    document.querySelector('#store-key').textContent = password
  }
} catch {}
let orders = []
let cart = []
let busy = false
let pendingOrder
try { pendingOrder = JSON.parse(sessionStorage.getItem('pendingOrder')) } catch { /* Memory only */ }

function finishOrder() {
  Commerce.remember(pendingOrder?.requestId)
  if (pendingOrder?.cart === JSON.stringify(cart)) {
    cart = []
    updateCount()
  }
  pendingOrder = undefined
  try { sessionStorage.removeItem('pendingOrder') } catch { /* Memory only */ }
  location.hash = 'receipt'
}

// Keep a retry key across reloads without storing the buyer's contact details.
async function orderKey(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  const signature = Array.from(new Uint8Array(hash)).join('.')
  if (pendingOrder?.signature !== signature) {
    pendingOrder = { signature, requestId: crypto.randomUUID(), cart: JSON.stringify(cart) }
    try { sessionStorage.setItem('pendingOrder', JSON.stringify(pendingOrder)) } catch { /* Memory only */ }
  }
  return pendingOrder.requestId
}

async function api(path, method = 'GET', body) {
  const headers = {}
  if (body) headers['Content-Type'] = 'application/json'
  const customer = path.startsWith('account/') || path.startsWith('client/') || (path === 'orders' && method === 'POST')
  if (customer && buyerKey) headers['X-Buyer'] = buyerKey
  if (!customer && !path.startsWith('commerce/') && !path.startsWith('content') && path !== 'comments' && path !== 'votes' && path !== 'submissions' && path !== 'shop' && path !== 'receipt' && !(path === 'orders' && method === 'POST')) {
    headers.Authorization = 'Bearer ' + password
  }
  const response = await fetch('/api/' + path, { method, headers, body: JSON.stringify(body), cache: 'no-store' })
  if (customer && response.status === 403 && buyerKey) {
    buyerSession()
    historyRows = []
    if (route() === 'account') await accountView()
  }
  if (response.status === 401) {
    stopWatching()
    password = ''
    forgetOwner()
    orders = []
    modal.close()
    login()
  }
  const result = await response.json()
  if (!response.ok) {
    const failure = new Error(result.error || 'Не удалось выполнить запрос')
    failure.status = response.status
    throw failure
  }
  return result
}

async function run(action) {
  if (busy) return
  busy = true
  error.hidden = true
  const previous = route()
  const scope = modal.open ? modal : main
  scope.inert = true
  try {
    await action()
  } catch (err) {
    const notice = modal.open ? modal.querySelector('[role=alert]') : error
    notice.hidden = false
    notice.textContent = err instanceof TypeError ? 'Проверьте подключение и повторите попытку.' : err.message
    notice.scrollIntoView({ block: 'nearest' })
  } finally {
    scope.inert = false
    busy = false
    if (previous !== route()) navigate()
  }
}

function link(path, title) {
  const prefix = path.includes('/') ? '/' : '#'
  return `<a href="${prefix}${html(path)}" ${route() === path ? 'aria-current="page"' : ''}>${html(title)}</a>`
}

function updateCount() {
  document.querySelector('#count').textContent = cart.reduce((sum, i) => sum + i.quantity, 0)
  try { localStorage.setItem('cart', JSON.stringify(cart)) } catch { /* Private browsing */ }
}

async function refresh(initialShop) {
  shop = initialShop ?? await api('shop')
  applyTheme(shop.theme)
  if (initialShop?.theme) {
    // The demo shell has no server-rendered theme. Avoid revealing the default
    // layout while the custom stylesheet and logo are still in flight.
    const assets = document.querySelectorAll('link[data-shop-theme], img[data-shop-theme]')
    await Promise.all(Array.from(assets, asset => new Promise(resolve => {
      if (asset.sheet || asset.complete) return resolve()
      const timeout = setTimeout(resolve, 3000)
      const done = () => { clearTimeout(timeout); resolve() }
      asset.addEventListener('load', done, {once:true})
      asset.addEventListener('error', done, {once:true})
    })))
  }
  document.title = shop.name
  document.querySelector('#contact').textContent = [shop.config.phone,shop.config.address,shop.config.hours].filter(Boolean).join(' · ')
  document.querySelector('#name').textContent = shop.name
  document.querySelector('#links').innerHTML = link('catalog', 'Каталог') +
    CMS.links(shop.pages, shop.sites, shop.lists)
}

function stepper(product, item) {
  const id = html(product.id)
  if (!item) return `<button data-add="${id}" ${product.stock ? '' : 'disabled'}>В корзину</button>`
  return `<div class="stepper">
    <button data-remove="${id}" aria-label="Уменьшить количество">−</button>
    <strong>${item.quantity}</strong>
    <button data-add="${id}" aria-label="Увеличить количество" ${item.quantity >= Math.min(product.stock, 1000) ? 'disabled' : ''}>+</button>
  </div>`
}

function converted(p) {
  const currency = document.querySelector('#currency')?.value
  if (!shop.rates[currency]) return ''
  const amount = (p.promoPrice ?? p.price) / 100 / shop.rates[currency]
  return '<small> ≈ ' + new Intl.NumberFormat('ru-RU',{style:'currency',currency}).format(amount) + '</small>'
}

function productCard(p, detail = false) {
  const buttons = Extensions.card(p,detail)
  return `<article class="${detail ? 'page' : ''}">
    ${p.hasPhoto ? `<img class="photo" loading="lazy" src="/photo/${p.id}.jpg" alt="${html(p.name)}">` : ''}
    ${p.category ? `<small>${html(p.category)}</small>` : ''}
    <span class="tag ${p.stock ? 'green' : ''}">${p.stock ? 'В наличии · ' + p.stock : 'Нет в наличии'}</span>
    ${detail ? `<h1>${html(p.name)}</h1>` : `<h2>${link('product/' + p.id, p.name)}</h2>`}
    <p class="copy">${html(p.description)}</p>
    ${p.specs ? `<p class="copy">${html(p.specs)}</p>` : ''}
    ${detail ? (p.images || []).map(id => `<img class="photo" loading="lazy" alt="${html(p.name)}" src="/gallery/${id}.jpg">`).join('') : ''}
    <div class="bar"><strong class="price">${Commerce.priceTag(p)}${converted(p)}</strong>${stepper(p, find(cart, p.id))}</div>
    ${buttons ? `<div class="actions">${buttons}</div>` : ''}
    ${detail ? '<button type="button" class="plain" data-share>Поделиться товаром</button>' + recommendations(p) : ''}
  </article>`
}

function catalog() {
  const query = document.querySelector('#search').value.trim().toLowerCase()
  const category = document.querySelector('#category').value
  const list = Extensions.filter(shop.products).filter(p => (!category || p.category === category) && (p.name + ' ' + p.description + ' ' + (p.specs || '') + ' ' + (p.model || '')).toLowerCase().includes(query))
  document.querySelector('#grid').innerHTML = list.map(p => productCard(p)).join('') ||
    `<p>${query ? 'По вашему запросу ничего не найдено.' : 'Пока нет товаров.'}</p>`
}

function basket() {
  const form = document.querySelector('#checkout')
  let total = 0
  let conflict = false
  const lines = cart.map(item => {
    const p = find(shop.products, item.id)
    const available = p && p.stock >= item.quantity
    const changed = p && p.price !== item.price
    if (!available || changed) conflict = true
    const sum = (p?.price || 0) * item.quantity
    total += sum
    return `<div class="line">
      <h3>${html(p?.name || 'Товар снят с продажи')}</h3>
      ${available ? '' : `<p class="danger">Осталось ${p?.stock || 0} шт.</p>`}
      ${changed ? `<button data-accept="${html(p.id)}">Принять новую цену ${price(p.price)}</button>` : ''}
      <div class="bar">
        ${p ? stepper(p, item) : ''}
        <strong>${price(sum)}</strong>
        <button class="plain" data-drop="${html(item.id)}">Убрать</button>
      </div>
    </div>`
  }).join('')
  document.querySelector('#items').innerHTML = lines ?
    `${lines}<h2 class="bar">Товары <span>${price(total)}</span></h2>` :
    `<p>Корзина пуста</p>${link('catalog', 'Перейти в каталог')}`
  form.hidden = !cart.length
  form.querySelector('button[type="submit"]').disabled = conflict
  Commerce.recalculate(form, conflict)
}

function checkout() {
  main.innerHTML = `<h1>Корзина</h1><div class="columns">
    <section id="items"></section>
    <form id="checkout">
      <h2>Оформление заказа</h2>
      <label>Имя<input name="name" autocomplete="name" maxlength="120" required></label>
      <label>Телефон<input type="tel" name="phone" autocomplete="tel" maxlength="40" required></label>
      <label>Как получить заказ<select name="method">
        <option value="pickup">Самовывоз</option><option value="delivery">Доставка</option>
      </select></label>
      <label hidden>Адрес доставки<textarea name="address" autocomplete="street-address" maxlength="500" disabled></textarea></label>
      ${buyerKey ? '<p>Заказ появится в вашем кабинете.</p>' : '<a href="#account">Войти, чтобы сохранить историю заказов</a>'}
      ${shop.mail ? '<label>Почта для уведомлений о заказе<input name="email" type="email" maxlength="199"></label>' : ''}
      ${Commerce.fields()}
      <button type="submit">Оформить заказ</button>
    </form></div>`
  basket()
}

function login() {
  if (sessionStorage.getItem('lkShop')) { main.innerHTML = '<a class="button" href="https://ideav.ru/my/?shop=1">Войти через личный кабинет</a>'; return }
  if (sessionStorage.getItem('demoSession')) { main.innerHTML = '<a class="button" href="/admin">Открыть демо заново</a>'; return }
  main.innerHTML = `<form id="login" class="narrow"><h1>Кабинет владельца</h1>
    <label>Ключ владельца или пароль сотрудника<input type="password" name="password" autocomplete="current-password" required></label>
    <button>Войти</button></form>`
}

function orderCard(o) {
  const id = html(o.id)
  const final = ['completed', 'cancelled'].includes(o.status)
  return `<article>
    <div class="bar"><h2>Заказ №${id}</h2><span>${new Date(o.createdAt).toLocaleString('ru-RU')}</span></div>
    <div>${html(o.name)} · ${html(o.phone)}</div>
    <div>${o.method === 'pickup' ? 'Самовывоз' : 'Доставка · ' + html(o.address)}</div>
    <div class="line">${o.items.map(i => `<div class="bar"><span>${html(i.name)} × ${i.quantity}</span><strong>${price(i.price * i.quantity - (o.commerce?.byProduct?.[i.id] || 0))}</strong></div>`).join('')}</div>
    <div class="bar"><strong class="price">${price(o.total)}</strong>
      <span class="tag ${o.paid ? 'green' : ''}">${o.paid ? 'Оплачен' : 'Не оплачен'}</span>
      <span class="tag">${statuses[o.status]}</span>
    </div>
    ${o.internal ? '<p>Оплата с внутреннего счёта</p>' : ''}
    ${Commerce.order(o)}
    ${shipForm(o)}
    <div class="actions">
      ${o.internal || o.commerce?.payment === 'online' ? '' : `<button class="plain" data-pay="${id}">${o.paid ? 'Снять отметку об оплате' : 'Отметить оплату'}</button>`}
      ${o.status === 'new' ? `<button data-status="processing" data-id="${id}">В работу</button>` : ''}
      ${final ? '' : `<button data-status="completed" data-id="${id}">Завершить</button>
        <button class="plain danger" data-status="cancelled" data-id="${id}">Отменить заказ</button>`}
    </div>
  </article>`
}

function exportOrders() {
  const rows = [['Заказ', 'Дата UTC', 'Статус', 'Оплачен', 'Сумма, руб.', 'Имя', 'Телефон', 'Способ', 'Адрес', 'Состав']]
  for (const o of orders) {
    rows.push([o.id, o.createdAt, statuses[o.status], o.paid ? 'Да' : 'Нет',
      (o.total / 100).toFixed(2).replace('.', ','), o.name, o.phone,
      o.method === 'pickup' ? 'Самовывоз' : 'Доставка', o.address,
      o.items.map(i => `${i.name} × ${i.quantity} (${price(i.price)})`).join(', ')])
  }
  function cell(value) {
    const text = String(value).replace(/[\r\n\t]/g, ' ').replaceAll('"', '""')
    return '"' + (/^\s*[=+@-]/.test(text) ? "'" : '') + text + '"'
  }
  const csv = rows.map(row => row.map(cell).join(';')).join('\r\n')
  const download = document.createElement('a')
  download.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
  download.download = 'orders.csv'
  download.click()
  setTimeout(() => URL.revokeObjectURL(download.href), 1000)
}

function summary() {
  const groups = [
    ['Все заказы', orders],
    ['Оплачены без отмен', orders.filter(o => o.paid && o.status !== 'cancelled')],
    ['Отменены', orders.filter(o => o.status === 'cancelled')],
  ]
  return `<article class="bar">${groups.map(([label, list]) =>
    `<div>${label} · ${list.length}<h2>${price(list.reduce((sum, o) => sum + o.total, 0))}</h2></div>`
  ).join('')}</article>`
}

async function admin(tab) {
  if (!allowedTabs().includes(tab)) {
    location.hash = allowedTabs()[0]
    return
  }
  main.innerHTML = `<div class="bar"><h1>Кабинет владельца</h1><button class="plain" data-logout>Выйти</button></div>
    <div class="bar"><nav>${allowedTabs().map(key => link(key, tabs[key])).join('')}</nav>
    ${tab === 'orders' ? '<div class="actions"><button class="plain" data-export>Скачать CSV</button><button data-refresh>Обновить</button></div>' :
      tab === 'products' ? '<button data-edit="">+ Добавить товар</button>' : ''}</div>
    <div id="workspace"></div>`
  const target = document.querySelector('#workspace')
  if (tab === 'pages') return CMS.admin({main:target,api,run,refresh})
  watchOrders()
  if (tab === 'orders') document.querySelector('#changes').hidden = true
  if (tab === 'metrics') return Metrics.admin(target)
  if (tab === 'extensions') return Extensions.admin(target)
  if (tab === 'setup') return setupView(target)
  if (tab === 'clients') return clientsView(target)
  if (tab === 'exchange') return target.append(exchangePanel(password))
  if (tab === 'warehouse') return stockView(target)
  if (tab === 'commerce') {
    target.id = 'commerce-admin'
    return Commerce.admin()
  }
  if (tab === 'orders') {
    target.innerHTML = `<section class="stack">${summary()}
      <div class="bar">
        <input type="search" id="search" aria-label="Найти заказ" placeholder="Номер, покупатель, телефон или товар">
        <label>Статус<select id="status-filter"><option value="">Все заказы</option>
          ${Object.entries(statuses).map(([key,label]) => `<option value="${key}">${label}</option>`).join('')}</select></label>
        <label>Оплата<select id="paid-filter"><option value="">Любая</option><option value="true">Оплачено</option><option value="false">Ожидается</option></select></label>
      </div>
      <div id="results" class="stack"></div>
    </section>`
    const search = target.querySelector('#search')
    const status = target.querySelector('#status-filter')
    const paid = target.querySelector('#paid-filter')
    const filter = () => {
      const term = search.value.trim().toLowerCase()
      const matching = orders.filter(o => (!status.value || o.status === status.value) &&
        (!paid.value || String(o.paid) === paid.value) &&
        [o.id,o.name,o.phone,...o.items.map(i => i.name)].some(value => String(value).toLowerCase().includes(term)))
      target.querySelector('#results').innerHTML = matching.map(orderCard).join('') || '<p>Заказов не найдено.</p>'
    }
    search.oninput = status.onchange = paid.onchange = filter
    return filter()
  }
  target.innerHTML = `
    <section class="stack">${shop[tab].map(row => `<div class="bar line"><div class="grow"><h3>${html(row.name || row.title)}</h3>
        ${price(row.price) + ' · Остаток ' + row.stock}
        </div><button class="plain" data-edit="${html(row.id)}">Изменить</button>
        <button class="plain danger" data-delete="${html(row.id)}">Удалить</button></div>`).join('') || '<p>Нет записей.</p>'}</section>`
}

function editor(id) {
  const row = find(shop[route()], id) || {}
  modal.innerHTML = `<form id="editor" data-id="${html(id)}">
    <h2 id="editorTitle">Товар</h2>
    <div role="alert" hidden></div>
    <label>Название<input name="name" maxlength="120" required value="${html(row.name)}"></label>
      <label>Категория<input name="category" maxlength="80" value="${html(row.category)}"></label>
      <label>Модель для объединения вариантов<input name="model" maxlength="80" value="${html(row.model)}"></label>
      <label>Характеристики<textarea name="specs" maxlength="1000">${html(row.specs)}</textarea></label>
      <label>Галерея до 5 фото<input type="file" id="gallery" multiple accept="image/jpeg,image/png,image/webp"></label>
      ${row.images ? '<label><input type="checkbox" id="clear-images"> Удалить прежнюю галерею</label>' : ''}
      <label>Фото до 8 МБ<input type="file" id="photo" accept="image/jpeg,image/png,image/webp"></label>
      ${row.hasPhoto ? '<label><input type="checkbox" id="remove-photo"> Убрать фото</label>' : ''}
      <label>Описание<textarea name="description" maxlength="4000" rows="4">${html(row.description)}</textarea></label>
      ${Currency.fields(row)}
      <label>Остаток, шт.<input type="number" name="stock" required min="0" max="1000000" value="${row.stock ?? 0}"></label>
    <div class="actions"><button>Сохранить</button><button type="button" class="plain" data-close>Закрыть</button></div>
  </form>`
  modal.showModal()
}

async function render() {
  const tab = route()
  if (tab === 'receipt' && buyerKey) await api('client/profile')
  if (tab === 'receipt' && !receipt) receipt = await Commerce.recover()
  if (/^(confirm|unsubscribe)\/[a-f0-9-]{36}$/.test(tab)) {
    const [action,key] = tab.split('/')
    main.innerHTML = `<button id="mail-action">${action === 'confirm' ? 'Подтвердить подписку' : 'Отписаться от новостей'}</button>`
    document.querySelector('#mail-action').onclick = event => {
      event.stopPropagation()
      run(async () => {
        await api('client/' + action,'POST',{key})
        main.textContent = 'Запрос обработан.'
      })
    }
    return
  }
  if (tab === 'account') return accountView()
  if (CMS.matches(tab)) return CMS.view({main,api,run,tab})
  if (Object.hasOwn(tabs, tab)) {
    if (!password) return login()
    if (!role) role = (await api('role')).role
    if (tab === 'orders' && allowedTabs().includes(tab)) orders = await api('orders')
    await admin(tab)
  } else if (tab === 'cart') {
    checkout()
  } else if (tab.startsWith('product/')) {
    const p = find(shop.products, tab.slice(8))
    if (p) document.title = p.name + ' · ' + shop.name
    main.innerHTML = p ? productCard(p, true) : '<h1>Товар не найден</h1>'
  } else if (tab === 'receipt' && receipt) {
    main.innerHTML = `<article class="page"><h1>Заказ №${receipt.id} принят</h1>
      <h2>Сумма заказа ${price(receipt.total)}</h2>${Commerce.receipt()}${link('catalog', 'Вернуться в каталог')}</article>`
  } else {
    main.innerHTML = `<div class="bar"><h1>Каталог</h1>
      <input id="search" type="search" aria-label="Поиск товаров" placeholder="Поиск по названию и описанию"></div>
      ${Object.keys(shop.rates).length ? `<label>Показать эквивалент цены · расчёты в рублях<select id="currency">
        <option value="RUB">RUB</option>${Object.keys(shop.rates).map(c => `<option>${c}</option>`).join('')}</select></label>` : ''}
      <label>Категория<select id="category"><option value="">Все товары</option>
        ${[...new Set(shop.products.map(p => p.category).filter(Boolean))].sort().map(c => `<option value="${html(c)}">${html(c)}</option>`).join('')}
      </select></label>
      ${Extensions.filters()}
      <div id="grid"></div>`
    for (const el of main.querySelectorAll('#selection,#available,#max-price,.ext-filter input')) el.oninput = catalog
    document.querySelector('#currency')?.addEventListener('change',catalog)
    document.querySelector('#category').onchange = catalog
    document.querySelector('#search').oninput = catalog
    catalog()
    Metrics.catalog(main.querySelector('h1'))
  }
}

let firstPage = true
function navigate(initialShop) {
  return run(async () => {
    modal.close()
    if (!firstPage || location.hash) main.innerHTML = '<p>Загружаем…</p>'
    firstPage = false
    await refresh(initialShop)
    if (route() === 'cart' && pendingOrder?.requestId) {
      receipt = await api('receipt', 'POST', { requestId: pendingOrder.requestId })
      if (receipt) return finishOrder()
    }
    await render()
    window.scrollTo(0, 0)
  })
}

document.addEventListener('change', event => {
  if (event.target.name !== 'method') return
  const address = event.target.form.elements.address
  address.required = event.target.value === 'delivery'
  address.disabled = address.parentElement.hidden = !address.required
})

async function productPhoto(file) {
  if (file.size > 8 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Выберите JPEG, PNG или WebP до 8 МБ.')
  }
  const image = await createImageBitmap(file)
  const scale = Math.min(1, 1024 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return canvas.toDataURL('image/jpeg', 0.82).split(',')[1]
}

document.addEventListener('submit', event => {
  event.preventDefault()
  const form = event.target
  const data = Object.fromEntries(new FormData(form))
  run(async () => {
    if (form.id === 'settings') {
      await api('setup','PUT',{...data,version:shop.config.version})
      await refresh()
      form.querySelector('output').textContent = 'Настройки сохранены.'
      return
    }
    if (form.dataset.client) return contactSubmit(form,data)
    if (form.id === 'buyer') {
      buyerSession((await api('account/' + event.submitter.value,'POST',data)).token)
      await accountView()
    } else if (form.hasAttribute('data-move')) {
      const product = Number(data.product)
      const ref = form.dataset.ref ||= crypto.randomUUID()
      await api('warehouse','POST',{...data,ref,product,qty:Number(data.qty),sale:Number(data.sale),
        version: find(shop.products,product)?.version})
      await refresh()
      await render()
    } else if (form.id === 'login') {
      password = data.password
      role = (await api('role')).role
      if (role === 'owner' && await fetch('/hosting-billing', {redirect:'error'}).then(r => r.ok).catch(() => false)) {
        try { sessionStorage.setItem('shopOwner', password) } catch {}
        ownerTools.hidden = false
        document.querySelector('#store-address').textContent = location.origin + '/#orders'
        document.querySelector('#store-key').textContent = password
      }
      await render()
    } else if (form.id === 'checkout') {
      const payload = { ...data, items: cart }
      const requestId = await orderKey(payload)
      try {
        receipt = await api('orders', 'POST', { ...payload, requestId, exposure: Metrics.key() })
      } catch (err) {
        if (err.status === 409) {
          await refresh()
          basket()
        }
        throw err
      }
      finishOrder()
    } else if (form.id === 'editor') {
      const id = form.dataset.id
      const tab = route()
      if (tab === 'products') {
        const pictures = [...form.querySelector('#gallery').files]
        if (pictures.length > 5) throw new Error('Выберите до пяти фотографий.')
        data.images = []
        for (const picture of pictures) data.images.push(await productPhoto(picture))
        data.clearImages = Boolean(form.querySelector('#clear-images')?.checked)
        const file = form.querySelector('#photo').files[0]
        if (file) data.photo = await productPhoto(file)
        else if (form.querySelector('#remove-photo')?.checked) data.photo = null
        data.price = Math.round(Number(data.price) * 100)
        data.stock = Number(data.stock)
        if (id) data.expectedVersion = find(shop.products, id).version
      }
      await api(id ? tab + '/' + id : tab, id ? 'PUT' : 'POST', data)
      modal.close()
      await refresh()
      await admin(tab)
    }
  })
})

function changeCart(action) {
  const id = action.add || action.remove || action.drop || action.accept
  const item = find(cart, id)
  const p = find(shop.products, id)
  if (action.add) {
    if (!item && cart.length >= 100) throw new Error('В корзине уже 100 разных товаров.')
    if (!item) cart.push({ id: p.id, quantity: 1, price: p.price })
    else if (item.quantity < Math.min(p.stock, 1000)) item.quantity++
  } else if (action.accept) item.price = p.price
  else if (action.drop || item.quantity === 1) cart.splice(cart.indexOf(item), 1)
  else item.quantity--
  updateCount()
  if (route() === 'cart') basket()
  else if (route().startsWith('product/')) main.innerHTML = productCard(p, true)
  else catalog()
}

document.addEventListener('click', event => {
  const button = event.target.closest('button')
  if (!button || (button.form && button.type === 'submit')) return
  const action = button.dataset
  run(async () => {
    if (action.extension || action.toggle) return Extensions.change(action)
    if ('share' in action) {
      const url = location.origin + '/' + route()
      if (navigator.share) {
        try { await navigator.share({ title: document.title, url }) }
        catch (err) { if (err.name !== 'AbortError') throw err }
      } else {
        await navigator.clipboard.writeText(url)
        button.textContent = 'Ссылка скопирована'
      }
      return
    }
    if ('exit' in action || action.wallet || action.again || action.cancel || action.address) return buyerAction(action)
    if ('close' in action) modal.close()
    else if ('export' in action) exportOrders()
    else if ('edit' in action) editor(action.edit)
    else if ('logout' in action) {
      stopWatching()
      role = undefined
      password = ''
      forgetOwner()
      orders = []
      login()
    } else if (action.delete) {
      const tab = route()
      const row = find(shop[tab], action.delete)
      if (!confirm(`Удалить «${row.name || row.title}»?`)) return
      await api(tab + '/' + action.delete, 'DELETE')
      await refresh()
      await admin(tab)
    } else if ('refresh' in action || action.pay || action.status) {
      if (action.pay) {
        const paid = !find(orders, action.pay).paid
        if (!confirm(`${paid ? 'Подтвердить оплату' : 'Снять отметку об оплате'} заказа №${action.pay}?`)) return
        await api('orders/' + action.pay, 'PATCH', { paid })
      } else if (action.status) {
        if (action.status !== 'processing' && !confirm(`${action.status === 'completed' ? 'Завершить' : 'Отменить'} заказ №${action.id}? Изменить статус позже не получится.`)) return
        await api('orders/' + action.id, 'PATCH', { status: action.status })
      }
      orders = await api('orders')
      await admin('orders')
    } else if (action.add || action.remove || action.drop || action.accept) changeCart(action)
  })
})

try {
  const saved = JSON.parse(localStorage.getItem('cart'))
  if (Array.isArray(saved) && saved.length <= 100 && saved.every(item =>
    Number.isSafeInteger(item?.id) && Number.isSafeInteger(item.price) &&
    Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 1000)) cart = saved
} catch { /* No stored cart */ }
updateCount()
window.addEventListener('hashchange', () => navigate())
const startup = navigate(document.currentScript?.demoShop)
if (document.currentScript?.demoShop) {
  delete document.currentScript.demoShop
  startup.finally(() => document.querySelector('#demo-loading')?.remove())
}
