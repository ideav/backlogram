import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, BrainCircuit, CalendarDays, ChartColumn, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Coins, Database, ExternalLink, FileText, Headset, IdCard, Layers, Mail, MessageSquare, Package, PanelsTopLeft, ShieldCheck, SlidersHorizontal, Sparkles, Users } from 'lucide-react'
import Breadcrumbs from '../components/Breadcrumbs'
import LeadForm from '../components/LeadForm'
import CorporateOffer from '../components/CorporateOffer'
import ServiceFeatureText from '../components/ServiceFeatureText'
import FlowArt from '../components/FlowArt'
import { SITE, SITE_SECTIONS, CLOUD_PLANS, CLOUD_NOTE, CONTACTS, sectionHref, siteSectionBySlug } from '../data/siteSections'
import type { SectionBlock, SectionCase, SectionCta, SectionItem, SectionLink, SiteSection as SiteSectionPage } from '../data/siteSections'
import { SERVICES, formatPrice } from '../data/services'
import { USE_CASES } from '../data/usecases'
import { HOME_CASE_SCREENSHOTS } from '../data/home-cases'
import NotFound from './NotFound'
import { reachGoal, visitParams, rememberLeadFrom } from '../lib/metrika'

function setMetaTag(selector: string, attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector)
  if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.appendChild(el) }
  el.setAttribute('content', content)
}
function setCanonical(href: string) {
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (!el) { el = document.createElement('link'); el.setAttribute('rel', 'canonical'); document.head.appendChild(el) }
  el.setAttribute('href', href)
}

/**
 * Внутренняя ссылка — через роутер, внешняя (песочница, документация) — новая
 * вкладка, якорь своей страницы (#zayavka, #pricing) — обычный <a>.
 */
function SmartLink({ href, external, className, onClick, children }: { href: string; external?: boolean; className: string; onClick?: () => void; children: ReactNode }) {
  if (external) return <a href={href} target="_blank" rel="noopener noreferrer" className={className} onClick={onClick}>{children}</a>
  if (href.startsWith('#')) return <a href={href} className={className} onClick={onClick}>{children}</a>
  return <Link to={href} className={className} onClick={onClick}>{children}</Link>
}

const MORE_LINK = 'inline-flex items-center gap-1.5 text-sm font-semibold text-blue-600 dark:text-blue-400 hover:gap-2 transition-all'
const CARD = 'p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40'

/**
 * Клик по главной кнопке раздела — цель `section_cta` (#825), по ней Директ
 * оптимизирует рекламу раздела. Если кнопка ведёт на форму главной, раздел
 * запоминается источником заявки `lead`.
 */
function trackSectionCta(slug: string, cta: SectionCta, place: 'top' | 'bottom') {
  reachGoal('section_cta', { section: slug, place })
  if (cta.href.startsWith('/#cta')) rememberLeadFrom(slug)
}

function Cta({ cta, primary, onClick }: { cta: SectionCta; primary?: boolean; onClick?: () => void }) {
  const cls = primary
    ? 'px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl inline-flex items-center gap-2'
    : 'px-6 py-3 border border-slate-300 dark:border-slate-700 font-bold rounded-xl inline-flex items-center gap-2'
  return (
    <SmartLink href={cta.href} external={cta.external} className={cls} onClick={onClick}>
      {cta.text} {cta.external ? <ExternalLink size={16} /> : <ArrowRight size={16} />}
    </SmartLink>
  )
}

function More({ more }: { more?: { text: string; href: string } }) {
  if (!more) return null
  return (
    <p className="mt-6">
      <SmartLink href={more.href} className={MORE_LINK}>{more.text} <ArrowRight size={15} /></SmartLink>
    </p>
  )
}

