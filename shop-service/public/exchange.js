function exchangePanel(token) {
  const panel = document.createElement('section')
  panel.innerHTML = `<h2>Обмен с 1С и CRM</h2>
    <p>Файлы содержат имена, телефоны и адреса покупателей. Храните их в закрытом каталоге.</p>
    <div class="actions">
      <button type="button" data-file="orders.xml">Заказы для 1С · XML</button>
      <button type="button" data-file="crm.json" class="plain">Заказы для CRM · JSON</button>
    </div>
    <p role="status"></p>
    <h3>Битрикс24</h3>
    <p data-portal>Проверяем настройки обмена…</p>
    <div hidden data-crm>
      <label>Номер заказа<input type="number" min="1" required></label>
      <p>Отправка передаст контакты покупателя и состав заказа, обновит заголовок и стадию сделки.
      Получение стадии может закрыть или отменить заказ.</p>
      <div class="actions">
        <button type="button" data-sync="push">Передать в Битрикс24</button>
        <button type="button" class="plain" data-sync="pull">Применить стадию сделки</button>
      </div>
      <p role="status" data-result></p>
    </div>
    <h3>Автоматическая загрузка в CRM</h3>
    <p>CRM может получать все заказы по GET /api/crm.json. Суммы передаются в копейках.
    Используйте отдельный ключ SHOP_CRM_TOKEN в заголовке Authorization по схеме Bearer.</p>
    <h3>Синхронизация с 1С</h3>
    <p>Адрес обмена <code></code>. Логин <b>1c</b>. Пароль задаёт администратор в SHOP_1C_TOKEN.
    Принимаются XML и ZIP с данными CommerceML 2 и 3 в UTF-8 или Windows-1251. Если цен несколько, укажите Ид типа цены в SHOP_1C_PRICE_TYPE. Для выбора склада задайте SHOP_1C_WAREHOUSE. Перед первой загрузкой сделайте резервную копию.</p>
    <h3>Товары для Яндекс Маркета</h3>
    <p>После настройки SHOP_URL доступен <a href="/market.yml" target="_blank" rel="noopener">публичный каталог YML</a>.</p>`
  panel.querySelector('code').textContent = location.origin + '/1c_exchange.php'
  const message = panel.querySelector('[role=status]')
  const headers = { Authorization: 'Bearer ' + token }
  const crm = panel.querySelector('[data-crm]')
  const portal = panel.querySelector('[data-portal]')
  fetch('/api/bitrix24', { headers, redirect: 'error' }).then(response => response.json()).then(data => {
    portal.textContent = data.portal || data.error || 'Для обмена настройте SHOP_BITRIX24_WEBHOOK и SHOP_BITRIX24_SOURCE.'
    crm.hidden = !data.portal
  }).catch(() => { portal.textContent = 'Не удалось проверить настройки обмена.' })
  crm.addEventListener('click', async event => {
    const button = event.target.closest('button[data-sync]')
    if (!button) return
    event.stopPropagation()
    const input = crm.querySelector('input')
    if (!input.reportValidity() || !/^[1-9]\d{0,14}$/.test(input.value)) return
    const id = input.value
    const action = button.dataset.sync
    const prompt = action === 'push' ? 'Передать заказ №' + id + ' в ' + portal.textContent + '?' :
      'Изменить статус заказа №' + id + ' по стадии сделки? Отмену или завершение нельзя обратить.'
    if (!confirm(prompt)) return
    const result = crm.querySelector('[data-result]')
    const controls = crm.querySelectorAll('input,button')
    controls.forEach(el => { el.disabled = true })
    result.textContent = 'Идёт обмен…'
    try {
      const response = await fetch('/api/bitrix24/' + action + '/' + id, { method: 'POST', headers, redirect: 'error' })
      const data = await response.json()
      const titles = { new: 'Новый', processing: 'В работе', completed: 'Завершён', cancelled: 'Отменён' }
      result.textContent = data.error || 'Заказ №' + id + ' · сделка №' + data.deal + ' · ' + titles[data.status]
      if (data.warning) result.textContent += '. ' + data.warning
    } catch {
      result.textContent = 'Проверьте соединение и состояние сделки.'
    } finally {
      controls.forEach(el => { el.disabled = false })
    }
  })
  panel.addEventListener('click', async event => {
    const button = event.target.closest('button[data-file]')
    if (!button) return
    event.stopPropagation()
    button.disabled = true
    message.textContent = 'Готовим выгрузку…'
    try {
      const file = button.dataset.file
      const response = await fetch('/api/' + file, {
        headers: { Authorization: 'Bearer ' + token }, redirect: 'error',
      })
      if (!response.ok) throw new Error()
      const link = document.createElement('a')
      link.download = file
      link.href = URL.createObjectURL(await response.blob())
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      message.textContent = 'Файл передан браузеру.'
    } catch {
      message.textContent = 'Не удалось получить файл. Проверьте соединение и права владельца.'
    } finally {
      button.disabled = false
    }
  })
  panel.prepend(transferPanel(), migrationPanel(), historyPanel(), themePanel())
  return panel
}
