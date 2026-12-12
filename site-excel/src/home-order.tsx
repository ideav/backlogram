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
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import css from './index.css?inline'
import { OrderForm, type DemoFormat } from './Landing'
import { TELEGRAM_BOT_URL } from './content'

/**
 * #1180: карточки «Сколько стоит» (их кнопки ставит prerender-site-excel.mjs) ведут
 * на форму с `data-plan` — форма становится заявкой на этот пакет (kind=buy:
 * без файлов и сборки, сразу оператору). Любая другая ссылка на #demo
 * возвращает форму демонстрации.
 */
const PLANS = {
  app: { plan: 'Забрать приложение — 12 500 ₽', title: 'Заявка: забрать приложение' },
  team: { plan: 'Запуск с нашей командой — 20 000 ₽', title: 'Заявка: запуск с нашей командой' },
} as const
type PlanKey = keyof typeof PLANS

function usePlanLinks(): [PlanKey | null, (plan: PlanKey | null) => void] {
  const [plan, setPlan] = useState<PlanKey | null>(null)
  useEffect(() => {
    function onClick(event: MouseEvent): void {
      const link = (event.target as Element | null)?.closest?.('a[href="#demo"]')
      if (!link) return
      const key = link.getAttribute('data-plan')
      setPlan(key && key in PLANS ? (key as PlanKey) : null)
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])
  return [plan, setPlan]
}

function HomeOrder() {
  // #praktikum — старый адрес формы практикума (страница практикума ведёт сюда).
  const [format, setFormat] = useState<DemoFormat>(
    window.location.hash === '#praktikum' ? 'praktikum' : 'demo',
  )
  const [plan, setPlan] = usePlanLinks()
  if (plan) {
    const p = PLANS[plan]
    return (
      <div className="font-sans text-slate-900 max-w-2xl mx-auto">
        <OrderForm
          key={plan}
          kind="buy"
          title={p.title}
          sub={`${p.plan} разово. Оставьте контакт — свяжемся в течение рабочего дня, расскажем об оплате и запуске.`}
          submitLabel="Отправить заявку"
          withFiles={false}
          taskLabel="Комментарий — по желанию"
          plan={p.plan}
        />
        <p className="mt-4 text-sm text-slate-500 text-center">
          Ещё не пробовали?{' '}
          <button type="button" onClick={() => setPlan(null)} className="text-blue-600 hover:underline">
            Соберём приложение по вашему Excel бесплатно
          </button>
        </p>
      </div>
    )
  }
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
