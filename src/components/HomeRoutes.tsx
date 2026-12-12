import { useEffect, useRef, useState, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Gauge, Layers, Link2, Puzzle, Timer, type LucideIcon } from 'lucide-react'
import { reachGoal } from '../lib/metrika'
import { HOME_FREE, HOME_ROUTES, type HomeRoute } from '../data/homeRoutes'

/**
 * Выбор под hero главной (#1157): «Выросли из Excel?» → excel-to-app.ru во
 * вкладке excel2app, «Мне нужна автоматизация бизнеса» → раздел сайта, и
 * плашка «Первая версия на ваших данных — бесплатно» → форма заявки.
 *
 * #1163: на десктопе (от lg), пока кнопки карточек ниже экрана, их копия
 * приклеена к низу окна; как только настоящие кнопки показались (или ушли
 * вверх) — копия уезжает. На мобильных копии нет.
 */

const ICONS: Record<HomeRoute['features'][number]['icon'], LucideIcon> = {
  layers: Layers, gauge: Gauge, puzzle: Puzzle, link: Link2,
}

const CARD = 'rounded-[2rem] border border-white dark:border-slate-800 bg-gradient-to-b from-[#f8fafe] to-[#f0f6ff] dark:from-slate-900 dark:to-slate-950 shadow-xl shadow-blue-900/10 dark:shadow-none'
const BTN = 'mt-auto flex items-center justify-center gap-3 w-full px-6 py-4 rounded-full bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white text-lg md:text-xl font-bold shadow-lg shadow-blue-600/30 transition-colors'

// Десктоп — как lg: в Tailwind.
const DESKTOP = '(min-width: 1024px)'

function RouteButton({ r, at, className, tabIndex }: { r: HomeRoute; at: string; className: string; tabIndex?: number }) {
  const track = () => reachGoal('section_choice', { section: r.id, at })
  const button = (
    <>
      {r.cta} <ArrowRight size={24} aria-hidden="true" />
    </>
  )
  return r.target
    ? <a href={r.href} target={r.target} rel="noopener" onClick={track} className={className} tabIndex={tabIndex}>{button}</a>
    : <Link to={r.href} onClick={track} className={className} tabIndex={tabIndex}>{button}</Link>
}

function RouteCard({ r }: { r: HomeRoute }) {
  return (
    <article className={`${CARD} flex flex-col p-5 md:p-7`}>
      <img src={r.image.src} width={r.image.width} height={r.image.height} alt={r.image.alt} loading="lazy"
        className="w-full h-40 sm:h-56 object-contain mb-4 dark:rounded-2xl dark:bg-[#f8fafe]" />
      <h2 className="text-2xl md:text-[2rem] font-extrabold tracking-tight leading-tight text-slate-900 dark:text-white mb-3">{r.title}</h2>
      <p className="text-base md:text-lg text-slate-600 dark:text-slate-300 leading-relaxed mb-6">{r.text}</p>
      <ul className="grid grid-cols-2 gap-4 mb-6">
        {r.features.map((f, i) => {
          const I = ICONS[f.icon]
          return (
            <li key={f.text} className={`flex items-center gap-3 text-sm md:text-base font-semibold text-slate-800 dark:text-slate-100 leading-snug ${i ? 'sm:border-l sm:border-slate-200 dark:sm:border-slate-700 sm:pl-4' : ''}`}>
              <span className="w-12 h-12 shrink-0 rounded-xl bg-blue-50 dark:bg-slate-800 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                <I size={24} aria-hidden="true" />
              </span>
              {f.text}
            </li>
          )
        })}
      </ul>
      <RouteButton r={r} at="home-routes" className={`${BTN} home-route-btn`} />
    </article>
  )
}

/** true, пока на десктопе кнопки карточек целиком ниже видимой части окна. */
function useButtonsBelow(ref: RefObject<HTMLElement | null>) {
  const [below, setBelow] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP)
    let frame = 0
    const check = () => {
      frame = 0
      const btns = ref.current?.querySelectorAll<HTMLElement>('.home-route-btn')
      if (!mq.matches || !btns?.length) return setBelow(false)
      // Кнопки в двух колонках — ориентир по самой нижней.
      const bottom = Math.max(...Array.from(btns, (b) => b.getBoundingClientRect().bottom))
      setBelow(bottom > window.innerHeight)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(check) }
    check()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    mq.addEventListener('change', schedule)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      mq.removeEventListener('change', schedule)
    }
  }, [ref])
  return below
}

const STICKY_BTN = 'flex items-center justify-center gap-3 flex-1 px-6 py-3 rounded-full bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white text-lg font-bold shadow-lg shadow-blue-600/30 transition-colors'

/** Копия кнопок у низа окна (#1163): только десктоп, пока настоящие ниже экрана. */
function StickyRouteButtons({ shown }: { shown: boolean }) {
  return (
    <div aria-hidden={!shown} data-sticky-routes
      className={`hidden lg:block fixed inset-x-0 bottom-0 z-40 pointer-events-none transition-transform duration-300 ${shown ? 'translate-y-0' : 'translate-y-full'}`}>
      <div className={`max-w-4xl mx-auto mb-4 px-4 py-3 flex gap-4 rounded-full bg-white/90 dark:bg-slate-900/90 backdrop-blur border border-slate-200 dark:border-slate-800 shadow-xl shadow-blue-900/10 ${shown ? 'pointer-events-auto' : ''}`}>
        {HOME_ROUTES.map((r) => <RouteButton key={r.id} r={r} at="home-routes-sticky" className={STICKY_BTN} tabIndex={shown ? undefined : -1} />)}
      </div>
    </div>
  )
}

export default function HomeRoutes({ onFree }: { onFree: () => void }) {
  const ref = useRef<HTMLElement>(null)
  const below = useButtonsBelow(ref)
  return (
    <>
    <section ref={ref} id="routes" aria-label="Выберите, что вам нужно" className="scroll-mt-24 bg-gradient-to-b from-blue-50/60 to-white dark:from-slate-950 dark:to-slate-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 grid gap-6 [&>*]:min-w-0">
        <div className="grid gap-6 md:grid-cols-2 [&>*]:min-w-0">
          {HOME_ROUTES.map((r) => <RouteCard key={r.id} r={r} />)}
        </div>
        <button type="button" onClick={onFree}
          className={`${CARD} rounded-[1.75rem] w-full text-left flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6 px-5 md:px-8 py-5 hover:border-blue-300 transition-colors`}>
          <Timer size={56} strokeWidth={1.75} className="text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
          <span className="flex-1">
            <span className="block text-xl md:text-3xl font-extrabold tracking-tight text-blue-700 dark:text-blue-400 mb-1">{HOME_FREE.title}</span>
            <span className="block text-sm md:text-base text-slate-600 dark:text-slate-300">{HOME_FREE.text}</span>
          </span>
          <span className="self-start sm:self-auto shrink-0 rounded-full bg-white dark:bg-slate-900 shadow-lg shadow-blue-900/10 px-6 py-3 text-xl md:text-3xl font-extrabold text-blue-800 dark:text-blue-300 whitespace-nowrap">{HOME_FREE.badge}</span>
        </button>
      </div>
    </section>
    <StickyRouteButtons shown={below} />
    </>
  )
}
