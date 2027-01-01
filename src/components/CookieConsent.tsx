import { useState, useEffect } from 'react'

const REPLAY_KEY = 'ideav_webvisor_v1'
const STORAGE_KEY = 'ideav_analytics_v1'

function readChoice() {
  try {
    const choice = localStorage.getItem(STORAGE_KEY)
    if (choice === 'yes' && !['yes', 'no'].includes(localStorage.getItem(REPLAY_KEY))) return null
    return choice
  } catch {
    return null
  }
}

export function CookieConsent() {
  const [visible, setVisible] = useState(() => !['yes', 'no'].includes(readChoice() ?? ''))

  useEffect(() => {
    const open = () => setVisible(true)
    window.addEventListener('ideav-cookie-settings', open)
    return () => window.removeEventListener('ideav-cookie-settings', open)
  }, [])

  function choose(choice: 'yes' | 'no') {
    try {
      localStorage.setItem(REPLAY_KEY, choice)
      localStorage.setItem(STORAGE_KEY, choice)
    } catch {
      // При недоступном хранилище счётчик не запускаем.
    }
    setVisible(false)
    window.dispatchEvent(new Event('ideav-analytics'))
  }

  if (!visible) return null

  return (
    <section aria-label="Настройки аналитики" className="fixed inset-x-0 bottom-0 z-50 flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shadow-lg text-sm text-slate-700 dark:text-slate-300">
      <p className="flex-1 min-w-[min(100%,20rem)]">
        Разрешить Яндекс.Метрике использовать cookie для статистики и записывать действия на публичных страницах через Вебвизор? Содержимое полей скрыто.
        Без аналитики сайт тоже работает. Изменить выбор можно внизу страницы.{' '}
        <a className="underline" href="/privacy.html#cookie" target="_blank" rel="noopener">Условия обработки данных</a>
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="border rounded-md px-3 py-2" onClick={() => choose('no')}>Отказаться</button>
        <button type="button" className="border rounded-md px-3 py-2" onClick={() => choose('yes')}>Разрешить</button>
      </div>
    </section>
  )
}
