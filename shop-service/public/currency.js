'use strict'

const Currency = (() => {
  function preview(code, value) {
    if (code === 'RUB') return ''
    const rate = shop.rates[code]
    const amount = Number(value)
    return '1 ' + code + ' = ' + String(rate).replace('.', ',') + ' ₽' +
      (amount > 0 ? ' · Цена продажи ≈ ' + price(amount * rate * 100) : '')
  }
  function fields(row) {
    const code = row.sourceCurrency || 'RUB'
    const value = row.price ? (row.sourcePrice || row.price) / 100 : ''
    const codes = ['RUB', ...Object.keys(shop.rates)]
    return `<label ${codes.length === 1 ? 'hidden' : ''}>Валюта исходной цены<select name="sourceCurrency">
      ${codes.map(item => `<option value="${html(item)}" ${item === code ? 'selected' : ''}>${html(item)}</option>`).join('')}
      </select></label>
      <label><span data-price-label>Цена, ${code === 'RUB' ? '₽' : html(code)}</span><input type="number" name="price" required
        min="0.01" max="10000000" step="0.01" value="${value}"></label>
      <input type="hidden" name="expectedRate" value="${shop.rates[code] || 1}">
      <small data-rate-preview aria-live="polite" ${code === 'RUB' ? 'hidden' : ''}>${html(preview(code, value))}</small>`
  }
  document.addEventListener('input', event => {
    const form = event.target.form
    if (form?.id !== 'editor' || !['price', 'sourceCurrency'].includes(event.target.name)) return
    const f = form.elements
    const code = f.sourceCurrency.value
    f.expectedRate.value = shop.rates[code] || 1
    form.querySelector('[data-price-label]').textContent = 'Цена, ' + (code === 'RUB' ? '₽' : code)
    const output = form.querySelector('[data-rate-preview]')
    output.hidden = code === 'RUB'
    output.textContent = preview(code, f.price.value)
  })
  return { fields }
})()