function ItemCard({ it }: { it: SectionItem }) {
  // Карточка целиком — ссылка, если у пункта нет отдельной подписи ссылки.
  if (it.href && !it.linkText) {
    return (
      <SmartLink href={it.href} className={`group block h-full ${CARD} hover:border-blue-500/40 transition-colors`}>
        <span className="flex items-center justify-between gap-3 font-bold text-slate-800 dark:text-slate-100 mb-1">
          {it.title}
          <ArrowRight size={16} className="text-slate-300 dark:text-slate-600 group-hover:text-blue-500 flex-shrink-0" />
        </span>
        <span className="block text-sm text-slate-500 dark:text-slate-400 leading-relaxed">{it.text}</span>
      </SmartLink>
    )
  }
  return (
    <div className={`h-full ${CARD}`}>
      <p className="font-bold text-slate-800 dark:text-slate-100 mb-2">{it.title}</p>
      <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">{it.text}</p>
      {it.href && it.linkText && (
        <SmartLink href={it.href} className={`mt-3 ${MORE_LINK}`}>{it.linkText} <ArrowRight size={15} /></SmartLink>
      )}
    </div>
  )
}

function LinkCard({ l }: { l: SectionLink }) {
  return (
    <SmartLink
      href={l.href}
      external={l.external}
      className="group block h-full p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 hover:border-blue-500/40 transition-colors"
    >
      <span className="flex items-center justify-between gap-3 font-bold text-slate-800 dark:text-slate-100 mb-2">
        {l.title}
        {l.external
          ? <ExternalLink size={16} className="text-slate-300 dark:text-slate-600 group-hover:text-blue-500 flex-shrink-0" />
          : <ArrowRight size={16} className="text-slate-300 dark:text-slate-600 group-hover:text-blue-500 flex-shrink-0" />}
      </span>
      <span className="block text-sm text-slate-500 dark:text-slate-400 leading-relaxed">{l.body}</span>
    </SmartLink>
  )
}

function CaseCard({ c, flip }: { c: SectionCase; flip: boolean }) {
  const shot = HOME_CASE_SCREENSHOTS[c.shot]
  const imageUrl = `${import.meta.env.BASE_URL}${shot.file}`
  const viewer = useRef<HTMLDialogElement>(null)
  const openImage = () => viewer.current?.showModal()
  return (
    <article className="grid lg:grid-cols-2 gap-8 lg:gap-12 items-center">
      <div className={flip ? 'lg:order-last' : ''}>
        <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100 mb-3">{c.title}</h3>
        <p className="text-slate-600 dark:text-slate-300 leading-relaxed mb-4">{c.context}</p>
        <div className="grid gap-2 text-sm leading-relaxed mb-4">
          <p className="text-slate-500 dark:text-slate-400"><span className="font-semibold text-red-500/90">Было:</span> {c.before}</p>
          <p className="text-slate-600 dark:text-slate-300"><span className="font-semibold text-emerald-500">Стало:</span> {c.after}</p>
          <p className="text-slate-500 dark:text-slate-400"><span className="font-semibold text-slate-700 dark:text-slate-200">Задача:</span> {c.task}</p>
          <p className="text-slate-500 dark:text-slate-400"><span className="font-semibold text-slate-700 dark:text-slate-200">Реализация:</span> {c.impl}</p>
        </div>
        <dl className="flex flex-wrap gap-3 mb-4">
          {c.stats.map((s) => (
            <div key={s.l} className="px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 text-center">
              <dt className="sr-only">{s.l}</dt>
              <dd className="text-xl font-black text-blue-500">{s.v}</dd>
              <dd className="text-xs text-slate-400 dark:text-slate-500 uppercase font-bold tracking-widest">{s.l}</dd>
            </div>
          ))}
        </dl>
        {c.href === imageUrl
          ? <button type="button" className={MORE_LINK} onClick={openImage} aria-haspopup="dialog">{c.linkText} <ArrowRight size={15} /></button>
          : <SmartLink href={c.href} external={c.external} className={MORE_LINK}>{c.linkText} <ArrowRight size={15} /></SmartLink>}
      </div>
      <button type="button" onClick={openImage} aria-haspopup="dialog"
        aria-label={`Увеличить изображение: ${c.title}`}
        className={`block cursor-zoom-in p-2 rounded-[1.5rem] bg-gradient-to-br from-slate-200 dark:from-slate-800 to-slate-100 dark:to-slate-950 border border-slate-200 dark:border-slate-800 shadow-xl focus-visible:ring-2 focus-visible:ring-blue-500 ${shot.height > shot.width ? 'max-w-xs mx-auto' : ''}`}>
        <img
          src={imageUrl}
          alt={shot.alt}
          width={shot.width}
          height={shot.height}
          loading="lazy"
          decoding="async"
          className="w-full block rounded-[1.1rem]"
        />
      </button>
      <dialog ref={viewer} aria-label={c.title} onClick={() => viewer.current?.close()}
        className="m-auto max-w-[96vw] max-h-[96dvh] p-0 rounded-xl bg-white backdrop:bg-slate-950/90 cursor-zoom-out">
        <img src={imageUrl} alt={shot.alt} loading="lazy" className="max-w-[96vw] max-h-[96dvh] object-contain" />
        <button type="button" aria-label="Закрыть изображение"
          className="fixed top-3 right-3 w-11 h-11 rounded-full bg-white text-slate-900 shadow-lg text-3xl">×</button>
      </dialog>
    </article>
  )
}

