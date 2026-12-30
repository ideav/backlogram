'use strict'

let buyerKey, role
try { buyerKey = sessionStorage.getItem('buyer') } catch { /* Private browsing */ }

function buyerSession(key) {
  if (key !== buyerKey) {
    Commerce.forget()
    Metrics.forget()
  }
  buyerKey = key
  try {
    if (key) sessionStorage.setItem('buyer', key)
    else sessionStorage.removeItem('buyer')
  } catch { /* Memory only */ }
}

const roleTabs = {
  manager: ['orders','warehouse'],
  warehouse: ['products','warehouse'],
  editor: ['pages'],
}

function allowedTabs() {
  return role === 'owner' ? Object.keys(tabs) : roleTabs[role] || []
}

function shipments(o) {
  return o.shipments.map(s => `<p>${html(s.created.slice(0,10))} · ${s.qty > 0 ? 'Выдано' : 'Возвращено'}
    ${html(find(o.items,s.product)?.name)} × ${Math.abs(s.qty)} · ${html(s.tracking)}</p>`).join('')
}

function shipForm(o) {
  return shipments(o) + (['new','processing','completed'].includes(o.status) ? `
    <details><summary>${o.status === 'completed' ? 'Возврат товара на склад' : 'Частичная отгрузка или возврат'}</summary>
      <p>${o.status === 'completed' ? 'Возврат на склад не переводит деньги покупателю.' : 'До закрытия заказа возвращённый товар остаётся в резерве. Отмена освобождает резерв.'}</p>
      <form data-move>
        <input type="hidden" name="sale" value="${o.id}">
        <select aria-label="Операция" name="kind">${o.status === 'completed' ? '' : '<option value="ship">Отгрузка</option>'}<option value="return">Возврат</option></select>
        <select aria-label="Позиция" name="product">${o.items.map(i => `<option value="${i.id}">${html(i.name)} × ${i.quantity}</option>`).join('')}</select>
        <label>Количество<input name="qty" type="number" min="1" required></label>
        <label>Номер накладной или пояснение<input name="note" maxlength="160"></label>
        <button>Провести</button>
      </form>
    </details>` : '')
}

async function stockView(target) {
  const rows = await api('warehouse')
  target.innerHTML = `<div class="columns">
    <form data-move>
      <h2>Складской документ</h2>
      <label>Операция<select name="kind"><option value="receive">Приход</option><option value="writeoff">Списание</option>
        <option value="count">Инвентаризация — фактический остаток</option></select></label>
      <label>Товар<select name="product" required>${shop.products.map(p =>
        `<option value="${p.id}">${html(p.name)} · ${p.stock} шт.</option>`).join('')}</select></label>
      <label>Количество<input name="qty" type="number" min="0" required></label>
      <label>Поставщик<input name="partner" maxlength="160"></label>
      <label>Накладная или основание<input name="note" maxlength="160" required></label>
      <button>Провести</button>
    </form>
    <section><h2>Движение товаров</h2>
      <p>Последние 500 записей, время UTC</p>
      ${rows.map(r => `<div class="line"><small>№ ${r.id} · ${html(r.created)}</small>
        <h3>${html(r.name)} · ${r.delta > 0 ? '+' : ''}${r.delta} → ${r.balance} шт.</h3>
        ${html([r.kind,r.partner,r.note].filter(Boolean).join(' · '))}</div>`).join('')}
    </section></div>`
}

let historyRows = []
async function accountView() {
  if (!buyerKey) {
    main.innerHTML = `<form class="narrow" id="buyer"><h1>Мои заказы</h1>
      <p>Войдите до оформления, чтобы сохранить заказ в кабинете.</p>
      <label>Логин<input name="login" autocomplete="username" minlength="3" maxlength="64" required></label>
      <label>Пароль от 12 символов<input type="password" name="password" minlength="12" maxlength="128" autocomplete="current-password" required></label>
      <label>Код переноса (если выдан)<input name="activation" maxlength="48" autocomplete="off"></label>
      <button value="login">Войти</button><button value="register" class="plain">Создать кабинет</button></form>`
    socialLogin(main)
    return
  }
  historyRows = await api('account/orders')
  const profile = await api('client/profile')
  main.innerHTML = `<div class="bar"><h1>Мои заказы</h1><button data-exit>Выйти</button></div>
    ${conversation(profile)}
    ${historyRows.map(o => `<article><h2>№ ${o.id} · ${statuses[o.status]} · ${price(o.total)}</h2>
      <p>${new Date(o.createdAt).toLocaleString('ru-RU')} · ${o.paid ? 'Оплачен' : 'Не оплачен'}</p>
      ${o.items.map(i => `<div>${html(i.name)} × ${i.quantity}</div>`).join('')}
      <p>${o.method === 'delivery' ? html(o.address) : 'Самовывоз'}</p>
      ${shipments(o)}
      ${o.tracking ? '<p>Отправление ' + html(o.tracking) + '</p>' : ''}
      ${o.payable && !o.paid && ['new','processing'].includes(o.status) && profile.balance >= o.total ?
        `<button data-wallet="${o.id}">Оплатить со счёта ${price(o.total)}</button>` : ''}
      <div class="actions"><button data-again="${o.id}">Повторить по текущим ценам</button>
      ${o.status === 'new' && !o.paid ? `
        ${o.method === 'delivery' ? `<button class="plain" data-address="${o.id}">Изменить адрес</button>` : ''}
        <button class="plain danger" data-cancel="${o.id}">Отменить заказ</button>` : ''}</div></article>`).join('') || '<p>Здесь появятся заказы, оформленные после входа.</p>'}`
}

async function buyerAction(action) {
  if ('exit' in action) {
    await api('account/logout','POST',{})
    buyerSession()
    historyRows = []
  } else if (action.wallet) {
    if (!confirm('Списать ' + price(find(historyRows,action.wallet).total) + ' со счёта?')) return
    await api('client/pay','POST',{id:Number(action.wallet)})
  } else if (action.again) {
    const next = find(historyRows, action.again).items.filter(i => !i.gift).map(item => {
      const p = find(shop.products,item.id)
      if (!p || p.stock < item.quantity) throw new Error('Недостаточно товара «' + item.name + '». Измените состав в каталоге.')
      return { id:p.id, price:p.price, quantity:item.quantity }
    })
    if (cart.length && !confirm('Заменить содержимое корзины?')) return
    cart = next
    updateCount()
    location.hash = 'cart'
    return
  } else if (action.cancel) {
    if (!confirm('Отменить заказ?')) return
    await api('account/cancel','POST',{id:Number(action.cancel)})
  } else {
    const address = prompt('Новый адрес в той же зоне доставки',find(historyRows,action.address).address)
    if (!address) return
    await api('account/address','POST',{id:Number(action.address),address})
  }
  await accountView()
}

function recommendations(p) {
  const others = shop.products.filter(row => row.id !== p.id && row.stock > 0)
  const variants = others.filter(row => p.model && p.model === row.model)
  const similar = others.filter(row => p.category && row.category === p.category && !variants.includes(row)).slice(0,4)
  return [['Другие варианты',variants],['Похожие товары',similar]].map(([heading,rows]) =>
    rows.length ? `<h2>${heading}</h2>` + rows.map(row =>
      `<div>${link('product/'+row.id,row.name)} · ${price(row.price)}</div>`).join('') : '').join('')
}
