import { Link } from 'react-router-dom'
import { ArrowRight, ChartNoAxesCombined, Gauge, Layers, Link2, Puzzle, Timer, WandSparkles, type LucideIcon } from 'lucide-react'
import { reachGoal } from '../lib/metrika'
import { HOME_FREE, HOME_ROUTES, type HomeRoute } from '../data/homeRoutes'

/** Выбор на главной (#1157, #1252). */

const ICONS: Record<HomeRoute['features'][number]['icon'], LucideIcon> = {
  layers: Layers, gauge: Gauge, puzzle: Puzzle, link: Link2, wand: WandSparkles, growth: ChartNoAxesCombined,
}

const CARD = 'rounded-[2rem] border border-white dark:border-slate-800 bg-gradient-to-b from-[#f8fafe] to-[#f0f6ff] dark:from-slate-900 dark:to-slate-950 shadow-xl shadow-blue-900/10 dark:shadow-none'
const BTN = 'flex items-center justify-center gap-2 w-full px-3 py-3 rounded-full bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white text-base xl:text-lg font-bold shadow-lg shadow-blue-600/30 transition-colors'

function RouteButton({ r }: { r: HomeRoute }) {
  const track = () => reachGoal('section_choice', { section: r.id, at: 'home-routes' })
  const button = (
    <>
      {r.cta} <ArrowRight size={20} aria-hidden="true" />
    </>
  )
  return r.target
    ? <a href={r.href} target={r.target} rel="noopener" onClick={track} className={BTN}>{button}</a>
    : <Link to={r.href} onClick={track} className={BTN}>{button}</Link>
}

function RouteCard({ r }: { r: HomeRoute }) {
  return (
    <article className={`${CARD} flex flex-col p-4 xl:p-5`}>
      <img src={r.image.src} width={r.image.width} height={r.image.height} alt={r.image.alt} loading="lazy"
        className="w-full aspect-[5/2] object-contain mb-3 dark:rounded-2xl dark:bg-[#f8fafe]" />
      <h2 className="text-xl xl:text-2xl font-extrabold tracking-tight leading-tight text-slate-900 dark:text-white mb-3">{r.title}</h2>
      <p className="text-base text-slate-600 dark:text-slate-300 leading-snug mb-4">{r.text}</p>
      <ul className="mt-auto grid gap-2 xl:grid-cols-2 mb-5">
        {r.features.map((f, i) => {
          const I = ICONS[f.icon]
          return (
            <li key={f.text} className={`flex items-center gap-2 text-sm xl:flex-col xl:text-center xl:text-[13px] font-semibold text-slate-800 dark:text-slate-100 leading-snug ${i ? 'xl:border-l border-slate-200 dark:border-slate-700 xl:pl-2' : ''}`}>
              <span className="w-6 h-6 shrink-0 rounded-xl bg-blue-50 dark:bg-slate-800 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                <I size={20} aria-hidden="true" />
              </span>
              {f.text}
            </li>
          )
        })}
      </ul>
      <RouteButton r={r} />
    </article>
  )
}

export default function HomeRoutes({ onFree }: { onFree: () => void }) {
  return (
    <section id="routes" aria-label="Выберите, что вам нужно" className="scroll-mt-24 bg-gradient-to-b from-blue-50/60 to-white dark:from-slate-950 dark:to-slate-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 grid gap-6 [&>*]:min-w-0">
        <div className="grid gap-5 max-w-lg mx-auto lg:max-w-none lg:grid-cols-3 [&>*]:min-w-0">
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
  )
}
