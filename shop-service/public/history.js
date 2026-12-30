function historyPanel() {
  const panel = document.createElement('article')
  panel.innerHTML = `<h2>Перенесённые покупатели и заказы</h2>
    <p>Здесь можно сверить номера заказов и выдать покупателю доступ к его истории.</p>
    <button type="button" class="plain">Показать историю</button>
    <div hidden>
      <label>Поиск по номеру, имени, телефону или почте<input type="search"></label>
      <p>Подтвердите личность покупателя до выдачи кода. Передайте его лично или по проверенному закрытому каналу.
        Код одноразовый. Он действует 24 часа или до перезапуска магазина. Новый код заменяет предыдущий.
        В разделе «Мои заказы» покупатель вводит новый логин, пароль и код, затем нажимает «Создать кабинет».</p>
      <p role="status"></p>
      <section></section>
    </div>`
  const toggle = panel.querySelector('button')
  const details = panel.querySelector('div')
  const input = panel.querySelector('input')
  const output = panel.querySelector('section')
  const message = panel.querySelector('[role=status]')
  toggle.onclick = () => run(async () => {
    message.textContent = input.value = ''
    if (!details.hidden) {
      input.oninput = output.onclick = null
      output.replaceChildren()
      details.hidden = true
      toggle.textContent = 'Показать историю'
      return
    }
    const { buyers, orders } = await api('history/list')
    toggle.textContent = 'Скрыть историю'
    details.hidden = false
    const contacts = new Map(buyers.map(b => [b.buyer, {
      label: ['Покупатель №' + b.external, b.name, b.email, b.phone].filter(Boolean).join(' · '),
      invite: !b.activated && b.buyer, orders: [],
    }]))
    const records = [...contacts.values()]
    for (const o of orders) {
      const label = 'Битрикс №' + o.external + ' → Заказы №' + o.sale + (o.email ? ' · ' + o.email : '')
      if (o.buyer) contacts.get(o.buyer).orders.push(label)
      else records.push({ label: 'Гостевой заказ', orders: [label] })
    }
    input.oninput = () => {
      const term = input.value.trim().toLowerCase()
      const matching = records.filter(r => [r.label,...r.orders].some(s => s.toLowerCase().includes(term)))
      message.textContent = 'Найдено записей — ' + matching.length + (matching.length > 50 ? '. Показаны первые 50, уточните поиск.' : '')
      output.innerHTML = matching.slice(0,50).map(r =>
        '<div class="line"><b>' + html(r.label) + '</b>' +
        r.orders.map(line => '<p>' + html(line) + '</p>').join('') +
        (r.invite ? '<button type="button" data-invite="' + r.invite + '">Выдать код</button><output></output>' : '') +
        '</div>').join('')
    }
    input.oninput()
    output.onclick = event => {
      const button = event.target.closest('button[data-invite]')
      if (!button || !confirm('Личность покупателя проверена? Новый код отменит предыдущий.')) return
      run(async () => {
        button.nextElementSibling.textContent = ''
        const data = await api('history/invite', 'POST', { buyer: Number(button.dataset.invite) })
        button.nextElementSibling.textContent = ' ' + data.token
      })
    }
  })
  return panel
}