const GAIN_ICONS = { calendar: CalendarDays, sliders: SlidersHorizontal, brain: BrainCircuit }

/** #1095: три шага с иллюстрациями, стрелки между ними, под ними — полоса выгод. */
function Flow({ b }: { b: Extract<SectionBlock, { type: 'flow' }> }) {
  return (
    <>
      <ol className="grid md:grid-cols-3 gap-6 md:gap-8">
        {b.steps.map((s, i) => (
          <li key={s.title} className="relative">
            <div className="h-full p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/40 shadow-[0_10px_30px_-12px_rgba(37,99,235,0.18)] transition-transform hover:-translate-y-1">
              <div className="mx-auto max-w-[17rem] mb-5"><FlowArt kind={s.art} /></div>
              <span className="inline-block px-3 py-1 rounded-xl bg-blue-100 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 text-xl font-black tabular-nums">{String(i + 1).padStart(2, '0')}</span>
              <p className="mt-4 mb-2 text-xl font-bold text-slate-800 dark:text-slate-100">{s.title}</p>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{s.text}</p>
            </div>
            {i < b.steps.length - 1 && (
              <span aria-hidden="true" className="flex absolute z-10 left-1/2 -bottom-3 -translate-x-1/2 translate-y-1/2 rotate-90 md:rotate-0 md:left-auto md:bottom-auto md:top-[38%] md:-right-4 md:translate-x-1/2 md:translate-y-0 w-9 h-9 items-center justify-center rounded-full bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-700 text-blue-500 shadow-sm">
                <ArrowRight size={18} />
              </span>
            )}
          </li>
        ))}
      </ol>
      <div className="mt-8 p-6 md:p-8 rounded-3xl bg-gradient-to-br from-blue-50 to-sky-50 dark:from-blue-500/10 dark:to-sky-500/5 border border-blue-100 dark:border-blue-500/10">
        <h3 className="text-xl md:text-2xl font-bold text-slate-800 dark:text-slate-100 mb-6">{b.gainsTitle}</h3>
        <ul className="grid md:grid-cols-3 gap-6 md:gap-0 md:divide-x divide-blue-200/70 dark:divide-blue-500/20">
          {b.gains.map((g) => {
            const Icon = GAIN_ICONS[g.icon]
            return (
              <li key={g.title} className="flex items-center gap-4 md:px-6 first:md:pl-0 last:md:pr-0">
                <span className="flex-shrink-0 w-14 h-14 rounded-2xl bg-white dark:bg-slate-900 shadow-sm flex items-center justify-center text-blue-600 dark:text-blue-400">
                  <Icon size={28} strokeWidth={1.75} />
                </span>
                <span>
                  <span className="block font-bold text-slate-800 dark:text-slate-100 leading-snug">{g.title}</span>
                  {g.text && <span className="block mt-1 text-sm text-slate-500 dark:text-slate-400 leading-relaxed">{g.text}</span>}
                </span>
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )
}

const TILE_ICONS = { users: Users, headset: Headset, database: Database, panel: PanelsTopLeft, chart: ChartColumn, box: Package, coins: Coins, doc: FileText, idcard: IdCard }

/** crm#5954: плитки типов проектов — иконка, название, стрелка; вся плитка — ссылка. */
function Tiles({ b }: { b: Extract<SectionBlock, { type: 'tiles' }> }) {
  return (
    <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {b.items.map((it) => {
        const Icon = TILE_ICONS[it.icon]
        return (
          <li key={it.title}>
            <SmartLink
              href={it.href}
              className="group h-full flex items-center gap-4 p-4 pr-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 shadow-[0_6px_20px_-12px_rgba(37,99,235,0.25)] hover:border-blue-500/40 hover:-translate-y-0.5 transition-all"
            >
              <span className="flex-shrink-0 w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-500/10 flex items-center justify-center text-blue-600 dark:text-blue-400 group-hover:bg-blue-100 dark:group-hover:bg-blue-500/20 transition-colors">
                <Icon size={28} strokeWidth={1.75} />
              </span>
              <span className="flex-1 font-bold text-slate-800 dark:text-slate-100 leading-snug">{it.title}</span>
              <ArrowRight size={20} className="flex-shrink-0 text-slate-400 dark:text-slate-500 group-hover:text-blue-500 group-hover:translate-x-0.5 transition-all" />
            </SmartLink>
          </li>
        )
      })}
    </ul>
  )
}

/** crm#5954: «Технологии, интеграции и безопасность» — четыре карточки с иллюстрациями и плашка реестра ПО. */
function Tech({ b }: { b: Extract<SectionBlock, { type: 'tech' }> }) {
  return (
    <>
      <ul className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {b.cards.map((c) => (
          <li key={c.title} className="h-full flex flex-col p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/40 shadow-[0_10px_30px_-12px_rgba(37,99,235,0.18)] transition-transform hover:-translate-y-1">
            <div className="mx-auto max-w-[15rem] mb-4"><FlowArt kind={c.art} /></div>
            <p className="mb-2 text-lg font-bold text-slate-800 dark:text-slate-100 leading-snug">{c.title}</p>
            <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{c.text}</p>
            {c.href && c.linkText && <SmartLink href={c.href} className={`mt-auto pt-4 ${MORE_LINK}`}>{c.linkText} <ArrowRight size={15} /></SmartLink>}
          </li>
        ))}
      </ul>
      <a
        href={b.registry.href}
        target="_blank"
        rel="noopener noreferrer"
        className="group mt-6 flex items-center gap-5 md:gap-8 p-6 md:px-10 rounded-3xl bg-gradient-to-br from-blue-50 to-sky-50 dark:from-blue-500/10 dark:to-sky-500/5 border border-blue-100 dark:border-blue-500/10 hover:border-blue-500/40 transition-colors"
      >
        <span className="flex-shrink-0 w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-gradient-to-br from-blue-400 to-blue-600 text-white flex items-center justify-center shadow-lg shadow-blue-500/25">
          <ShieldCheck size={40} strokeWidth={1.75} />
        </span>
        <span className="md:pl-8 md:border-l border-blue-200 dark:border-blue-500/20">
          <span className="block text-xl md:text-2xl font-bold text-slate-800 dark:text-slate-100">{b.registry.title}</span>
          <span className="mt-1 inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 group-hover:text-blue-600 dark:group-hover:text-blue-400">
            {b.registry.text} <ExternalLink size={15} />
          </span>
        </span>
      </a>
    </>
  )
}

const FAQ_ICONS = { ai: Sparkles, qdm: Layers }

/**
 * FAQ аккордеоном (crm#5954): все вопросы свёрнуты, открытие одного закрывает
 * остальные. Строки без карточек — как просил владелец, без лишних отступов.
 */
function Faq({ items }: { items: SiteSectionPage['faq'] }) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <ul className="rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900/40">
      {items.map((f, i) => {
        const isOpen = open === i
        const Icon = f.icon ? FAQ_ICONS[f.icon] : null
        return (
          <li key={f.q}>
            <h3>
              <button
                type="button"
                id={`faq-q-${i}`}
                aria-expanded={isOpen}
                aria-controls={`faq-a-${i}`}
                onClick={() => setOpen(isOpen ? null : i)}
                className="w-full flex items-center gap-3 px-5 py-4 text-left font-bold text-slate-800 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
              >
                {Icon && <span className="flex-shrink-0 w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center"><Icon size={16} /></span>}
                <span className="flex-1">{f.q}</span>
                <ChevronDown size={20} className={`flex-shrink-0 text-slate-400 transition-transform duration-200 ${isOpen ? 'rotate-180 text-blue-500' : ''}`} />
              </button>
            </h3>
            <div
              id={`faq-a-${i}`}
              role="region"
              aria-labelledby={`faq-q-${i}`}
              className={`grid transition-[grid-template-rows] duration-200 ${isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
            >
              <div className={`overflow-hidden ${isOpen ? "" : "invisible"}`}>
                <div className="px-5 pb-5 text-slate-600 dark:text-slate-300 leading-relaxed">
                  <p>{f.a}</p>
                  {f.list && (
                    <ul className="mt-2 space-y-1">
                      {f.list.map((x) => <li key={x} className="flex gap-2"><span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-blue-500 flex-shrink-0" />{x}</li>)}
                    </ul>
                  )}
                  {f.after && <p className="mt-2">{f.after}</p>}
                </div>
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

const SLIDER_BTN = 'w-11 h-11 flex items-center justify-center rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-blue-600 hover:border-blue-500/50 transition-colors'

/**
 * Кейсы — слайдером (crm#5954): по одному кейсу, листание стрелками, точками
 * и свайпом (scroll-snap — на телефоне свайп работает без JS-обработчиков).
 */
function CasesSlider({ cases }: { cases: SectionCase[] }) {
  const track = useRef<HTMLDivElement>(null)
  const [cur, setCur] = useState(0)
  const go = (i: number) => {
    const el = track.current
    if (!el) return
    const n = (i + cases.length) % cases.length
    el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' })
  }
  const onScroll = () => {
    const el = track.current
    if (el) setCur(Math.round(el.scrollLeft / el.clientWidth))
  }
  return (
    // overflow-hidden: без него мобильный Chrome растягивал вьюпорт под ширину всех слайдов.
    <div role="region" aria-roledescription="carousel" aria-label="Примеры из практики" className="overflow-hidden">
      <div
        ref={track}
        onScroll={onScroll}
        className="relative flex items-start overflow-x-auto snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {cases.map((c, i) => (
          <div key={c.title} className="w-full flex-shrink-0 snap-start px-1" role="group" aria-roledescription="slide" aria-label={`${i + 1} из ${cases.length}`}>
            <CaseCard c={c} flip={false} />
          </div>
        ))}
      </div>
      <div className="mt-8 flex items-center justify-center gap-4">
        <button type="button" className={SLIDER_BTN} onClick={() => go(cur - 1)} aria-label="Предыдущий кейс"><ChevronLeft size={20} /></button>
        <div className="flex items-center gap-2">
          {cases.map((c, i) => (
            <button
              key={c.title}
              type="button"
              onClick={() => go(i)}
              aria-label={`Кейс ${i + 1}: ${c.title}`}
              aria-current={i === cur}
              className={`h-2.5 rounded-full transition-all ${i === cur ? 'w-8 bg-blue-600' : 'w-2.5 bg-slate-300 dark:bg-slate-700 hover:bg-blue-400'}`}
            />
          ))}
        </div>
        <button type="button" className={SLIDER_BTN} onClick={() => go(cur + 1)} aria-label="Следующий кейс"><ChevronRight size={20} /></button>
      </div>
    </div>
  )
}

function Pricing({ b }: { b: Extract<SectionBlock, { type: 'pricing' }> }) {
  const services = (b.services ?? [])
    .map((id) => SERVICES.find((s) => s.id === id))
    .filter((s): s is (typeof SERVICES)[number] => Boolean(s))
  return (
    <>
      {services.length > 0 && (
        <div className={`grid gap-5 ${services.length > 1 ? 'md:grid-cols-3' : ''}`}>
          {services.map((s) => (
            <div key={s.id} className={`${CARD} flex flex-col`}>
              <h3 className="text-lg font-bold mb-1">{s.name}</h3>
              <p className="text-3xl font-black mb-3">
                {s.priceFrom ? 'от ' : ''}{formatPrice(s.price)} <span className="text-base text-slate-400">{s.unit}</span>
              </p>
              <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed mb-4">{s.description}</p>
              <ul className="space-y-2 mb-6 flex-1">
                {s.features.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
                    <CheckCircle2 size={14} className="text-blue-500 mt-1 shrink-0" /><span><ServiceFeatureText serviceId={s.id} text={f} /></span>
                  </li>
                ))}
              </ul>
              <SmartLink href={b.ctaHref ?? s.url} className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-center block">
                {s.cta}
              </SmartLink>
            </div>
          ))}
        </div>
      )}
      {b.cloud && (
        <>
          <p className={`text-slate-600 dark:text-slate-300 leading-relaxed mb-6 max-w-4xl ${services.length ? 'mt-10' : ''}`}>
            <span className="font-semibold text-slate-800 dark:text-slate-100">Облачные тарифы.</span> {CLOUD_NOTE}
          </p>
          <div className="grid md:grid-cols-3 gap-5">
            {CLOUD_PLANS.map((p) => (
              <div key={p.id} className={`${CARD} flex flex-col ${p.featured ? 'border-2 border-blue-600 dark:border-blue-600' : ''}`}>
                <h3 className="text-lg font-bold mb-1">{p.name}</h3>
                <p className="text-sm text-slate-400 dark:text-slate-500 mb-3">{p.note}</p>
                <p className="text-3xl font-black mb-4">{p.price} <span className="text-base text-slate-400">{p.unit}</span></p>
                <ul className="space-y-2 mb-6 flex-1">
                  {p.items.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
                      <CheckCircle2 size={14} className="text-blue-500 mt-1 shrink-0" />{f}
                    </li>
                  ))}
                </ul>
                <SmartLink href={p.cta.href} external={p.cta.external} className={`w-full py-3 font-bold rounded-xl text-center block ${p.featured ? 'bg-blue-600 hover:bg-blue-700 text-white' : 'border border-slate-300 dark:border-slate-700'}`}>
                  {p.cta.text}
                </SmartLink>
              </div>
            ))}
          </div>
        </>
      )}
      {/* Вечные лицензии и партнёрство — своя форма (issue #1045). */}
      <CorporateOffer className="mt-10" />
    </>
  )
}

function Block({ b, slug }: { b: SectionBlock; slug: string }) {
  // Блок-«витрина» #1095 по макету — с заголовком по центру.
  const center = b.type === 'flow' || b.type === 'tech'
  const intro = b.intro && <p className={`text-slate-600 dark:text-slate-300 leading-relaxed mb-8 max-w-4xl ${center ? 'mx-auto text-center text-lg' : ''}`}>{b.intro}</p>
  let body: ReactNode = null
  switch (b.type) {
    case 'features':
      body = (
        <>
          <ul className={`grid gap-4 ${b.items.length === 2 ? 'md:grid-cols-2' : b.items.length === 4 ? 'md:grid-cols-2 lg:grid-cols-4' : 'md:grid-cols-2 lg:grid-cols-3'}`}>
            {b.items.map((it) => <li key={it.title}><ItemCard it={it} /></li>)}
          </ul>
          {b.note && <p className="mt-6 p-5 rounded-2xl bg-blue-600/5 border border-blue-500/10 text-slate-700 dark:text-slate-200 leading-relaxed">{b.note}</p>}
        </>
      )
      break
    case 'steps':
      body = (
        <>
          <ol className={`grid gap-4 ${b.steps.length === 4 ? 'md:grid-cols-2 lg:grid-cols-4' : 'md:grid-cols-3'}`}>
            {b.steps.map((s, i) => (
              <li key={s.title} className={CARD}>
                <span className="block text-3xl font-black text-blue-500/30 mb-2">{String(i + 1).padStart(2, '0')}</span>
                <p className="font-bold text-slate-800 dark:text-slate-100 mb-2">{s.title}</p>
                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">{s.text}</p>
              </li>
            ))}
          </ol>
          {b.result && <p className="mt-6 p-5 rounded-2xl bg-blue-600/5 border border-blue-500/10 text-slate-700 dark:text-slate-200 leading-relaxed">{b.result}</p>}
        </>
      )
      break
    case 'flow':
      body = <Flow b={b} />
      break
    case 'tiles':
      body = <Tiles b={b} />
      break
    case 'tech':
      body = <Tech b={b} />
      break
    case 'cases':
      body = <CasesSlider cases={b.cases} />
      break
    case 'industries':
      body = (
        <>
          <ul className="flex flex-wrap gap-2 mb-8">
            {b.tags.map((t) => <li key={t} className="px-3 py-1.5 rounded-full border border-slate-200 dark:border-slate-800 text-sm text-slate-600 dark:text-slate-300">{t}</li>)}
          </ul>
          <ul className="grid md:grid-cols-2 gap-4">
            {b.items.map((it) => <li key={it.title}><ItemCard it={it} /></li>)}
          </ul>
        </>
      )
      break
    case 'usecases':
      body = (
        <ul className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {USE_CASES.map((u) => (
            <li key={u.slug}>
              <ItemCard it={{ title: u.badge.replace(/ на Интеграме$/, ''), text: u.example, href: `/${u.slug}.html` }} />
            </li>
          ))}
        </ul>
      )
      break
    case 'pricing':
      body = <Pricing b={b} />
      break
    case 'form':
      body = (
        <div className="grid lg:grid-cols-[1fr_1.4fr] gap-8 items-start">
          <div className="space-y-4">
            <a href={CONTACTS.telegram.href} className="flex items-center gap-3 font-bold text-slate-700 dark:text-slate-200 hover:text-blue-500">
              <MessageSquare size={20} className="text-blue-500" /> Telegram {CONTACTS.telegram.label}
            </a>
            <a href={CONTACTS.email.href} className="flex items-center gap-3 font-bold text-slate-700 dark:text-slate-200 hover:text-blue-500">
              <Mail size={20} className="text-blue-500" /> {CONTACTS.email.label}
            </a>
          </div>
          <LeadForm source={slug} />
        </div>
      )
      break
    case 'links':
      body = (
        <ul className="grid md:grid-cols-2 gap-4">
          {b.links.map((l) => <li key={l.href}><LinkCard l={l} /></li>)}
        </ul>
      )
      break
  }
  return (
    <section id={b.id} className="scroll-mt-24 py-10">
      <h2 className={`text-2xl md:text-3xl font-bold mb-4 ${center ? 'text-center' : ''}`}>{b.h2}</h2>
      {intro}
      {body}
      <More more={b.more} />
    </section>
  )
}

/**
 * Страница одного из трёх основных разделов сайта (issues #823, #827) — из
 * src/data/siteSections.mjs. Тот же источник читает
 * scripts/prerender-site-sections.mjs, поэтому сырой HTML (его видит реклама и
 * Яндекс) совпадает с отрендеренным DOM.
 */
export default function SiteSection({ slug }: { slug: string }) {
  const page = siteSectionBySlug(slug)

  useEffect(() => {
    if (!page) return
    const canonical = `${SITE}/${page.slug}.html`
    document.title = page.seoTitle
    setMetaTag('meta[name="description"]', 'name', 'description', page.metaDescription)
    setMetaTag('meta[property="og:type"]', 'property', 'og:type', 'website')
    setMetaTag('meta[property="og:title"]', 'property', 'og:title', page.ogTitle)
    setMetaTag('meta[property="og:description"]', 'property', 'og:description', page.ogDescription)
    setMetaTag('meta[property="og:url"]', 'property', 'og:url', canonical)
    setCanonical(canonical)
    // Параметр визита: визиты и лиды режутся по разделам без отдельных целей (#825).
    visitParams({ section: page.slug })
  }, [page])

  if (!page) return <NotFound />

  const others = SITE_SECTIONS.filter((s) => s.slug !== page.slug)
  const hasForm = page.blocks.some((b) => b.type === 'form')

  return (
    <div className="overflow-hidden">
      <section className="pt-32 pb-6 lg:pt-40">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Интеграм', to: '/' }, { name: page.navName, to: `/${page.slug}.html` }]} />
          <p className="uppercase tracking-widest text-xs font-bold text-blue-500 mb-3">{page.badge}</p>
          <h1 className="text-3xl md:text-4xl lg:text-5xl font-bold tracking-tight mb-6">
            {page.h1} <span className="text-blue-600 dark:text-blue-400">{page.h1accent}</span>
          </h1>
          <p className="text-lg text-slate-500 dark:text-slate-400 leading-relaxed max-w-4xl">{page.lead}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Cta cta={page.cta} primary onClick={() => trackSectionCta(page.slug, page.cta, 'top')} />
            <Cta cta={page.cta2} />
            {page.cta3 && <Cta cta={page.cta3} />}
          </div>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        {page.blocks.map((b) => <Block key={b.id} b={b} slug={page.slug} />)}

        <section id="faq" className="scroll-mt-24 py-10">
          <h2 className={`text-2xl md:text-3xl font-bold ${page.faqLead ? 'mb-2' : 'mb-6'}`}>Частые вопросы</h2>
          {page.faqLead && <p className="text-slate-600 dark:text-slate-300 mb-6">{page.faqLead}</p>}
          <Faq items={page.faq} />
        </section>

        {/* Форма уже стоит на странице — нижний призыв не дублирует её. */}
        {!hasForm && (
          <section className="my-12 p-8 rounded-3xl bg-blue-600 text-white">
            <h2 className="text-2xl md:text-3xl font-bold mb-3">{page.cta.text}</h2>
            <p className="text-blue-100 leading-relaxed mb-6 max-w-3xl">{page.ogDescription}</p>
            <SmartLink href={page.cta.href} external={page.cta.external} onClick={() => trackSectionCta(page.slug, page.cta, 'bottom')} className="px-6 py-3 bg-white text-blue-700 font-bold rounded-xl inline-flex items-center gap-2">
              {page.cta.text} {page.cta.external ? <ExternalLink size={16} /> : <ArrowRight size={16} />}
            </SmartLink>
          </section>
        )}

        <nav className="py-12" aria-label="Другие разделы">
          <h2 className="text-xl font-bold mb-4">Другие разделы сайта</h2>
          <ul className="grid sm:grid-cols-2 gap-4">
            {others.map((s) => {
              const to = sectionHref(s)
              const cls = 'block p-5 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-blue-500/40 transition-colors'
              const inner = (
                <>
                  <span className="block font-bold text-slate-800 dark:text-slate-100 mb-1">{s.choice}</span>
                  <span className="block text-sm text-slate-500 dark:text-slate-400">{s.choiceNote}</span>
                </>
              )
              return (
                <li key={s.slug}>
                  {to.external
                    ? <a href={to.href} target={to.target} rel="noopener" className={cls}>{inner}</a>
                    : <Link to={to.href} className={cls}>{inner}</Link>}
                </li>
              )
            })}
          </ul>
        </nav>
      </div>
    </div>
  )
}
