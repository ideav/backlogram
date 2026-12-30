'use strict'

const Commerce = (() => {
  const labels = { cash: 'Наличными при получении', card: 'Картой при получении', invoice: 'По счёту', online: 'Онлайн через ЮKassa' }
  const states = { creating: 'Запрошено', pending: 'В обработке', succeeded: 'Успешно', canceled: 'Отменено' }
  let key
  function forget() {
    key = undefined
    receipt = undefined
    pendingOrder = undefined
    try {
      sessionStorage.removeItem('lastReceipt')
      sessionStorage.removeItem('pendingOrder')
    } catch { /* Session memory only */ }
    document.querySelector('#commerce-receipt')?.closest('article')?.remove()
    document.querySelector('#invoice-print')?.remove()
  }
  function remember(requestId) {
    key = requestId
    try { sessionStorage.setItem('lastReceipt', key) } catch { /* Session memory only */ }
  }
  async function recover() {
    try { key ||= sessionStorage.getItem('lastReceipt') } catch { /* Session memory only */ }
    const requestId = key
    const result = requestId && await api('receipt', 'POST', { requestId })
    return requestId === key ? result : undefined
  }
  function priceTag(product) {
    return product.promoPrice ? `<del>${price(product.price)}</del> ${price(product.promoPrice)}
      <small class="commerce-condition">Одна акция на заказ. Итоговая цена зависит от состава корзины.</small>` : price(product.price)
  }
  function fields() {
    const c = shop.commerce
    return `<label hidden>Тариф доставки<select name="tariffIndex">${c.tariffs.map((t, i) =>
      `<option value="${i}">${html(t.name)} · ${price(t.fee)}${t.freeFrom ? ' · бесплатно от ' + price(t.freeFrom) : ''}</option>`).join('')}</select></label>
      <label ${c.invoice ? '' : 'hidden'}>Плательщик<select name="payer"><option value="person">Физическое лицо</option>
        <option value="company">Организация или ИП</option></select></label>
      <label hidden>Организация или ИП<input name="company" maxlength="180" autocomplete="organization"></label>
      <label hidden>ИНН<input name="inn" maxlength="12" inputmode="numeric" pattern="[0-9]{10}([0-9]{2})?"></label>
      <label>Оплата<select name="payment" required>${Object.entries(labels).filter(([k]) => c[k]).map(([k, v]) =>
        `<option value="${k}">${v}${k === 'online' && c.testMode ? ' (тест)' : ''}</option>`).join('')}</select></label>
      <label hidden>Почта для чека<input name="receiptEmail" autocomplete="email" type="email" maxlength="200"></label>
      <label>Промокод<input name="coupon" maxlength="40"></label>
      <small>Действует одна акция на заказ. Скидки на разные товары не суммируются. Промокод заменяет автоматическую скидку.</small>
      <input type="hidden" name="expectedTotal"><input type="hidden" name="commerceVersion"><input type="hidden" name="expectedGift">
      <div class="stack" id="commerce-total" aria-live="polite"></div>`
  }

  let generation = 0
  let delay
  function recalculate(form, conflict) {
    const revision = ++generation
    clearTimeout(delay)
    if (conflict !== undefined) form.dataset.conflict = String(conflict)
    const c = shop.commerce
    const f = form.elements
    const submit = form.querySelector('button:not([type=button])')
    const panel = form.querySelector('#commerce-total')
    f.method.querySelector('[value=delivery]').disabled = !c.tariffs.length
    const company = f.payer.value === 'company'
    for (const field of [f.company, f.inn]) {
      field.required = company
      field.disabled = field.parentElement.hidden = !company
    }
    if (company) f.payment.value = 'invoice'
    for (const option of f.payment.options) option.disabled = company && option.value !== 'invoice'
    f.tariffIndex.disabled = f.tariffIndex.parentElement.hidden = f.method.value !== 'delivery'
    f.receiptEmail.required = f.payment.value === 'online' && c.fiscal
    f.receiptEmail.disabled = f.receiptEmail.parentElement.hidden = !f.receiptEmail.required
    submit.disabled = true
    f.expectedTotal.value = ''
    panel.textContent = ''
    if (form.dataset.conflict === 'true' || !cart.length) return
    panel.textContent = 'Считаем сумму…'
    delay = setTimeout(async () => {
      try {
        const q = await api('commerce/quote', 'POST', {
          items: cart, method: f.method.value, tariffIndex: f.tariffIndex.value, coupon: f.coupon.value, payment: f.payment.value,
        })
        if (generation !== revision) return
        if (q.version !== c.version) throw new Error('Условия изменились. Обновите страницу.')
        f.expectedTotal.value = q.total
        f.expectedGift.value = q.gift?.id || 0
        f.commerceVersion.value = q.version
        panel.innerHTML = breakdown(q) + `<h2 class="bar">Итого <span>${price(q.total)}</span></h2>`
        submit.disabled = false
      } catch (error) {
        if (generation === revision) panel.textContent = error.message
      }
    }, 180)
  }
  document.addEventListener('input', event => {
    const field = event.target
    if (field.form?.id === 'checkout' && ['method', 'coupon', 'payment', 'tariffIndex', 'payer'].includes(field.name)) recalculate(field.form)
  })
  function breakdown(q) {
    return `${q.gift ? `<div class="bar"><strong>Подарок · ${html(q.gift.name)}</strong><del>${price(q.gift.price)}</del></div>` : ''}
      <div class="bar"><span>Скидка${q.coupon ? ' · ' + html(q.coupon) : ''}</span><strong>${price(q.discount - (q.gift?.price || 0))}</strong></div>
      <div class="bar"><span>${html(q.tariff || 'Доставка')}</span><strong>${price(q.shipping)}</strong></div>`
  }
  function button(action, title, id = '') {
    return `<button type="button" class="plain" data-commerce="${action}" data-order="${id}">${title}</button>`
  }
  function invoice(q, order) {
    if (!q.instructions || !order || order.status === 'cancelled') return ''
    return `<details><summary>Счёт на оплату</summary><div class="commerce-invoice">
      <h2>Счёт №${order.id} от ${new Date(order.createdAt).toLocaleDateString('ru-RU')}</h2>
      <h3>Получатель и реквизиты</h3><p class="copy">${html(q.instructions)}</p>
      <p>Плательщик · ${html(q.company || order.name)}${q.inn ? ' · ИНН ' + html(q.inn) : ''}</p>
      <table><thead><tr><th>Наименование</th><th>Кол-во</th><th>Цена</th><th>Сумма со скидкой</th></tr></thead>
      <tbody>${order.items.map(i => `<tr><td>${html(i.name)}${i.gift ? ' (в комплекте)' : ''}</td>
        <td>${i.quantity}</td><td>${price(i.price)}</td><td>${price(i.price * i.quantity - (q.byProduct?.[i.id] || 0))}</td></tr>`).join('')}
      ${q.shipping ? `<tr><td>${html(q.tariff)}</td><td>1</td><td>${price(q.shipping)}</td><td>${price(q.shipping)}</td></tr>` : ''}</tbody></table>
      <strong>К оплате ${price(order.total)}</strong><p>Назначение платежа · Оплата по счёту №${order.id}</p>
      ${button('print', 'Распечатать или сохранить в PDF')}</div></details>`
  }
  function info(q, order) {
    return breakdown(q) + `<div class="bar"><strong>${q.payment === 'imported' ? 'Расчёты в исходном магазине' : labels[q.payment]}</strong>
      ${q.testMode ? '<span class="tag">Тестовый режим</span>' : ''}</div>
      ${q.company ? `<p>${html(q.company)} · ИНН ${html(q.inn)}</p>` : ''}
      ${invoice(q, order)}
      ${q.tracking ? 'Отправление ' + html(q.tracking) : ''}
      ${q.link ? `<a href="${html(q.link)}" rel="noreferrer" target="_blank">Отследить отправление</a>` : ''}
      ${Object.entries({ pay: 'Платёж', payReceipt: 'Чек оплаты', settle: 'Чек зачёта', refund: 'Возврат', refundReceipt: 'Чек возврата' })
        .filter(([k]) => q[k]).map(([k, v]) => `<div>${v} · ${html(states[q[k]] || q[k])}</div>`).join('')}`
  }
  function order(o) {
    const q = o.commerce
    if (!q) return ''
    const online = q.payment === 'online' && o.status !== 'cancelled'
    return `<div class="commerce-details">${info(q, o)}
      <div class="actions">
        ${online && q.pay ? button('check', 'Проверить в ЮKassa', o.id) : ''}
        ${online && o.paid && !q.refund && role === 'owner' ? button('refund', 'Вернуть всю сумму', o.id) : ''}
        ${online && o.paid && !q.refund && q.vat && !q.settle ? button('settle', 'Чек при выдаче', o.id) : ''}
      </div>
      ${o.method === 'delivery' && o.status !== 'cancelled' ? `<details><summary>Данные отправления</summary>
        <form data-commerce="shipment" data-order="${o.id}">
        <label>Трек-номер<input name="tracking" maxlength="100" value="${html(q.tracking)}"></label>
        <label>Ссылка службы доставки<input name="link" type="url" maxlength="500" placeholder="https://" value="${html(q.link)}"></label>
        <button>Сохранить отправление</button></form></details>` : ''}</div>`
  }
  async function showReceipt(check = true) {
    const panel = document.querySelector('#commerce-receipt')
    const requestId = key
    if (!panel || !requestId) return
    try {
      const { commerce: q, status } = await api('commerce/' + (check ? 'check' : 'status'), 'POST', { requestId })
      if (requestId !== key || !panel.isConnected) return
      if (!q) return panel.replaceChildren()
      const pay = status !== 'cancelled' && q.payment === 'online' && (!q.pay || ['creating', 'pending'].includes(q.pay))
      panel.innerHTML = info(q, q.invoice && { ...q.invoice, status }) + `<p>${html(statuses[status])}</p><div class="actions">
        ${pay ? button('pay', 'Перейти к оплате') : ''}${button('reload', 'Обновить статус')}</div>`
    } catch (err) {
      if (requestId !== key || !panel.isConnected) return
      panel.innerHTML = html(err.message) + button('reload', 'Повторить проверку')
      if (check) {
        await showReceipt(false)
        panel.insertAdjacentHTML('afterbegin', `<p class="danger">${html(err.message)}</p>`)
      }
    }
  }
  function receiptMarkup() {
    queueMicrotask(() => showReceipt())
    return '<div id="commerce-receipt" class="commerce-details" aria-live="polite">Проверяем заказ…</div>'
  }
  function moneyField(label, name, amount = 0) {
    return `<label>${label}, ₽<input name="${name}" type="number" min="0" step="0.01" required value="${amount / 100}"></label>`
  }
  function row(type, data = {}) {
    const input = (title, name, type = 'text') => `<label>${title}<input name="${name}" type="${type}" value="${html(data[name])}" ${type === 'number' ? 'min="0"' : ''}></label>`
    const product = (label, name, empty) => `<label>${label}<select name="${name}"><option value="0">${empty}</option>
      ${data[name] && !shop.products.some(p => p.id === data[name]) ? `<option selected value="${data[name]}">Товар снят</option>` : ''}
      ${shop.products.map(p => `<option value="${p.id}" ${p.id === data[name] ? 'selected' : ''}>${html(p.name)} · №${p.id}</option>`).join('')}</select></label>`
    return `<div class="commerce-row" data-rule="${type}">${type === 'tariffs' ?
      input('Название', 'name') + moneyField('Стоимость', 'fee', data.fee) + moneyField('Бесплатно от', 'freeFrom', data.freeFrom) :
      product('На что действует', 'product', 'На весь заказ') + input('От количества, шт.', 'quantity', 'number') +
      product('Подарок', 'gift', 'Без подарка') + input('Промокод', 'code') + input('Скидка, %', 'percent', 'number') + moneyField('Скидка', 'fixed', data.fixed) +
      moneyField('Заказ от', 'minimum', data.minimum) + input('По дату (UTC)', 'until', 'date') + input('Лимит заказов', 'limit', 'number')
    }${button('remove', 'Убрать')}</div>`
  }
  async function admin() {
    const panel = document.querySelector('#commerce-admin')
    try {
      const config = await api('manage-commerce/settings')
      panel.innerHTML = `<form data-commerce="settings" data-version="${config.version}">
        <h2>Способы оплаты</h2>
        ${Object.entries(labels).map(([key, label]) =>
          `<label class="commerce-option"><input type="checkbox" name="${key}" ${config[key] ? 'checked' : ''}>${label}</label>`).join('')}
        <label>Реквизиты и порядок оплаты по счёту<textarea name="instructions" maxlength="1500">${html(config.instructions)}</textarea></label>
        ${config.enabled ? '' : '<p>Для онлайн-оплаты подключите ЮKassa в настройках сервера.</p>'}
        <h2>Доставка</h2><p>Самовывоз всегда бесплатный. Порог бесплатной доставки считается после скидки. Ноль отключает порог.</p>
        <div class="stack" data-list="tariffs">${config.tariffs.map(t => row('tariffs', t)).join('')}</div>
        ${button('tariffs', 'Добавить тариф')}
        <h2>Скидки и подарки</h2><p>Укажите процент, сумму или подарок. Для товара количество считается по его строке. Без кода действует одна акция с наибольшей скидкой. Промокод заменяет её. Лимит 0 снимает ограничение на число заказов.</p>
        <p>Подарок добавляется при наличии, если его ещё нет в корзине и осталось место. В чеке 1 копейка из стоимости комплекта относится к подарку. Цена каждой единицы должна оставаться не ниже копейки.</p>
        <div class="stack" data-list="discounts">${config.discounts.map(t => row('discounts', t)).join('')}</div>
        ${button('discounts', 'Добавить скидку')}<button>Сохранить настройки</button>
        <output aria-live="polite"></output></form>`
    } catch (err) { panel.textContent = err.message }
  }
  document.addEventListener('submit', event => {
    const form = event.target
    if (!form.dataset.commerce) return
    event.stopImmediatePropagation()
    event.preventDefault()
    run(async () => {
      if (form.dataset.commerce === 'shipment') {
        await api('manage-commerce/shipment', 'POST', { ...Object.fromEntries(new FormData(form)), id: Number(form.dataset.order) })
        return render()
      }
      const data = { version: Number(form.dataset.version), tariffs: [], discounts: [], instructions: form.elements.instructions.value }
      for (const key of Object.keys(labels)) data[key] = form.elements[key].checked
      for (const item of form.querySelectorAll('[data-rule]')) {
        const rule = {}
        for (const { name, value, type } of item.querySelectorAll('input,select')) {
          rule[name] = ['fee', 'freeFrom', 'fixed', 'minimum'].includes(name) ? Math.round(Number(value) * 100) :
            ['number', 'select-one'].includes(type) ? Number(value) : value
        }
        data[item.dataset.rule].push(rule)
      }
      await api('manage-commerce/settings', 'PUT', data)
      form.dataset.version = data.version + 1
      form.querySelector('output').textContent = 'Настройки сохранены'
    })
  }, true)
  document.addEventListener('click', event => {
    const control = event.target.closest('button[data-commerce]')
    if (!control) return
    event.stopImmediatePropagation()
    const action = control.dataset.commerce
    const id = Number(control.dataset.order)
    if (action === 'print') {
      const documentCopy = control.closest('.commerce-invoice').cloneNode(true)
      documentCopy.querySelector('button').remove()
      documentCopy.id = 'invoice-print'
      document.body.append(documentCopy)
      try { window.print() } finally { documentCopy.remove() }
      return
    }
    run(async () => {
      if (action === 'remove') return control.closest('[data-rule]').remove()
      if (['tariffs', 'discounts'].includes(action)) {
        return control.form.querySelector(`[data-list="${action}"]`).insertAdjacentHTML('beforeend', row(action))
      }
      if (action === 'reload') return showReceipt()
      if (action === 'pay') {
        const result = await api('commerce/pay', 'POST', { requestId: key })
        if (result.redirect) location.assign(result.redirect)
        else await showReceipt(false)
        return
      }
      if (action === 'refund' && !confirm('Вернуть покупателю всю сумму заказа №' + id + '?')) return
      if (action === 'settle' && !confirm('Подтвердить выдачу заказа №' + id + ' и отправить чек зачёта?')) return
      await api('manage-commerce/' + action, 'POST', { id })
      await render()
    })
  }, true)
  return { fields, recalculate, remember, recover, forget, receipt: receiptMarkup, admin, order, priceTag }
})()
