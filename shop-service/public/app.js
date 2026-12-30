'use strict'

const main = document.querySelector('main')
const modal = document.querySelector('dialog')
const error = document.querySelector('#error')
const tabs = { orders: 'Заказы', products: 'Товары', pages: 'Страницы' }
const statuses = { new: 'Новый', processing: 'В работе', completed: 'Выполнен', cancelled: 'Отменён' }
const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' })
const price = cents => money.format(cents / 100)
const html = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const route = () => location.hash.slice(1) || location.pathname.slice(1) || 'catalog'
const find = (list, id) => list.find(row => String(row.id) === String(id))
let shop, password, receipt
let orders = []
let cart = []
let busy = false
let pendingOrder
try { pendingOrder = JSON.parse(sessionStorage.getItem('pendingOrder')) } catch { /* Memory only */ }

function finishOrder() {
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
  if (path !== 'shop' && path !== 'receipt' && !(path === 'orders' && method === 'POST')) {
    headers.Authorization = 'Bearer ' + password
  }
  const response = await fetch('/api/' + path, { method, headers, body: JSON.stringify(body), cache: 'no-store' })
  if (response.status === 401) {
    password = ''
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

async function refresh() {
  shop = await api('shop')
  document.title = shop.name
  document.querySelector('#name').textContent = shop.name
  document.querySelector('#links').innerHTML = link('catalog', 'Каталог') +
    shop.pages.map(page => link('page/' + page.slug, page.title)).join('')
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

function productCard(p, detail = false) {
  return `<article class="${detail ? 'page' : ''}">
    ${p.hasPhoto ? `<img class="photo" loading="lazy" src="/photo/${p.id}.jpg" alt="${html(p.name)}">` : ''}
    ${p.category ? `<small>${html(p.category)}</small>` : ''}
    <span class="tag ${p.stock ? 'green' : ''}">${p.stock ? 'В наличии · ' + p.stock : 'Нет в наличии'}</span>
    ${detail ? `<h1>${html(p.name)}</h1>` : `<h2>${link('product/' + p.id, p.name)}</h2>`}
    <p class="copy">${html(p.description)}</p>
    <div class="bar"><strong class="price">${price(p.price)}</strong>${stepper(p, find(cart, p.id))}</div>
  </article>`
}

function catalog() {
  const query = document.querySelector('#search').value.trim().toLowerCase()
  const category = document.querySelector('#category').value
  const list = shop.products.filter(p => (!category || p.category === category) && (p.name + ' ' + p.description).toLowerCase().includes(query))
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
    `${lines}<h2 class="bar">Итого <span>${price(total)}</span></h2>` :
    `<p>Корзина пуста</p>${link('catalog', 'Перейти в каталог')}`
  form.hidden = !cart.length
  form.querySelector('button').disabled = conflict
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
      <button>Оформить заказ</button>
    </form></div>`
  basket()
}

function login() {
  main.innerHTML = `<form id="login" class="narrow"><h1>Кабинет владельца</h1>
    <label>Пароль<input type="password" name="password" autocomplete="current-password" required></label>
    <button>Войти</button></form>`
}

function orderCard(o) {
  const id = html(o.id)
  const final = ['completed', 'cancelled'].includes(o.status)
  return `<article>
    <div class="bar"><h2>Заказ №${id}</h2><span>${new Date(o.createdAt).toLocaleString('ru-RU')}</span></div>
    <div>${html(o.name)} · ${html(o.phone)}</div>
    <div>${o.method === 'pickup' ? 'Самовывоз' : 'Доставка · ' + html(o.address)}</div>
    <div class="line">${o.items.map(i => `<div class="bar"><span>${html(i.name)} × ${i.quantity}</span><strong>${price(i.price * i.quantity)}</strong></div>`).join('')}</div>
    <div class="bar"><strong class="price">${price(o.total)}</strong>
      <span class="tag ${o.paid ? 'green' : ''}">${o.paid ? 'Оплачен' : 'Не оплачен'}</span>
      <span class="tag">${statuses[o.status]}</span>
    </div>
    <div class="actions">
      <button class="plain" data-pay="${id}">${o.paid ? 'Снять отметку об оплате' : 'Отметить оплату'}</button>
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

function admin(tab) {
  main.innerHTML = `<div class="bar"><h1>Кабинет владельца</h1><button class="plain" data-logout>Выйти</button></div>
    <div class="bar"><nav>${Object.entries(tabs).map(([key, name]) => link(key, name)).join('')}</nav>
    ${tab === 'orders' ? '<div class="actions"><button class="plain" data-export>Скачать CSV</button><button data-refresh>Обновить</button></div>' :
      `<button data-edit="">+ Добавить ${tab === 'pages' ? 'страницу' : 'товар'}</button>`}</div>
    <section class="stack">${tab === 'orders' ? summary() + (orders.map(orderCard).join('') || '<p>Заказов пока нет.</p>') :
      shop[tab].map(row => `<div class="bar line"><div class="grow"><h3>${html(row.name || row.title)}</h3>
        ${tab === 'pages' ? link('page/' + row.slug, '#' + row.slug) : price(row.price) + ' · Остаток ' + row.stock}
        </div><button class="plain" data-edit="${html(row.id)}">Изменить</button>
        <button class="plain danger" data-delete="${html(row.id)}">Удалить</button></div>`).join('') || '<p>Нет записей.</p>'}</section>`
}

function editor(id) {
  const page = route() === 'pages'
  const row = find(shop[route()], id) || {}
  modal.innerHTML = `<form id="editor" data-id="${html(id)}">
    <h2 id="editorTitle">${page ? 'Страница' : 'Товар'}</h2>
    <div role="alert" hidden></div>
    ${page ? `<label>Заголовок<input required name="title" maxlength="120" value="${html(row.title)}"></label>
      <label>Адрес страницы<input name="slug" pattern="[a-z0-9\\-]{1,80}" placeholder="about-us" required value="${html(row.slug)}"></label>
      <label>Текст<textarea rows="8" name="text" maxlength="20000" required>${html(row.text)}</textarea></label>` :
      `<label>Название<input name="name" maxlength="120" required value="${html(row.name)}"></label>
      <label>Категория<input name="category" maxlength="80" value="${html(row.category)}"></label>
      <label>Фото до 8 МБ<input type="file" id="photo" accept="image/jpeg,image/png,image/webp"></label>
      ${row.hasPhoto ? '<label><input type="checkbox" id="remove-photo"> Убрать фото</label>' : ''}
      <label>Описание<textarea name="description" maxlength="4000" rows="4">${html(row.description)}</textarea></label>
      <label>Цена, ₽<input type="number" name="price" required min="0.01" max="10000000" step="0.01" value="${id ? row.price / 100 : ''}"></label>
      <label>Остаток, шт.<input type="number" name="stock" required min="0" max="1000000" value="${row.stock ?? 0}"></label>`}
    <div class="actions"><button>Сохранить</button><button type="button" class="plain" data-close>Закрыть</button></div>
  </form>`
  modal.showModal()
}

async function render() {
  const tab = route()
  if (Object.hasOwn(tabs, tab)) {
    if (!password) return login()
    if (tab === 'orders') orders = await api('orders')
    admin(tab)
  } else if (tab === 'cart') {
    checkout()
  } else if (tab.startsWith('product/')) {
    const p = find(shop.products, tab.slice(8))
    if (p) document.title = p.name + ' · ' + shop.name
    main.innerHTML = p ? productCard(p, true) : '<h1>Товар не найден</h1>'
  } else if (tab.startsWith('page/')) {
    const page = shop.pages.find(p => 'page/' + p.slug === tab)
    if (page) document.title = page.title + ' · ' + shop.name
    main.innerHTML = page ? `<article class="page"><h1>${html(page.title)}</h1><div class="copy">${html(page.text)}</div></article>` : '<h1>Страница не найдена</h1>'
  } else if (tab === 'receipt' && receipt) {
    main.innerHTML = `<article class="page"><h1>Заказ №${receipt.id} принят</h1>
      <h2>Сумма заказа ${price(receipt.total)}</h2>${link('catalog', 'Вернуться в каталог')}</article>`
  } else {
    main.innerHTML = `<div class="bar"><h1>Каталог</h1>
      <input id="search" type="search" aria-label="Поиск товаров" placeholder="Поиск по названию и описанию"></div>
      <label>Категория<select id="category"><option value="">Все товары</option>
        ${[...new Set(shop.products.map(p => p.category).filter(Boolean))].sort().map(c => `<option value="${html(c)}">${html(c)}</option>`).join('')}
      </select></label>
      <div id="grid"></div>`
    document.querySelector('#category').onchange = catalog
    document.querySelector('#search').oninput = catalog
    catalog()
  }
}

function navigate() {
  run(async () => {
    modal.close()
    main.innerHTML = '<p>Загружаем…</p>'
    await refresh()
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
    if (form.id === 'login') {
      password = data.password
      orders = await api('orders')
      admin(route())
    } else if (form.id === 'checkout') {
      const payload = { ...data, items: cart }
      const requestId = await orderKey(payload)
      try {
        receipt = await api('orders', 'POST', { ...payload, requestId })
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
      admin(tab)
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
    if ('close' in action) modal.close()
    else if ('export' in action) exportOrders()
    else if ('edit' in action) editor(action.edit)
    else if ('logout' in action) {
      password = ''
      orders = []
      login()
    } else if (action.delete) {
      const tab = route()
      const row = find(shop[tab], action.delete)
      if (!confirm(`Удалить «${row.name || row.title}»?`)) return
      await api(tab + '/' + action.delete, 'DELETE')
      await refresh()
      admin(tab)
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
      admin('orders')
    } else changeCart(action)
  })
})

try {
  const saved = JSON.parse(localStorage.getItem('cart'))
  if (Array.isArray(saved) && saved.length <= 100 && saved.every(item =>
    Number.isSafeInteger(item?.id) && Number.isSafeInteger(item.price) &&
    Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 1000)) cart = saved
} catch { /* No stored cart */ }
updateCount()
window.addEventListener('hashchange', navigate)
navigate()
