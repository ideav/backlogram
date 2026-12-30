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
    return ['favorites','compare'].filter(active).map(id => {
      const selected = read(id).includes(p.id)
      return `<button class="plain" data-toggle="${id}" data-product="${p.id}" aria-pressed="${selected}">${id==='favorites' ?
        (selected ? 'Убрать из избранного' : 'В избранное') : (selected ? 'Убрать из сравнения' : 'Сравнить')}</button>`
    }).join('')
  }
  function filters() {
    return (active('filter') ? `<div class="bar"><label>Цена до, ₽<input id="max-price" type="number" min="0" step="0.01"></label>
      <label>Наличие<select id="available"><option value="">Все</option><option value="yes">Только в наличии</option></select></label></div>` : '') +
      (active('favorites') ? '<label>Подборка<select id="selection"><option value="">Все товары</option><option value="yes">Избранное</option></select></label>' : '') +
      '<div id="saved-products"></div>'
  }
  function filter(rows) {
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
    return rows.filter(p => (!stock || p.stock) && (!selected || favorites.includes(p.id)) && (!max || p.price <= Math.round(Number(max)*100)))
  }
  async function admin(target) {
    const entries = await api('extensions')
    target.innerHTML = '<h2>Расширения витрины</h2><p>Встроенные модули включаются для всего магазина. Подборки покупателя остаются в его браузере.</p>' +
      entries.map(ext => `<article><h3>${html(ext.name)}</h3><p>${html(ext.description)}</p>
        <button data-extension="${ext.id}">${active(ext.id) ? 'Отключить' : 'Включить'}</button></article>`).join('')
  }
  async function change(action) {
    if (action.extension) {
      shop.extensions = await api('extensions','PUT',{id:action.extension,enable:!active(action.extension)})
      return admin(document.querySelector('#workspace'))
    }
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
