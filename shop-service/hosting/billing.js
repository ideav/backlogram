const el = id => document.getElementById(id)
const date = time => new Date(time).toLocaleString('ru-RU')
const captions = {
  creating:'Создаём платёж',sending:'Запрашиваем платёж',pending:'Ожидаем подтверждения оплаты',succeeded:'Оплачено',
  canceled:'Платёж отменён',review:'Нужна сверка с ЮKassa',retry:'Проверяем ответ ЮKassa'
}
let key, current, busy
function render(s) {
  current = s
  el('login').hidden = true
  el('plan').hidden = el('exit').hidden = false
  el('host').textContent = s.host
  el('term').textContent = 'Доступ до '+date(s.until)+(s.paused?' · Магазин приостановлен':'')
  const notes = [s.test?'Тестовый режим':'', !s.enabled?'Приём платежей выключен':'',
    s.needsConfig?'Обратитесь к оператору для сверки настроек':'',
    s.state?captions[s.state]:'',
    s.auto?'Автопродление на 5 875 ₽ · '+date(s.next):s.consent?'Ожидаем привязки способа оплаты':'Автопродление выключено',
    s.pending?'Текущий платёж обрабатывается. Отключение влияет на будущие списания.':'']
  el('status').textContent = notes.filter(Boolean).join('. ')
  el('stop').hidden = !s.consent
  el('order').hidden = !s.enabled || s.pending || s.consent || s.paused
  el('receipt').hidden = !s.receipt
  el('order').elements.email.required = s.receipt
  el('lookup').hidden = s.state!=='review' || !s.enabled
  el('pay').hidden = !s.link || !s.enabled || s.needsConfig
  if (!el('pay').hidden) el('pay').href = s.link
  else el('pay').removeAttribute('href')
  el('history').replaceChildren(...s.history.map(row=>{
    const li = document.createElement('li')
    li.textContent = [date(row.started),row.kind==='auto'?'Автоплатёж':'Оплата',captions[row.state],row.reference,
      row.fiscal?'Чек · '+row.fiscal:''].filter(Boolean).join(' · ')
    return li
  }))
}
async function refresh(data) {
  if (busy) return
  busy = true
  el('error').textContent = ''
  try {
    const result = await fetch('/hosting-billing/api',{method:data?'POST':'GET',redirect:'error',
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(data)})
    if (!result.ok) throw new Error(result.status===401?'Проверьте ключ владельца.':'Проверьте данные и обновите страницу подписки.')
    render(await result.json())
    if (data?.action==='pay') {
      el('order').reset()
      label()
    }
  } catch (error) { el('error').textContent = error.message }
  finally { busy = false }
}
function label() {
  el('order').querySelector('button').textContent = el('order').elements.subscribe.checked
    ? 'Оплатить и включить автопродление' : 'Оплатить один раз'
}
el('order').elements.subscribe.onchange = label
el('login').onsubmit = event=>{
  event.preventDefault()
  key = event.target.elements.key.value
  event.target.reset()
  refresh()
}
el('order').onsubmit = event=>{
  event.preventDefault()
  const {plan,until,version} = current
  const subscribe = event.target.elements.subscribe.checked
  refresh({action:'pay',plan,until,version,subscribe,agree:subscribe,email:event.target.elements.email.value})
}
el('lookup').onsubmit = event=>{
  event.preventDefault()
  refresh({action:'lookup',reference:event.target.elements.reference.value})
}
el('stop').onclick = ()=>refresh({action:'stop'})
el('refresh').onclick = ()=>refresh()
el('exit').onclick = ()=>location.reload()
setInterval(()=>{ if (current?.pending && current.state!=='review') refresh() },5000)
