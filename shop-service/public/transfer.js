function transferPanel() {
  const box = document.createElement('article')
  box.innerHTML = `<h2>Переезд магазина из 1С-Битрикс</h2>
    <p>Загрузите пакет JSON с сервера Битрикса. Для нескольких частей выбирайте файлы по очереди, начиная с первой.
    <a href="https://ideav.ru/internet-magazin/perenos.html" target="_blank" rel="noopener">Инструкция и выгрузчик</a></p>
    <div class="actions"><label>Пакет до 18 МБ<input type="file" accept=".json,application/json"></label>
    <button type="button">Проверить пакет</button></div>
    <p role="status"></p><ul hidden></ul>
    <label class="transfer-confirm" hidden><input type="checkbox"> Резервная копия готова. Остатки уже учитывают активные заказы. Подтверждаю публикацию товаров и выбранного оформления.</label>
    <button type="button" hidden disabled>Перенести пакет</button>`
  const [preview, apply] = box.querySelectorAll('button')
  const [file, confirm] = box.querySelectorAll('input')
  const message = box.querySelector('[role=status]')
  const list = box.querySelector('ul')
  let bundle, digest
  function clear() {
    bundle = digest = null
    confirm.checked = false
    confirm.parentElement.hidden = list.hidden = apply.hidden = apply.disabled = true
    message.textContent = ''
    list.replaceChildren()
  }
  file.onchange = clear
  confirm.onchange = () => { apply.disabled = !confirm.checked }
  async function send(commit) {
    if (!commit) clear()
    if (!file.files[0] || file.files[0].size > 18000000) {
      message.textContent = 'Выберите JSON до 18 МБ.'
      return
    }
    file.disabled = preview.disabled = confirm.disabled = apply.disabled = true
    message.textContent = commit ? 'Переносим…' : 'Проверяем…'
    try {
      if (!commit) {
        try { bundle = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await file.files[0].arrayBuffer())) }
        catch { throw new Error('Проверьте JSON и кодировку UTF-8.') }
      }
      const result = await api('transfer', 'POST', { bundle, action: commit ? 'apply' : 'preview', digest })
      if (commit) clear()
      else digest = result.digest
      list.replaceChildren(...result.report.map(text => {
        const li = document.createElement('li')
        li.textContent = text
        return li
      }))
      list.hidden = false
      if (!commit) {
        confirm.parentElement.hidden = apply.hidden = false
        message.textContent = 'База не изменена. Сверьте результат перед переносом.'
        return
      }
      message.textContent = 'Пакет перенесён. Проверьте витрину и историю.'
      try {
        await refresh()
        window.dispatchEvent(new Event('themechange'))
      } catch { message.textContent += ' Обновите страницу.' }
    } catch (error) {
      clear()
      message.textContent = error.message + (commit ? ' Повторите проверку перед новой попыткой.' : '')
    } finally {
      file.disabled = preview.disabled = confirm.disabled = false
    }
  }
  preview.onclick = () => send(false)
  apply.onclick = () => send(true)
  return box
}
