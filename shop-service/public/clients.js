'use strict'

function conversation(profile, id) {
  return `<section><h2>${html(profile.login)} · ${price(profile.balance)}</h2>
    <details><summary>Операции по счёту</summary>${profile.ledger.map(r =>
      `<p>${html(r.created)} · ${html(r.reason)} ${r.sale ? '№'+r.sale : ''} · ${price(r.amount)}</p>`).join('') || 'Нет операций'}</details>
    ${id ? `<details><summary>Зачислить средства по документу</summary>
      <form data-client="credit" data-buyer="${id}">
        <label>Документ<input name="ref" maxlength="100" required></label>
        <label>Сумма, ₽<input name="amount" type="number" min="0.01" step="0.01" required></label>
        <button>Подтвердить зачисление</button>
      </form></details>` : profile.mail ? `<form data-client="${profile.contact?.subscribed ? 'stop' : 'subscribe'}">
      ${profile.contact?.subscribed ? '<button>Отписаться от новостей</button>' : `<label>Новости магазина по почте<input name="email" type="email" required></label>
        <button>Запросить подтверждение подписки</button>`}</form>` : ''}
    <details ${profile.messages.length ? 'open' : ''}><summary>Переписка с ${id ? 'покупателем' : 'магазином'}</summary>
      <form data-client="message" data-buyer="${id || ''}">
        <label>Сообщение<textarea name="message" maxlength="2000" required></textarea></label>
        <button>Отправить</button>
      </form>
      ${profile.messages.map(m => `<p class="copy"><b>${html(m.author)}</b> · ${html(m.created)}<br>${html(m.message)}</p>`).join('')}
    </details></section>`
}

let selectedBuyer
async function clientsView(target) {
  const info = await api('clients/list')
  selectedBuyer ||= info.buyers[0]?.id
  target.innerHTML = `<div class="columns"><section>
    <h2>Покупатели</h2>
    <label>Кабинет<select id="buyer-list">${info.buyers.map(b =>
      `<option value="${b.id}" ${selectedBuyer === b.id ? 'selected' : ''}>${html(b.login)}</option>`).join('')}</select></label>
    ${info.mail ? `<form data-client="campaign">
      <h3>Подписчики · ${info.subscribed}</h3>
      <label>Тема<input name="subject" maxlength="100" required></label>
      <label>Письмо<textarea name="message" maxlength="10000" required></textarea></label>
      <button>Поставить в очередь</button>
      ${info.queue.map(q => `<small>${html(q.state)} · ${q.n}</small>`).join('')}
    </form>` : '<p>Для рассылок настройте почтовый сервер.</p>'}
    </section><div id="correspondence"></div></div>`
  const list = target.querySelector('#buyer-list')
  list.onchange = () => run(async () => {
    selectedBuyer = Number(list.value)
    await clientsView(target)
  })
  if (selectedBuyer) target.querySelector('#correspondence').innerHTML =
    conversation(await api('clients/profile','POST',{buyer:selectedBuyer}),selectedBuyer)
}

async function contactSubmit(form,data) {
  const action = form.dataset.client
  if (action === 'credit') {
    data.amount = Math.round(Number(data.amount)*100)
    if (!confirm('Зачислить ' + price(data.amount) + ' по документу ' + data.ref + '?')) return
  }
  if (action === 'campaign' && !confirm('Создать рассылку для всех подтвердивших подписку?')) return
  if (form.dataset.buyer) data.buyer = Number(form.dataset.buyer)
  await api((route()==='clients' ? 'clients/' : 'client/') + action,'POST',data)
  await render()
  if (action === 'subscribe') main.insertAdjacentHTML('afterbegin','<p role="status">Проверьте почту для подтверждения подписки.</p>')
}
