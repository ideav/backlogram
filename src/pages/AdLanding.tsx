import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ArrowDown, ArrowRight, BarChart3, Boxes, Building2, Calendar, CheckCircle2, ChevronDown, ChevronLeft,
  ChevronRight, Clock, Database, Factory, FileSignature, FileSpreadsheet, FileText, Flag, Handshake,
  InfinityIcon, Layers, LayoutGrid, Monitor, Play, Repeat, Rocket, Search, Settings, Share2, ShieldCheck,
  SlidersHorizontal, Sparkles, Timer, TrendingUp, Zap, type LucideIcon,
} from 'lucide-react'
import LeadForm from '../components/LeadForm'
import { visitParams } from '../lib/metrika'
import { reachHumanGoal } from '../lib/humanGoal'
import {
  AD_APPROACH, AD_BADGES, AD_CASES_URL, AD_DEMO_URL, AD_DIRECTIONS, AD_FAQ, AD_GOAL, AD_LANDINGS, AD_QDM,
  AD_RESULTS, AD_SITE, AD_TASKS, adLandingById, adLandingBySlug, type AdBlock, type AdLanding as AdLandingData,
} from '../data/adLandings'
import { LOSS_EMAIL, LOSS_PHONE } from '../data/lossLandings'

/**
 * Рекламные лендинги «Автоматизация по вашим правилам» (backlogram#1062): один
 * шаблон, варианты из src/data/adLandings.mjs различаются первым экраном и
 * порядком блоков — для A/B-теста кампаний Директа. Страницы закрыты noindex.
 */

const ICONS: Record<string, LucideIcon> = {
  zap: Zap, layers: Layers, infinity: InfinityIcon, sheet: FileSpreadsheet, building: Building2,
  factory: Factory, boxes: Boxes, chart: BarChart3, file: FileText, grid: LayoutGrid, clock: Clock,
  repeat: Repeat, settings: Settings, calendar: Calendar, database: Database, trend: TrendingUp,
  shield: ShieldCheck, share: Share2, flag: Flag, sparkles: Sparkles,
}
const TRADITIONAL_ICONS: LucideIcon[] = [FileText, Search, FileSignature, FileText, Handshake]
const INTEGRAM_ICONS: LucideIcon[] = [CheckCircle2, SlidersHorizontal, FileText, Rocket]

function Icon({ name, size = 22, className = '' }: { name: string; size?: number; className?: string }) {
  const C = ICONS[name] ?? Sparkles
  return <C size={size} className={className} aria-hidden="true" />
}

const WRAP = 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8'
const PANEL = '[&>*]:min-w-0 rounded-3xl border border-blue-100 dark:border-slate-800 bg-gradient-to-br from-blue-50/80 to-white dark:from-slate-900/60 dark:to-slate-950 p-6 md:p-8'
const CARD = 'rounded-2xl border border-blue-100 dark:border-slate-800 bg-white dark:bg-slate-950 shadow-sm dark:shadow-none'
const BTN = 'inline-flex items-center justify-center gap-2 px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg shadow-blue-600/25 transition-all'
const H2 = 'text-2xl md:text-3xl font-extrabold tracking-tight'

