'use strict'

function setupView(target) {
  const c = shop.config
  target.innerHTML = `<div class="columns"><form id="settings">
    <h2>1. Назовите магазин</h2>
    <label>Название<input name="heading" value="${html(c.heading)}" placeholder="${html(shop.name)}" maxlength="80"></label>
    <label>Телефон<input name="phone" value="${html(c.phone)}" maxlength="40"></label>
    <label>Пункт самовывоза<textarea name="address" maxlength="300">${html(c.address)}</textarea></label>
    <label>Время работы<input name="hours" value="${html(c.hours)}" maxlength="120"></label>
    <button>Сохранить</button><output role="status"></output>
  </form><section>
    <h2>2. Подготовьте витрину</h2>
    <p>Товаров в каталоге · ${shop.products.length}</p>
    ${link('products','Загрузить фото, указать цены и остатки')}
    ${link('pages','Добавить условия доставки и возврата')}
    <h2>3. Настройте приём заказов</h2>
    <p>Тарифов доставки · ${shop.commerce.tariffs.length}</p>
    ${link('commerce','Выбрать способы оплаты и задать тарифы')}
    ${link('exchange','Настроить обмен с 1С и CRM')}
    <h2>4. Проверьте магазин</h2>
    <p>Проверьте карточки и корзину до начала продаж. Оформление создаёт настоящий заказ.</p>
    ${link('catalog','Открыть каталог')}
    <h2>Кеш витрины</h2>
    <p id="cache-info" role="status"></p>
    <button type="button" id="cache-clear">Очистить кеш</button>
  </section></div>`
  const output = target.querySelector('#cache-info')
  const clear = target.querySelector('#cache-clear')
  async function update(method) {
    clear.disabled = true
    try {
      const c = await api('cache',method)
      output.textContent = c.enabled
        ? `Страниц в памяти · ${c.entries}. Выдано из кеша · ${c.hits}. Собрано заново · ${c.misses}.`
        : 'Кеш отключён'
      clear.disabled = !c.enabled
    } catch (error) {
      output.textContent = error.message
    }
  }
  clear.onclick = event => { event.stopPropagation(); update('POST') }
  update('GET')
}

let watching
function watchOrders() {
  if (watching || !password || !allowedTabs().includes('orders')) return
  const controller = watching = new AbortController()
  const key = password
  ;(async () => {
    let revision = ''
    while (!controller.signal.aborted && password === key) {
      const res = await fetch('/api/changes?since='+revision, {
        headers:{Authorization:'Bearer '+key},signal:controller.signal,redirect:'error'
      })
      if (!res.ok) break
      const result = await res.json()
      if (controller.signal.aborted) break
      if (revision !== '' && revision !== result.revision) {
        const alert = document.querySelector('#changes')
        alert.hidden = false
      }
      revision = result.revision
      if (result.pollAfter) await new Promise(done => setTimeout(done,result.pollAfter))
    }
  })().catch(() => {}).finally(() => { if (watching === controller) watching = undefined })
}

function stopWatching() {
  watching?.abort()
  watching = undefined
  document.querySelector('#changes').hidden = true
}
