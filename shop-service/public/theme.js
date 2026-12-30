'use strict'

function applyTheme(config) {
  const revision = String(config?.revision ?? 0)
  if (document.documentElement.dataset.themeRevision === revision) return
  document.documentElement.dataset.themeRevision = revision
  document.querySelectorAll('[data-shop-theme]').forEach(el => el.remove())
  if (!config) return
  const add = (tag, parent, properties) => {
    const node = Object.assign(document.createElement(tag), properties)
    node.dataset.shopTheme = ''
    parent.prepend(node)
    return node
  }
  const link = add('link', document.head, { rel: 'stylesheet', href: '/theme.css?v=' + revision })
  document.head.append(link)
  if (config.logo) add('img', document.querySelector('header .brand'), { alt: '', src: '/theme-logo?v=' + revision })
  if (config.header) add('p', document.querySelector('body > header'), { className: 'wrap', textContent: config.header })
  if (config.footer) add('p', document.querySelector('body > footer'), { textContent: config.footer })
}

function themePanel() {
  const box = document.createElement('article')
  box.id = 'shop-templates'
  box.innerHTML = `<h2>Шаблоны витрины</h2>
    <p>Выберите оформление для всего магазина. Изменения сразу увидят посетители.</p>
    <label>Шаблон<select disabled></select></label>
    <button type="button" disabled>Применить шаблон</button><output role="status"></output>`
  const select = box.querySelector('select')
  const button = box.querySelector('button')
  const status = box.querySelector('output')
  let revision
  async function update(save) {
    button.disabled = select.disabled = true
    status.textContent = ''
    try {
      const state = save ? await api('theme', 'PUT', { selected: select.value || null, revision }) : await api('theme')
      revision = state.revision
      select.replaceChildren(new Option('Стандартное оформление',''))
      for (const item of state.templates) select.add(new Option(item.name + ' · ' + item.code, item.code))
      select.value = state.selected || ''
      if (save) {
        await refresh()
        status.textContent = 'Оформление применено.'
      }
      select.disabled = button.disabled = false
    } catch (error) {
      status.textContent = error.message + ' Откройте «Обмен» заново.'
    }
  }
  button.onclick = event => {
    event.stopPropagation()
    update(true)
  }
  box.addEventListener('reloadthemes', () => update(false))
  update(false)
  return box
}

window.addEventListener('themechange', () => {
  document.getElementById('shop-templates')?.dispatchEvent(new Event('reloadthemes'))
})
