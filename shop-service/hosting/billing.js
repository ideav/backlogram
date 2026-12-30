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
  if(sessionStorage.getItem('lkShop')){
    el('status').textContent='Один домен входит в стоимость магазина. Доплаты нет.'
    el('reveal').hidden=true
    el('reveal').previousElementSibling.hidden=true
    el('login').hidden=true
    document.querySelector('h1').textContent='Свой домен'
  }
  el('stop').hidden = !s.consent
  el('order').hidden = !!sessionStorage.getItem('lkShop') || !s.enabled || s.pending || s.consent || s.paused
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
    if (sessionStorage.getItem('shopOwner')!==key) sessionStorage.setItem('shopOwner',key)
    updateDomain()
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
el('exit').onclick = ()=>{
  sessionStorage.removeItem('shopOwner')
  location.reload()
}
el('reveal').ontoggle = ()=>{ el('access').textContent = el('reveal').open ? key : '' }
let domainState, changing
async function updateDomain(data) {
  if (changing) return
  changing = true
  el('domainError').textContent = ''
  el('verify').disabled = true
  try {
    const response = await fetch('/hosting-billing/domain',{method:data?'POST':'GET',redirect:'error',
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(data)})
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || 'Обновите страницу и повторите вход.')
    domainState = result
    const {domain,enabled,challenge,ip} = result
    el('domainStatus').textContent = domain ? domain + (enabled?' · Подключён':' · Доступ приостановлен') :
      enabled?'Основной адрес магазина продолжит работать.':'Домен доступен после оплаты действующей подписки.'
    el('disconnect').hidden = !domain
    el('attach').hidden = !enabled
    el('challenge').hidden = !enabled || !challenge
    if (challenge) {
      el('txtName').textContent = challenge.name
      el('txtToken').textContent = challenge.token
      el('expires').textContent = 'Подтвердите до '+date(challenge.expires)+'.'+(domain?' Новый адрес заменит '+domain+'.':'')
    }
    el('routing').textContent = domain && enabled ? 'Теперь добавьте для '+domain+' запись CNAME на '+current.host+'. '+
      (ip?'Для корня домена используйте вместо неё запись A со значением '+ip+'. ':'Для корня домена нужен провайдер DNS с поддержкой ALIAS. ')+
      'После обновления DNS откройте https://'+domain+' и проверьте витрину.' : ''
  } catch (error) { el('domainError').textContent = error.message }
  finally { changing=false; el('verify').disabled=false }
}
el('attach').onsubmit = event=>{
  event.preventDefault()
  updateDomain({action:'start',domain:event.target.elements.domain.value.trim()})
}
el('verify').onclick = ()=>updateDomain({action:'verify',domain:domainState.challenge.domain})
el('disconnect').onclick = ()=>{
  if (confirm('Отключить '+domainState.domain+'? Удалите также его DNS-записи.'))
    updateDomain({action:'remove',domain:domainState.domain})
}
const saved = sessionStorage.getItem('shopOwner')
if (saved) { key=saved; refresh() }
setInterval(()=>{ if (current?.pending && current.state!=='review') refresh() },5000)
