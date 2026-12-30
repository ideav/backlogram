const el = id => document.getElementById(id)
const states = { online:'Работает', starting:'Запуск', failed:'Сбой · повторный запуск', expired:'Срок истёк', paused:'Приостановлен' }
const date = value => new Date(value).toLocaleString('ru-RU')
let key = ''
let revision = 0

async function api(data) {
  const response = await fetch('/shops', {
    method:data ? 'POST' : 'GET',
    headers:{ authorization:'Bearer ' + key, 'content-type':'application/json' },
    body:JSON.stringify(data)
  })
  if (response.status === 401) throw new Error('Проверьте ключ хостинга.')
  if (!response.ok) throw new Error('Проверьте домен, его уникальность и срок подписки. Обновите данные перед повтором.')
  return response.json()
}

function render({ shops, port }) {
  if (!shops.length) el('wizard').open = true
  el('stamp').textContent = 'Обновлено ' + date(Date.now())
  for (const shop of shops) {
    let card = el(shop.id)
    if (!card) {
      card = el('card').content.firstElementChild.cloneNode(true)
      card.id = shop.id
      el('shops').append(card)
    }
    card.querySelector('h3').textContent = shop.name
    const status = card.querySelector('strong')
    status.dataset.state = shop.state
    status.textContent = states[shop.state]
    const link = card.querySelector('a')
    link.href = shop.host.endsWith('.localhost') ? 'http://' + shop.host + ':' + port : 'https://' + shop.host
    link.textContent = shop.host
    card.querySelector('.expires').textContent = 'Подписка до ' + date(shop.until)
    card.querySelector('small').textContent = 'Сбоев за сеанс ' + shop.failures +
      (shop.started ? ' · PID ' + shop.pid + ' · Запущен ' + date(shop.started) : '')
    const billing = shop.billing
    card.querySelector('.billing').textContent = [
      billing?.enabled ? (billing.test?'Биллинг · тест':'Биллинг подключён') : 'Онлайн-оплата выключена',
      billing?.auto?'Автопродление включено':'',
      billing?.needsConfig?'Проверьте настройки платежей':'',
      billing?.state==='review'?'Сверьте платёж':billing?.pending?'Ожидаем подтверждения оплаты':''
    ].filter(Boolean).join(' · ')
    card.querySelector('.manage').onclick = () => window.open(link.href+'hosting-billing','_blank','noopener,noreferrer')
    card.querySelector('input[name=days]').disabled = !!billing?.pending
    card.querySelector('form button').hidden = !!billing?.pending
    const toggle = card.querySelector('[type=button]')
    toggle.textContent = shop.paused ? 'Возобновить' : 'Приостановить'
    toggle.onclick = () => update({ action:shop.paused ? 'resume' : 'pause', id:shop.id })
    card.querySelector('form').onsubmit = event => {
      event.preventDefault()
      update({ action:'renew', id:shop.id, until:shop.until, days:Number(event.target.elements.days.value) })
    }
  }
}
async function update(data) {
  const current = ++revision
  if (data) {
    el('error').textContent = ''
    for (const button of document.querySelectorAll('form button')) button.disabled = true
  }
  try {
    if (data) {
      const result = await api(data)
      if (current !== revision) return
      if (result.key) {
        el('key').textContent = data.host + ' · ' + result.key
        el('receipt').hidden = false
        el('create').reset()
        el('wizard').open = false
      }
    }
    const list = await api()
    if (current !== revision) return
    el('login').hidden = true
    el('logout').hidden = el('dashboard').hidden = false
    render(list)
  } catch (error) {
    if (current === revision) el('error').textContent = error.message
  } finally {
    if (data) for (const button of document.querySelectorAll('form button')) button.disabled = false
  }
}
el('login').onsubmit = event => {
  event.preventDefault()
  key = el('token').value
  el('token').value = el('error').textContent = ''
  update()
}
el('create').onsubmit = event => {
  event.preventDefault()
  const data = Object.fromEntries(new FormData(event.target))
  update({ ...data, action:'create', days:Number(data.days) })
}
el('hide').onclick = () => {
  el('key').textContent = ''
  el('receipt').hidden = true
}
el('logout').onclick = () => location.reload()
setInterval(() => {
  if (!el('dashboard').hidden && !document.querySelector('#dashboard button:disabled')) update()
}, 5000)