function setMeta(selector: string, attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

type Cta = (at: string) => void

function Hero({ lp, onCta }: { lp: AdLandingData; onCta: Cta }) {
  return (
    <section className="relative pt-28 pb-12 lg:pt-36 lg:pb-16 text-white bg-gradient-to-br from-[#06123a] via-[#0b2a8a] to-[#1d4ed8] overflow-hidden">
      <div className="absolute inset-0 opacity-30 bg-[radial-gradient(circle_at_80%_20%,#38bdf8_0,transparent_45%)]" aria-hidden="true" />
      <div className={`${WRAP} relative grid gap-10 [&>*]:min-w-0 lg:grid-cols-[1.05fr_1fr] items-center`}>
        <div>
          <p className="text-sm font-bold uppercase tracking-wider text-blue-100/90 mb-3">{lp.kicker}</p>
          <motion.h1 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}
            className="text-3xl md:text-5xl font-extrabold tracking-tight leading-[1.08] mb-5">
            {lp.h1[0]}<br /><span className="text-sky-300">{lp.h1[1]}</span>
          </motion.h1>
          <p className="text-lg text-blue-50/90 leading-relaxed mb-8">{lp.lead}</p>
          {lp.hooks && (
            <ul className="grid gap-2 mb-8">
              {lp.hooks.map((h) => (
                <li key={h} className="flex items-start gap-2 font-semibold">
                  <CheckCircle2 size={20} className="text-emerald-300 shrink-0 mt-0.5" aria-hidden="true" /> {h}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-3 mb-8">
            <button type="button" onClick={() => onCta('hero')} className={BTN}>
              Получить демо за 45 минут <ArrowRight size={18} />
            </button>
            <a href={AD_DEMO_URL} className="inline-flex items-center gap-2 px-6 py-3 rounded-xl border border-white/50 hover:bg-white/10 font-bold transition-all">
              <Play size={18} /> Посмотреть примеры
            </a>
          </div>
          <ul className="grid gap-4 sm:grid-cols-3">
            {AD_BADGES.map((b) => (
              <li key={b.text} className="flex items-start gap-2 text-sm text-blue-50/90">
                <Icon name={b.icon} size={24} className="text-sky-300 shrink-0" /> {b.text}
              </li>
            ))}
          </ul>
        </div>
        <figure className="relative">
          <div className="rounded-2xl bg-white/95 p-2 shadow-2xl shadow-black/40 lg:[transform:perspective(1400px)_rotateY(-8deg)]">
            <img src={lp.shot.image} width={lp.shot.width} height={lp.shot.height}
              alt={`Интеграм: экран «${lp.shot.title}» — пример системы на платформе`}
              className="w-full h-auto rounded-xl" fetchPriority="high" />
          </div>
          <figcaption className="absolute -bottom-4 right-4 flex items-center gap-2 rounded-xl bg-white text-slate-900 px-4 py-2 shadow-xl text-sm font-semibold">
            <CheckCircle2 size={20} className="text-emerald-500" /> Работает на платформе Интеграм
          </figcaption>
        </figure>
      </div>
    </section>
  )
}

// Карточка направления ведёт на вариант-лендинг этого направления; на «своём»
// варианте вместо перехода на себя она ведёт к заявке.
function Directions({ current, onCta }: { current: string; onCta: Cta }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {AD_DIRECTIONS.map((d) => {
        const target = adLandingById(d.id)
        const cls = `${CARD} p-5 flex items-center gap-5 text-left hover:border-blue-400 transition-colors`
        const inner = (
          <>
            <span className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 ${d.icon === 'sheet' ? 'bg-emerald-50 text-emerald-600' : 'bg-blue-50 text-blue-600'}`}>
              <Icon name={d.icon} size={30} />
            </span>
            <span className="flex-1">
              <span className="block text-lg font-extrabold mb-1">{d.title}</span>
              <span className="block text-sm text-slate-600 dark:text-slate-300">{d.text}</span>
            </span>
            <ArrowRight size={22} className="text-blue-600 shrink-0" />
          </>
        )
        return !target || target.id === current
          ? <button key={d.id} type="button" onClick={() => onCta(`dir-${d.id}`)} className={cls}>{inner}</button>
          : <Link key={d.id} to={`/${target.slug}.html`} className={cls}>{inner}</Link>
      })}
    </div>
  )
}

function StepRow({ icon: I, children, strong = false }: { icon: LucideIcon; children: ReactNode; strong?: boolean }) {
  return (
    <div className={`${CARD} flex items-center gap-3 px-4 py-2.5 text-sm ${strong ? 'font-bold' : ''}`}>
      <I size={18} className="text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" /> {children}
    </div>
  )
}

const Down = () => <ArrowDown size={14} className="mx-auto text-blue-500 my-0.5" aria-hidden="true" />

function Approach({ onCta }: { onCta: Cta }) {
  const t = AD_APPROACH.traditional
  const n = AD_APPROACH.integram
  return (
    <div className={`${PANEL} grid gap-8 lg:grid-cols-[1fr_1fr_1fr] items-start`}>
      <div>
        <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight leading-tight mb-4">
          {AD_APPROACH.title[0]}<br />{AD_APPROACH.title[1]}
        </h2>
        <p className="text-lg text-slate-700 dark:text-slate-300 leading-relaxed mb-6">{AD_APPROACH.text}</p>
        <button type="button" onClick={() => onCta('approach')} className={BTN}>{AD_APPROACH.cta} <ArrowRight size={18} /></button>
      </div>
      <div className={`${CARD} p-5 bg-slate-50/80 dark:bg-slate-900/40`}>
        <h3 className="text-xl font-extrabold">{t.title}</h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">{t.sub}</p>
        <ol>
          {t.steps.map((s, i) => (
            <li key={s}><StepRow icon={TRADITIONAL_ICONS[i] ?? FileText}>{s}</StepRow><Down /></li>
          ))}
          <li className="flex items-center gap-3 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 px-4 py-3">
            <Monitor size={22} className="text-slate-600 shrink-0" aria-hidden="true" />
            <span><span className="block font-bold text-sm">{t.result.title}</span><span className="block text-xs text-slate-500 dark:text-slate-400">{t.result.text}</span></span>
          </li>
        </ol>
      </div>
      <div className={`${CARD} p-5 border-2 border-blue-500 dark:border-blue-500`}>
        <h3 className="text-xl font-extrabold text-blue-600 dark:text-blue-400">{n.title}</h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">{n.sub}</p>
        <ol>
          <li><StepRow icon={FileText}>{n.first}</StepRow><Down /></li>
          <li className="flex items-center gap-2 sm:gap-3 rounded-2xl bg-blue-600 text-white px-3 sm:px-4 py-3 shadow-lg shadow-blue-600/30">
            <Timer size={26} className="shrink-0" aria-hidden="true" />
            <span className="text-xl sm:text-2xl font-extrabold whitespace-nowrap">{n.demo.value}</span>
            <span className="min-w-0 text-xs leading-tight border-l border-white/40 pl-3">{n.demo.text}</span>
          </li>
          {n.steps.map((s, i) => (
            <li key={s}><Down /><StepRow icon={INTEGRAM_ICONS[i] ?? CheckCircle2}>{s}</StepRow></li>
          ))}
        </ol>
      </div>
    </div>
  )
}

function Tasks() {
  return (
    <div className="grid gap-3 sm:gap-4 grid-cols-2 lg:grid-cols-[1.2fr_repeat(5,1fr)] [&>*]:min-w-0">
      <div className="col-span-2 lg:col-span-1 self-center">
        <h2 className={`${H2} mb-2`}>{AD_TASKS.title}</h2>
        <p className="text-slate-600 dark:text-slate-300">{AD_TASKS.text}</p>
      </div>
      {AD_TASKS.items.map((t) => (
        <div key={t.title} className={`${CARD} p-4`}>
          <Icon name={t.icon} size={32} className="text-blue-600 dark:text-blue-400 mb-3" />
          <h3 className="font-extrabold mb-1">{t.title}</h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-snug">{t.text}</p>
        </div>
      ))}
    </div>
  )
}

function Results() {
  const [i, setI] = useState(0)
  const cases = AD_RESULTS.cases
  const c = cases[i]
  const go = (d: number) => setI((v) => (v + d + cases.length) % cases.length)
  return (
    <div className={`${PANEL} grid gap-6 lg:grid-cols-[0.8fr_1fr_1.6fr] items-center`}>
      <div>
        <h2 className={`${H2} mb-2`}>{AD_RESULTS.title}</h2>
        <p className="text-slate-600 dark:text-slate-300 mb-4">{AD_RESULTS.text}</p>
        <a href={AD_CASES_URL} className={`${BTN} px-4 py-2`}>{AD_RESULTS.cta} <ArrowRight size={16} /></a>
      </div>
      <figure className="relative">
        <img src={c.image} width={c.width} height={c.height} loading="lazy" alt={`${c.tag}: ${c.title}`}
          className="w-full h-auto aspect-[3/2] object-cover object-left-top rounded-2xl border border-blue-100 dark:border-slate-800" />
        <figcaption className="absolute top-3 left-3 rounded-lg bg-white/95 text-slate-900 px-3 py-1 text-xs font-bold shadow">{c.tag}</figcaption>
        {c.illustrative && <span className="absolute bottom-3 left-3 rounded bg-slate-900/70 text-white px-2 py-0.5 text-[11px]">Пример экрана</span>}
      </figure>
      <div>
        <div className="flex items-start justify-between gap-3 mb-4">
          <h3 className="text-lg font-extrabold leading-snug" aria-live="polite">{c.title}</h3>
          <div className="flex gap-2 shrink-0">
            <button type="button" onClick={() => go(-1)} aria-label="Предыдущий кейс" className="w-10 h-10 rounded-full border border-slate-300 dark:border-slate-700 flex items-center justify-center hover:border-blue-500"><ChevronLeft size={20} /></button>
            <button type="button" onClick={() => go(1)} aria-label="Следующий кейс" className="w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center hover:bg-blue-700"><ChevronRight size={20} /></button>
          </div>
        </div>
        <ul className="grid gap-3 sm:grid-cols-3">
          {c.facts.map((f) => (
            <li key={f.value} className={`${CARD} p-3`}>
              <span className="flex items-center gap-2 text-xl font-extrabold text-emerald-600 dark:text-emerald-400">
                <Icon name={f.icon} size={20} /> {f.value}
              </span>
              <span className="block text-xs text-slate-600 dark:text-slate-300 mt-1 leading-snug">{f.text}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-slate-500">{i + 1} / {cases.length}</p>
      </div>
    </div>
  )
}

function Qdm() {
  return (
    <div className="rounded-3xl bg-gradient-to-r from-blue-50 to-sky-50 dark:from-slate-900 dark:to-slate-900/60 border border-blue-100 dark:border-slate-800 p-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-[1.3fr_repeat(5,1fr)] items-center">
      <h2 className={`${H2} leading-tight sm:col-span-2 lg:col-span-1`}>
        {AD_QDM.title[0]}<br /><span className="text-blue-600 dark:text-blue-400">{AD_QDM.title[1]}</span>
      </h2>
      {AD_QDM.items.map((q) => (
        <div key={q.text} className="flex items-center gap-3 lg:border-l lg:border-blue-200 dark:lg:border-slate-700 lg:pl-4">
          <Icon name={q.icon} size={30} className={q.icon === 'flag' ? 'text-red-500 shrink-0' : 'text-blue-600 dark:text-blue-400 shrink-0'} />
          <span className="text-sm font-semibold leading-snug">{q.text}</span>
        </div>
      ))}
    </div>
  )
}

function Faq() {
  return (
    <div className={`${PANEL} grid gap-6 lg:grid-cols-[0.6fr_2fr]`}>
      <div className="lg:border-r lg:border-blue-200 dark:lg:border-slate-700 lg:pr-6">
        <h2 className="text-4xl font-extrabold mb-2">{AD_FAQ.title}</h2>
        <p className="text-slate-600 dark:text-slate-300">{AD_FAQ.text}</p>
      </div>
      <div className="grid gap-3">
        {AD_FAQ.items.map((f) => (
          <details key={f.q} className={`${CARD} group px-5 py-3`}>
            <summary className="flex items-center justify-between gap-3 cursor-pointer list-none font-bold">
              {f.q} <ChevronDown size={20} className="shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <p className="mt-3 text-slate-600 dark:text-slate-300 leading-relaxed">{f.a}</p>
          </details>
        ))}
      </div>
    </div>
  )
}

export default function AdLanding({ slug }: { slug: string }) {
  const lp = adLandingBySlug(slug) ?? AD_LANDINGS[0]
  const source = `ad-${lp.id}`

  useEffect(() => {
    document.title = lp.seoTitle
    setMeta('meta[name="description"]', 'name', 'description', lp.metaDescription)
    setMeta('meta[property="og:title"]', 'property', 'og:title', lp.seoTitle)
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!link) {
      link = document.createElement('link')
      link.setAttribute('rel', 'canonical')
      document.head.appendChild(link)
    }
    link.setAttribute('href', `${AD_SITE}/${lp.slug}.html`)
    visitParams({ ad_lp: lp.id })
  }, [lp])

  // Рекламная страница не индексируется (пререндер тоже несёт noindex); при уходе в SPA — значение из index.html.
  useEffect(() => {
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]')
    const created = !robots
    if (!robots) {
      robots = document.createElement('meta')
      robots.setAttribute('name', 'robots')
      document.head.appendChild(robots)
    }
    robots.setAttribute('content', 'noindex, nofollow')
    return () => {
      if (created) robots?.remove()
      else robots?.setAttribute('content', 'index, follow, max-image-preview:large, max-snippet:-1')
    }
  }, [])

  // Кнопки «демо/обсудить» ведут к форме; цель — только от человека (боты Директа жмут всё подряд).
  const onCta: Cta = (at) => {
    reachHumanGoal(AD_GOAL, { lp: lp.id, at })
    document.getElementById('lead')?.scrollIntoView({ behavior: 'smooth' })
  }
  const onLead = () => reachHumanGoal(AD_GOAL, { lp: lp.id, at: 'lead' })

  const render: Record<AdBlock, () => ReactNode> = {
    directions: () => <Directions current={lp.id} onCta={onCta} />,
    approach: () => <Approach onCta={onCta} />,
    tasks: () => <Tasks />,
    results: () => <Results />,
    qdm: () => <Qdm />,
    faq: () => <Faq />,
  }

  return (
    <div className="overflow-hidden">
      <Hero lp={lp} onCta={onCta} />
      <div className={`${WRAP} py-8 grid gap-6 [&>*]:min-w-0`}>
        {lp.blocks.map((b) => <section key={b} id={b} className="scroll-mt-24">{render[b]()}</section>)}
      </div>
      <section id="lead" className="scroll-mt-24 py-14 bg-slate-50/60 dark:bg-slate-900/30 border-t border-slate-200 dark:border-slate-900">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <h2 className={`${H2} text-center mb-2`}>Обсудить задачу</h2>
          <p className="text-center text-slate-600 dark:text-slate-300 mb-8">Опишите процесс — соберём демо вашей системы и покажем его на созвоне.</p>
          <LeadForm source={source} serverSource={source} onSent={onLead} submitLabel="Получить демо" />
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-4 text-center">
            <a href={LOSS_PHONE.href} className="hover:underline">{LOSS_PHONE.text}</a> · <a href={`mailto:${LOSS_EMAIL}`} className="hover:underline">{LOSS_EMAIL}</a>
          </p>
        </div>
      </section>
    </div>
  )
}
