/**
 * #1157: форма заявки на главной excel-to-app.ru. Главная — статическая страница
 * владельца (site-excel/home/index.html); прежний React-лендинг на ней не
 * грузится, поэтому форма монтируется отдельно — в `<div id="order-app">`,
 * который вставляет scripts/prerender-site-excel.mjs.
 *
 * Shadow DOM: стили Tailwind (с preflight) живут внутри и не трогают вёрстку
 * страницы владельца. Цели Метрики и отправка — те же, что у прежней формы
 * (`OrderForm`, order.php, lead / file_attach / lead_short).
 */
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import css from './index.css?inline'
import { OrderForm, type DemoFormat } from './Landing'
import { TELEGRAM_BOT_URL } from './content'

function HomeOrder() {
  // #praktikum — старый адрес формы практикума (страница практикума ведёт сюда).
  const [format, setFormat] = useState<DemoFormat>(
    window.location.hash === '#praktikum' ? 'praktikum' : 'demo',
  )
  return (
    <div className="font-sans text-slate-900 max-w-2xl mx-auto">
      <OrderForm
        kind="demo"
        title="Пришлите Excel — получите приложение"
        sub="Демонстрация бесплатна. Приложите файлы и опишите задачу своими словами — как надиктовали бы коллеге."
        submitLabel="Отправить на демонстрацию"
        withFiles
        taskLabel="Что за процесс и что должно получиться"
        format={format}
        onFormat={setFormat}
      />
      <p className="mt-4 text-sm text-slate-500 text-center">
        Удобнее в мессенджере? Пришлите файл{' '}
        <a href={TELEGRAM_BOT_URL} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
          в телеграм-бот
        </a>{' '}
        — соберём так же бесплатно.
      </p>
    </div>
  )
}

/**
 * Tailwind v4 задаёт начальные значения своих переменных (--tw-border-style,
 * --tw-shadow…) правилами @property, а внутри Shadow DOM они не действуют —
 * рамки и тени пропадают. Те же значения ставим обычным правилом.
 */
function shadowPropertyDefaults(source: string): string {
  const decls = [...source.matchAll(/@property\s+(--[\w-]+)\s*\{([^}]*)\}/g)]
    .map(([, name, body]) => [name, body.match(/initial-value\s*:\s*([^;]+)/)?.[1]?.trim()])
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `${name}:${value}`)
  return decls.length ? `\n:host,*,::before,::after,::backdrop{${decls.join(';')}}` : ''
}

const host = document.getElementById('order-app')
if (host) {
  const shadow = host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = css + shadowPropertyDefaults(css)
  shadow.appendChild(style)
  const mount = document.createElement('div')
  shadow.appendChild(mount)
  createRoot(mount).render(
    <StrictMode>
      <HomeOrder />
    </StrictMode>,
  )
}
