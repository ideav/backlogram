// #1324. Общий механизм для SPA, пререндера и самостоятельных страниц.
// Не загружаем внешний скрипт и не накапливаем цели до разрешения.
(function () {
  // #1330. Скрываем также поля и формы, добавленные после навигации в SPA.
  function protectFields() {
    const selector = 'form,input,textarea,select,[contenteditable]'
    function mask(element) {
      element.classList.add('ym-disable-keys', 'ym-hide-content')
    }
    function scan(root) {
      if (root.matches?.(selector)) mask(root)
      root.querySelectorAll?.(selector).forEach(mask)
    }
    scan(document)
    new MutationObserver(records => {
      for (const record of records) record.addedNodes.forEach(scan)
    }).observe(document, { childList: true, subtree: true })
  }
  let started = false
  let recording = false
  function sync() {
    let allowed = false
    let record = false
    try {
      allowed = localStorage.getItem('ideav_analytics_v1') === 'yes'
      record = allowed && location.hostname === 'ideav.ru' &&
        localStorage.getItem('ideav_webvisor_v1') === 'yes'
    } catch { /* Хранилище недоступно, разрешения нет. */ }
    if (started && (!allowed || recording !== record)) {
      // Выгружаем и уже работающий счётчик, и скрипт в процессе загрузки.
      location.reload()
    } else if (!started && allowed) {
      started = true
      recording = record
      if (record) protectFields()
      window.ideavInitAnalytics(record)
    }
  }
  window.addEventListener('ideav-analytics', sync)
  window.addEventListener('storage', e => {
    if (e.key === null || e.key === 'ideav_analytics_v1' || e.key === 'ideav_webvisor_v1') sync()
  })
  window.addEventListener('pageshow', sync)
  sync()
})()
