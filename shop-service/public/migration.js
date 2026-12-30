function migrationPanel() {
  const box = document.createElement('article')
  box.innerHTML = `<h2>Перенос из 1С-Битрикс</h2>
    <p>Выберите CSV с товарами или страницами. До 500 записей и 2 МБ. Разделитель — точка с запятой.
    <a href="https://ideav.ru/internet-magazin/perenos.html" target="_blank" rel="noopener">Инструкция и примеры CSV</a></p>
    <div class="actions">
      <label>Кодировка<select><option value="utf-8">UTF-8</option><option value="windows-1251">Windows-1251</option></select></label>
      <label>Файл CSV<input type="file" accept=".csv,text/csv"></label>
      <button type="button">Проверить файл</button>
    </div>
    <p role="status"></p><details hidden><summary>Сверить записи</summary><ol></ol></details>
    <button type="button" hidden></button>`
  const [preview, apply] = box.querySelectorAll('button')
  const input = box.querySelector('input')
  const encoding = box.querySelector('select')
  const message = box.querySelector('p[role]')
  const details = box.querySelector('details')
  const list = box.querySelector('ol')
  let csv, digest
  function reset() {
    details.hidden = apply.hidden = true
    list.replaceChildren()
    message.textContent = ''
    csv = digest = null
  }
  input.onchange = encoding.onchange = reset
  async function runMigration(commit) {
    if (!commit) reset()
    const file = input.files[0]
    if (!file || file.size > 2000000) {
      message.textContent = 'Выберите CSV до 2 МБ.'
      return
    }
    for (const el of [preview, apply, input, encoding]) el.disabled = true
    message.textContent = commit ? 'Переносим…' : 'Проверяем…'
    try {
      if (!commit) {
        const bytes = await file.arrayBuffer()
        try {
          if (encoding.value === 'windows-1251' && bytes.byteLength &&
              new Uint8Array(bytes).some(n => n >= 128)) {
            let utf8 = false
            try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); utf8 = true } catch {}
            if (utf8) throw new Error()
          }
          csv = new TextDecoder(encoding.value, { fatal: true }).decode(bytes)
        } catch {
          throw new Error('Проверьте выбранную кодировку файла.')
        }
      }
      const result = await api('migration', 'POST', { action: commit ? 'apply' : 'preview', csv, digest })
      digest = result.digest
      const count = result.items.filter(row => !row.skip).length
      const summary = 'Пропущено по коду или адресу — ' + (result.items.length - count) + '.'
      if (commit) {
        reset()
        message.textContent = (result.products ? 'Опубликовано товаров — ' : 'Создано черновиков — ') + count + '. ' + summary
        try { await refresh() } catch { message.textContent += ' Обновите витрину вручную.' }
        return
      }
      message.textContent = (result.products ? 'Новых товаров — ' : 'Новых страниц — ') + count + '. ' + summary +
        ' База не изменена. Сверьте записи и резервную копию.'
      for (const row of result.items) {
        const li = document.createElement('li')
        li.textContent = (row.skip ? 'Пропуск' : 'Добавить') + ' · ' + row.key + ' · ' + row.name +
          (result.products ? ' · ' + row.category + ' · ' + (row.price / 100).toFixed(2) + ' ₽ · ' + row.stock + ' шт.' : '') +
          (row.description ? ' — ' + row.description : '')
        list.append(li)
      }
      details.hidden = false
      details.open = count < 6
      apply.hidden = !count
      apply.textContent = result.products ? 'Опубликовать товары' : 'Создать черновики'
    } catch (error) {
      reset()
      message.textContent = error.message + (commit ? ' Повторите проверку файла перед новой попыткой.' : '')
    } finally {
      for (const el of [preview, apply, input, encoding]) el.disabled = false
    }
  }
  preview.onclick = () => runMigration(false)
  apply.onclick = () => runMigration(true)
  return box
}
