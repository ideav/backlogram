'use strict'

const Metrics = (() => {
  let current
  let request
  try { current = sessionStorage.getItem('catalogView') } catch { /* Memory only */ }
  function save(value) {
    current = value
    try {
      if (current) sessionStorage.setItem('catalogView', current)
      else sessionStorage.removeItem('catalogView')
    } catch { /* Memory only */ }
  }
  function forget() {
    request?.abort()
    save(undefined)
  }
  async function catalog(heading) {
    if (!heading) return
    request?.abort()
    const control = new AbortController()
    request = control
    const timer = setTimeout(() => control.abort(), 4000)
    try {
      const response = await fetch('/api/exposure', {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', signal: control.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: current }),
      })
      if (!response.ok) return
      const data = await response.json()
      if (control.signal.aborted || !heading.isConnected) return
      save(data.key)
      heading.textContent = data.title
    } catch { /* An unavailable report must not block the catalog. */ }
    finally { clearTimeout(timer) }
  }
  const date = time => new Date(time).toLocaleString('ru-RU')
  function summary(run, variant) {
    const sales = run['sales' + variant]
    const views = run['views' + variant]
    const ratio = views ? (100 * sales / views).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' %' : '—'
    return `<div class="bar line"><div class="grow"><h3>${run.titleB ? variant + ' · ' : ''}${html(run['title' + variant])}</h3>
      <small>Показы · ${views} / С заказом · ${sales}</small></div><strong class="price">${ratio}</strong></div>`
  }
  function details(run) {
    return `<p>${date(run.started)} — ${run.ended === null ? 'сейчас' : date(run.ended)}</p>
      ${summary(run, 'A')}${run.titleB ? summary(run, 'B') : ''}`
  }
  function performanceRows(rows) {
    return rows.map(row => `<div class="line">
      <div class="bar"><h3>${html(row.category)}</h3><span class="tag">${row.count} запр.</span></div>
      <div class="bar"><span>Среднее · ${row.mean} мс</span><strong>p95 ${row.p95 === null ? '&gt; 30 000' : '≤ ' + row.p95} мс</strong>
      <span>Максимум · ${row.max} мс</span></div>
      <small>Коды 4xx · ${row.errors} / Коды 5xx · ${row.failed} / Обрывы · ${row.aborted}</small>
    </div>`).join('') || '<p>Пока нет завершённых запросов.</p>'
  }
  function draw(target, { runs, latency }) {
    const [currentRun, ...history] = runs
    target.innerHTML = `<div class="stack"><section>
      <div class="bar"><h2>Конверсия каталога</h2><button type="button" class="plain" data-report>Обновить отчёт</button></div>
      <p>Доля показов, после которых оформили хотя бы один заказ за 30 минут. Повторные открытия в той же вкладке за это время считаются одним показом.</p>
      ${details(currentRun)}
      <form id="catalog-experiment">
      ${currentRun.titleB ? `<h3>A/B-тест запущен</h3>
        <label>Оставить заголовок<select name="titleA">
          <option value="${html(currentRun.titleA)}">A · ${html(currentRun.titleA)}</option>
          <option value="${html(currentRun.titleB)}">B · ${html(currentRun.titleB)}</option></select></label>
        <button>Завершить тест и применить заголовок</button>` :
        `<h3>A/B-тест заголовка</h3><p>Новые показы распределяются случайно с равными шансами. Сравните конверсию и выберите заголовок вручную.</p>
        <label>Заголовок A<input name="titleA" maxlength="120" required value="${html(currentRun.titleA)}"></label>
        <label>Заголовок B<input name="titleB" maxlength="120" required></label>
        <button>Запустить тест</button>`}
      </form>
      <small>При запуске и завершении теста начинается новый период. Заказы из предыдущего периода не переносятся.</small>
      ${history.length ? `<details><summary>Прошлые периоды · ${history.length}</summary>
        ${history.map(run => `<article>${details(run)}</article>`).join('')}</details>` : ''}
      </section><section><h2>Производительность сервера</h2>
      <p>Текущая минута и 14 предыдущих. p95 показывает верхнюю границу времени обработки для 95 % запросов. После перезапуска сервера отсчёт начинается заново.</p>
      ${performanceRows(latency)}</section></div>`
    target.querySelector('[data-report]').onclick = event => {
      event.stopPropagation()
      run(() => admin(target))
    }
    target.querySelector('form').onsubmit = event => {
      event.preventDefault()
      event.stopPropagation()
      const data = Object.fromEntries(new FormData(event.currentTarget))
      run(async () => {
        const result = await api('metrics', 'POST', { ...data, id: currentRun.id, action: currentRun.titleB ? 'stop' : 'start' })
        forget()
        draw(target, result)
      })
    }
  }
  async function admin(target) {
    draw(target, await api('metrics'))
  }
  return { catalog, key: () => current, forget, admin }
})()
