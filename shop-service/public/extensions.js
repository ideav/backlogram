'use strict'

const Extensions = (() => {
  const memory = {}
  const active = id => shop.extensions.includes(id)
  function read(id) {
    if (!active(id)) return []
    let ids = memory[id]
    if (!ids) {
      try { ids = JSON.parse(localStorage.getItem('ext:'+id)) } catch { /* Private browsing */ }
    }
    return Array.isArray(ids) ? ids.filter(n => Number.isSafeInteger(n) && find(shop.products,n)) : []
  }
  function save(id,ids) {
    memory[id] = ids
    try {localStorage.setItem('ext:'+id,JSON.stringify(ids))} catch { /* Private browsing */ }
  }
  function card(p,detail) {
    if (detail && active('recent')) save('recent',[p.id,...read('recent').filter(id=>id!==p.id)].slice(0,5))
    return badges(p) + ['favorites','compare'].filter(active).map(id => {
      const selected = read(id).includes(p.id)
      return `<button class="plain" data-toggle="${id}" data-product="${p.id}" aria-pressed="${selected}">${id==='favorites' ?
        (selected ? 'Убрать из избранного' : 'В избранное') : (selected ? 'Убрать из сравнения' : 'Сравнить')}</button>`
    }).join('')
  }
  function filters() {
    return discountFilters() + (active('filter') ? `<div class="bar"><label>Цена до, ₽<input id="max-price" type="number" min="0" step="0.01"></label>
      <label>Наличие<select id="available"><option value="">Все</option><option value="yes">Только в наличии</option></select></label></div>` : '') +
      (active('favorites') ? '<label>Подборка<select id="selection"><option value="">Все товары</option><option value="yes">Избранное</option></select></label>' : '') +
      '<div id="saved-products"></div>'
  }
  function filter(rows) {
    const selectedDiscounts = filterWidgets().filter((_,index)=>document.getElementById('ext-discount-'+index)?.checked)
    const threshold = Math.max(0,...selectedDiscounts.map(widget=>widget.limit))
    const max = document.querySelector('#max-price')?.value
    const stock = document.querySelector('#available')?.value
    const selected = document.querySelector('#selection')?.value
    const favorites = read('favorites')
    const recent = read('recent').map(id=>find(shop.products,id))
    const compared = read('compare').map(id=>find(shop.products,id))
    document.querySelector('#saved-products').innerHTML =
      (recent.length ? '<p>Вы смотрели · ' + recent.map(p=>link('product/'+p.id,p.name)).join(' · ')+'</p>' : '') +
      (compared.length ? '<section><h2>Сравнение</h2>' + compared.map(p =>
        `<div class="bar line">${link('product/'+p.id,p.name)} <span>${html(p.specs || p.description)}</span>
         <b>${price(p.price)} · ${p.stock} шт.</b><button class="plain" data-toggle="compare" data-product="${p.id}">Убрать</button></div>`).join('')+'</section>' : '')
    return rows.filter(p => (!threshold || discounted(p,threshold)) && (!stock || p.stock) &&
      (!selected || favorites.includes(p.id)) && (!max || p.price <= Math.round(Number(max)*100)))
  }
  const kinds = {stock:'Остаток, шт.', saving:'Экономия от, %', discountFilter:'Фильтр скидок от, %'}
  const discounted = (p,limit) => p.price > 0 && (p.price - (p.promoPrice ?? p.price))*100 >= limit*p.price
  const filterWidgets = () => (shop.widgets || []).filter(widget=>widget.kind==='discountFilter')
  function badges(p) {
    return (shop.widgets || []).map(({kind,label,limit})=>{
      if (kind === 'stock' && p.stock > 0 && p.stock <= limit)
        return `<span class="tag">${html(label)} · ${p.stock} шт.</span>`
      if (kind === 'saving' && discounted(p,limit))
        return `<span class="tag green">${html(label)} · ${price(p.price-p.promoPrice)}</span>`
      return ''
    }).join('')
  }
  function discountFilters() {
    return filterWidgets().map(({label,limit},index)=>
      `<label class="ext-filter"><input type="checkbox" id="ext-discount-${index}">${html(label)} ${limit}%</label>`).join('')
  }
  function packageCard({id, releases, revision, installation:state}) {
    const latest = releases.at(-1)
    const current = releases.find(pkg=>pkg.version===state?.version)
    const button = (action,title) => `<button data-extension="${id}" data-operation="${action}" data-revision="${revision}">${title}</button>`
    const choices = releases.filter(pkg=>!current || pkg.version>current.version).reverse()
    const settings = state?.settings
    return `<article id="pkg-${id}">
      <small>${id.startsWith('shop.') ? 'В комплекте' : 'Внешний пакет'} · ${html(latest.author)} · ${id}</small>
      <h3>${html(current?.name ?? latest.name)}</h3>
      <p>${html(current?.description ?? latest.description)}</p>
      <b>${kinds[latest.kind]} · ${state ? 'Версия '+state.version+(state.enabled?' · Включён':' · Отключён') : 'Не установлен'}</b>
      ${settings ? `<label>Подпись на витрине<input data-label maxlength="48" value="${html(settings.label)}"></label>
        <label>${kinds[latest.kind]}<input data-limit type="number" min="1" max="${latest.kind==='stock'?1000000:100}" value="${settings.limit}"></label>
        <div class="actions">${button('configure','Сохранить настройки')}
          ${state.enabled ? button('disable','Отключить') : button('enable','Включить')}
          ${state.previous ? button('rollback','Вернуть версию '+state.previous.version) : ''}</div>` : ''}
      ${choices.length ? `<label>Доступные версии<select data-version>${choices.map(pkg =>
        `<option value="${pkg.version}">${pkg.version} · ${html(pkg.label)} ${pkg.limit}</option>`).join('')}</select></label>
        ${button(state?'update':'install',state?'Обновить':'Установить и включить')}` : ''}
      <details><summary>Все версии и удаление</summary>
        ${releases.map(pkg=>`<p><b>${pkg.version} · ${html(pkg.name)}</b> ${html(pkg.description)} (${html(pkg.label)} ${pkg.limit})</p>`).join('')}
        ${state ? button('uninstall','Удалить модуль и настройки') : id.startsWith('shop.') ? '' : button('forget','Удалить все версии из каталога')}
      </details>
    </article>`
  }
  async function admin(target, notice='') {
    const [entries,{managed}] = await Promise.all([api('extensions'),api('extensions/catalog')])
    const search = target.querySelector('#ext-search')?.value || ''
    const status = target.querySelector('#ext-status')?.value || ''
    target.innerHTML = `<h2>Расширения витрины</h2>
      <p>Подборки покупателей остаются в браузере. Настройки модулей действуют для всего магазина.</p>
      ${managed ? `<section><h3>Общий каталог</h3>
        <p>Новые версии добавятся после проверки подписи. Установку и обновление вы выбираете отдельно.</p>
        <button data-extension="sync">Получить новые версии</button></section>` : `
      <section><h3>Добавить пакет в локальный каталог</h3>
        <p>Проверьте автора и описание перед установкой. Пакет JSON до 16 КиБ. Добавление версии не изменит витрину.</p>
        <label>Файл пакета<input type="file" id="ext-file" accept=".json,application/json"></label>
        <button data-extension="import">Добавить в каталог</button></section>`}
      <div class="bar"><label>Поиск по каталогу<input type="search" id="ext-search" value="${html(search)}"></label>
        <label>Показать<select id="ext-status"><option value="">Все модули</option><option value="installed">Установленные</option>
          <option value="updates">Есть обновления</option><option value="enabled">Включённые</option>
          <option value="available">Доступны для установки</option></select></label></div>
      <p role="status">${html(notice)}</p><div class="ext-list"></div>`
    const field = target.querySelector('#ext-search')
    const select = target.querySelector('#ext-status')
    select.value = status
    const list = target.querySelector('.ext-list')
    list.innerHTML = entries.map(ext=>ext.releases ? packageCard(ext) :
      `<article><small>Встроенный модуль</small><h3>${html(ext.name)}</h3><p>${html(ext.description)}</p>
        <button data-extension="${ext.id}">${active(ext.id) ? 'Отключить' : 'Включить'}</button></article>`).join('')
    function searchEntries() {
      const query = field.value.trim().toLowerCase()
      let count = 0
      entries.forEach((ext,index)=>{
        const state = ext.installation
        const filters = {installed:!ext.releases || state, available:ext.releases && !state,
          updates:state && state.version < ext.releases.at(-1).version,
          enabled:ext.releases ? state?.enabled : active(ext.id)}
        const visible = (!select.value || filters[select.value]) && (ext.releases || [ext]).some(pkg=>
          [pkg.name,pkg.description,pkg.id,pkg.author,kinds[pkg.kind]].join(' ').toLowerCase().includes(query))
        list.children[index].hidden = !visible
        if (visible) count++
      })
      target.querySelector('[role=status]').textContent = [notice,'Найдено модулей — '+count].filter(Boolean).join(' · ')
    }
    field.oninput = select.onchange = searchEntries
    searchEntries()
  }
  async function manage({extension:id,operation:action,revision}) {
    const target = document.querySelector('#workspace')
    if (id === 'sync') {
      const {added} = await api('extensions','PUT',{action:'sync'})
      return admin(target,'Добавлено версий — '+added+'.')
    }
    if (id === 'import') {
      const file = target.querySelector('#ext-file').files[0]
      if (!file || file.size > 16384) throw new Error('Выберите файл JSON до 16 КиБ.')
      let pkg
      try { pkg = JSON.parse(await file.text()) } catch { throw new Error('Не удалось прочитать JSON.') }
      await api('extensions','PUT',{action:'import',package:pkg})
      target.querySelector('#ext-search').value = pkg.id
      target.querySelector('#ext-status').value = ''
      return admin(target,'Добавлена версия '+pkg.version+'.')
    }
    if (!action) shop.extensions = await api('extensions','PUT',{id,enable:!active(id)})
    else {
      const card = document.getElementById('pkg-'+id)
      const data = {id,action,revision}
      if (action === 'install' || action === 'update') data.version = Number(card.querySelector('[data-version]').value)
      if (action === 'configure') data.settings = {label:card.querySelector('[data-label]').value,limit:Number(card.querySelector('[data-limit]').value)}
      if (['forget','uninstall','rollback'].includes(action) && !confirm('Изменить '+id+'? Текущие настройки или версии могут быть потеряны.')) return
      shop.widgets = (await api('extensions','PUT',data)).widgets
    }
    return admin(target,'Изменения сохранены.')
  }
  async function change(action) {
    if (action.extension) return manage(action)
    const id = action.toggle
    const product = Number(action.product)
    const items = read(id)
    if (items.includes(product)) items.splice(items.indexOf(product),1)
    else {
      if (id === 'compare' && items.length >= 4) throw new Error('Сначала уберите один товар из сравнения.')
      items.push(product)
    }
    save(id,items)
    if (route().startsWith('product/')) return render()
    catalog()
  }
  return {admin,card,filter,filters,change}
})()
