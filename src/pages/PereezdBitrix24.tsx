import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowRight, CheckCircle2, ExternalLink, PlugZap, ShieldCheck } from 'lucide-react'
import LeadForm from '../components/LeadForm'
import { reachGoal } from '../lib/metrika'
import { pushLedger, type LeadInfo } from '../lib/ledger'
import { LOSS_EMAIL, LOSS_PHONE } from '../data/lossLandings'
import {
  B24_PRICES_DATE, B24_PRICES_URL, COMPLAINTS, COMPLAINT_SOURCES, FAQ, INCLUDED, MODULES, MODULES_PRICE_NOTE,
  PEREZD_DEMO_URL, PEREZD_PATH, PEREZD_RELATED, PEREZD_SEO, PEREZD_SITE, PEREZD_SOURCE, PEREZD_TIERS, PEREZD_TIERS_NOTE,
} from '../data/pereezd'
import {
  CONNECTOR_PRICE, MESSENGER_MODULE_PRICE, PLANS, YEAR_DISCOUNT, computePereezd, defaultInput, formatRub, num,
  planById, summaryText, timesLabel,
} from '../lib/pereezdCalc'
import type { PereezdInput } from '../lib/pereezdCalc'

/**
 * Лендинг «Переезд с Битрикс24» (ideav/crm#5944, эпик #5942): калькулятор полной стоимости владения,
 * тарифы «Переезд», жалобы на Б24 с источниками, FAQ, заявка (#zayavka) и ссылка на демо миграции.
 * Тексты — в src/data/pereezd.mjs (их же берёт пререндер), арифметика — в src/lib/pereezdCalc.mjs.
 */

const SECTION = 'py-14 border-b border-slate-200 dark:border-slate-900'
const WRAP = 'max-w-5xl mx-auto px-4 sm:px-6 lg:px-8'
const H2 = 'text-2xl md:text-3xl font-bold mb-8'
const CARD = 'p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shadow-sm dark:shadow-none'
const BTN = 'inline-flex items-center justify-center gap-2 px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg shadow-blue-600/20 transition-all'
const BTN2 = 'inline-flex items-center justify-center gap-2 px-6 py-3 border border-blue-500/40 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 font-bold rounded-xl transition-all'
const INPUT = 'w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 outline-none focus:border-blue-500'
const LABEL = 'block text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5'
const HINT = 'mt-1 text-xs text-slate-500 dark:text-slate-400 leading-snug'

function setMeta(selector: string, attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

// Картинка hero (crm#5950): экран CRM Интеграма в рамке окна, слева в него «въезжают» данные из Битрикс24.
// Скриншот — обрезка public/uc-crm.png; карточки — HTML, чтобы работали тёмная тема и типографика.
const MOVED = ['Клиенты и компании', 'Сделки и воронки', 'История и задачи']

function HeroArt() {
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.15 }}
      className="relative mx-auto w-full max-w-xl lg:max-w-none pl-6 sm:pl-10 pb-8" aria-hidden="true">
      <div className="absolute -inset-6 -z-10 rounded-[3rem] bg-gradient-to-br from-blue-500/20 via-indigo-500/10 to-sky-400/20 blur-2xl" />
      <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white shadow-2xl shadow-blue-900/15 lg:[transform:perspective(1600px)_rotateY(-8deg)_rotateX(3deg)]">
        <div className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
          <span className="w-2.5 h-2.5 rounded-full bg-red-400" />
          <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
          <span className="ml-3 flex-1 truncate rounded-md bg-white dark:bg-slate-950 px-2 py-0.5 text-[11px] text-slate-400">ideav.ru/ваша-crm</span>
        </div>
        <img src="/pereezd-hero.webp" width={1000} height={678} alt="" loading="eager" decoding="async" className="block w-full h-auto" />
      </div>

      <div className="absolute left-0 top-8 sm:top-10 w-48 sm:w-56 p-3 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur shadow-xl">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Из Битрикс24</p>
        <ul className="space-y-1.5">
          {MOVED.map((m) => (
            <li key={m} className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
              <CheckCircle2 size={16} className="shrink-0 text-emerald-500" />{m}
            </li>
          ))}
        </ul>
        <div className="mt-3 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <motion.div initial={{ width: '8%' }} animate={{ width: '100%' }} transition={{ duration: 1.6, delay: 0.4, ease: 'easeOut' }}
            className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-500" />
        </div>
      </div>

      <div className="absolute right-2 sm:right-4 bottom-0 flex items-center gap-3 px-4 py-3 rounded-2xl bg-blue-600 text-white shadow-xl shadow-blue-600/30">
        <ArrowRight size={20} className="shrink-0" />
        <div>
          <p className="text-sm font-bold leading-tight">Перенос данных бесплатно</p>
          <p className="text-xs text-blue-100 leading-tight">ничего не выбрасываем</p>
        </div>
      </div>
    </motion.div>
  )
}

// Сегменты столбцов: Б24 — серые, Интеграм — синие; подписи строк даёт таблица рядом.
const SEG_B24 = ['#334155', '#475569', '#64748b', '#94a3b8', '#b6c2d1', '#cbd5e1']
const SEG_IG = ['#1e40af', '#1d4ed8', '#2563eb', '#60a5fa', '#93c5fd', '#bfdbfe']

function Chart({ b24, ig, max }: { b24: { label: string; value: number }[]; ig: { label: string; value: number }[]; max: number }) {
  const H = 220
  const barW = 90
  const scale = max > 0 ? (H - 20) / max : 0
  const col = (rows: { label: string; value: number }[], x: number, colors: string[]) => {
    let y = H
    return rows.map((r, i) => {
      const h = r.value * scale
      y -= h
      return h > 0 ? <rect key={i} x={x} y={y} width={barW} height={h} fill={colors[i]}><title>{`${r.label}: ${formatRub(r.value)}/мес`}</title></rect> : null
    })
  }
  const total = (rows: { value: number }[]) => rows.reduce((a, r) => a + r.value, 0)
  return (
    <svg viewBox={`0 0 340 ${H + 40}`} role="img" aria-label="Столбчатая диаграмма: стоимость в месяц, Битрикс24 и Интеграм" className="w-full max-w-md mx-auto">
      <g transform="translate(0 20)">
        {col(b24, 40, SEG_B24)}
        {col(ig, 200, SEG_IG)}
        <line x1="20" x2="320" y1={H} y2={H} stroke="#94a3b8" strokeWidth="1" />
        <text x={85} y={H + 18} textAnchor="middle" fontSize="12" fill="currentColor">Битрикс24</text>
        <text x={245} y={H + 18} textAnchor="middle" fontSize="12" fill="currentColor">Интеграм</text>
        <text x={85} y={H - total(b24) * scale - 6} textAnchor="middle" fontSize="12" fontWeight="700" fill="currentColor">{formatRub(total(b24))}</text>
        <text x={245} y={H - total(ig) * scale - 6} textAnchor="middle" fontSize="12" fontWeight="700" fill="currentColor">{formatRub(total(ig))}</text>
      </g>
    </svg>
  )
}

export default function PereezdBitrix24() {
  useEffect(() => {
    document.title = PEREZD_SEO.title
    setMeta('meta[name="description"]', 'name', 'description', PEREZD_SEO.description)
    setMeta('meta[property="og:title"]', 'property', 'og:title', PEREZD_SEO.title)
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!link) {
      link = document.createElement('link')
      link.setAttribute('rel', 'canonical')
      document.head.appendChild(link)
    }
    link.setAttribute('href', `${PEREZD_SITE}${PEREZD_PATH}`)
  }, [])

  const [input, setInput] = useState<PereezdInput>(() => defaultInput('standard'))
  const [prefill, setPrefill] = useState<{ text: string; nonce: number }>({ text: '', nonce: 0 })
  const calcSent = useRef(false)
  const [openFaq, setOpenFaq] = useState<number | null>(null)
  const r = useMemo(() => computePereezd(input), [input])

  const change = (patch: Partial<PereezdInput>) => {
    if (!calcSent.current) {
      calcSent.current = true
      reachGoal('pereezd_calc', { plan: String(patch.plan ?? input.plan) })
    }
    setInput((v) => ({ ...v, ...patch }))
  }
  const onPlan = (id: string) => change({ plan: id, market: planById(id).market })

  const onGetCalc = () => {
    setPrefill((p) => ({ text: summaryText(input, r), nonce: p.nonce + 1 }))
    document.getElementById('zayavka')?.scrollIntoView({ behavior: 'smooth' })
  }
  const onLead = (lead: LeadInfo) => {
    reachGoal('pereezd_lead', { source: PEREZD_SOURCE })
    pushLedger('pereezd-b24', lead)
  }
  const onDemo = () => reachGoal('pereezd_demo_open')

  const max = Math.max(r.b24Total, r.igTotal)
  const saves = r.saveMonth > 0

  return (
    <div className="overflow-hidden">
      <section className="pt-28 pb-12 lg:pt-36 lg:pb-14 border-b border-slate-200 dark:border-slate-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 grid gap-12 lg:gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] items-center">
        <div>
          <p className="text-sm font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 mb-3">{PEREZD_SEO.kicker}</p>
          <motion.h1 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}
            className="text-3xl md:text-4xl lg:text-5xl font-bold tracking-tight mb-5">
            {PEREZD_SEO.h1}
          </motion.h1>
          <p className="text-lg text-slate-600 dark:text-slate-300 leading-relaxed mb-5 max-w-3xl">{PEREZD_SEO.lead}</p>
          <p className="text-xl font-bold mb-1">{PEREZD_SEO.motto}<sup>*</sup></p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-8 max-w-3xl">{PEREZD_SEO.mottoNote}</p>
          <div className="flex flex-wrap gap-3">
            <a href="#kalkulyator" className={BTN}>Посчитать экономию <ArrowRight size={18} /></a>
            <a href={PEREZD_DEMO_URL} onClick={onDemo} className={BTN2}>Посмотреть на своих данных</a>
          </div>
        </div>
        <HeroArt />
        </div>
      </section>

      <section id="kalkulyator" className={`${SECTION} scroll-mt-24 bg-slate-50/60 dark:bg-slate-900/30`}>
        <div className={WRAP}>
          <h2 className={H2}>Калькулятор: сколько вы платите и сколько заплатите</h2>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className={`${CARD} space-y-4`}>
              <div>
                <label className={LABEL} htmlFor="pc-plan">Тариф Битрикс24</label>
                <select id="pc-plan" className={INPUT} value={input.plan} onChange={(e) => onPlan(e.target.value)}>
                  {PLANS.map((p) => <option key={p.id} value={p.id}>{p.b24}, до {p.users} польз. — {formatRub(p.b24Price)}/мес</option>)}
                </select>
              </div>
              <div>
                <span className={LABEL}>Оплата</span>
                <div className="flex gap-4">
                  <label className="flex items-center gap-2"><input type="radio" name="pc-pay" checked={!input.yearly} onChange={() => change({ yearly: false })} /> помесячно</label>
                  <label className="flex items-center gap-2"><input type="radio" name="pc-pay" checked={input.yearly} onChange={() => change({ yearly: true })} /> за год (−{YEAR_DISCOUNT * 100}%)</label>
                </div>
              </div>
              <div>
                <label className={LABEL} htmlFor="pc-market">Подписка «BitrixGPT + Маркетплейс», ₽/мес</label>
                <input id="pc-market" type="number" min={0} step={100} className={INPUT} value={input.market} onChange={(e) => change({ market: e.target.value })} />
              </div>
              <div>
                <label className={LABEL} htmlFor="pc-conn">Платных коннекторов мессенджеров (× {formatRub(CONNECTOR_PRICE)})</label>
                <input id="pc-conn" type="number" min={0} step={1} className={INPUT} value={input.connectors} onChange={(e) => change({ connectors: e.target.value })} />
              </div>
              <div>
                <label className={LABEL} htmlFor="pc-apps">Платные приложения Маркетплейса сверх подписки, ₽/мес</label>
                <input id="pc-apps" type="number" min={0} step={500} className={INPUT} value={input.apps} onChange={(e) => change({ apps: e.target.value })} />
              </div>
              <div>
                <label className={LABEL} htmlFor="pc-vibe">Вайбкод: вайбы и серверы приложений, ₽/мес</label>
                <input id="pc-vibe" type="number" min={0} step={500} className={INPUT} value={input.vibe} onChange={(e) => change({ vibe: e.target.value })} />
                <p className={HINT}>Оплачивается отдельно от подписки, по факту использования.</p>
              </div>
              <div>
                <label className={LABEL} htmlFor="pc-setup">Интегратор на настройку, ₽/мес</label>
                <input id="pc-setup" type="number" min={0} step={1000} className={INPUT} value={input.setup} onChange={(e) => change({ setup: e.target.value })} />
                <p className={HINT}>Новые поля и справочники, воронки и стадии, отчёты, права, роботы. В Интеграме это делает ваш администратор в интерфейсе, без программиста.</p>
              </div>
              <div>
                <label className={LABEL} htmlFor="pc-dev">Интегратор на программирование, ₽/мес</label>
                <input id="pc-dev" type="number" min={0} step={1000} className={INPUT} value={input.dev} onChange={(e) => change({ dev: e.target.value })} />
                <p className={HINT}>Интеграции с 1С, сайтом, телефонией, свой код. Эта часть остаётся и в Интеграме, в расчёте она одинаковая.</p>
              </div>
            </div>

            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className={CARD}>
                  <p className="text-sm font-bold mb-3">Битрикс24</p>
                  <table className="w-full text-sm"><tbody>
                    {r.b24Rows.map((x, i) => (
                      <tr key={x.id}><td className="py-1 pr-2"><span className="inline-block w-2.5 h-2.5 rounded-sm mr-2" style={{ background: SEG_B24[i] }} />{x.label}</td><td className="py-1 text-right whitespace-nowrap">{formatRub(x.value)}</td></tr>
                    ))}
                    <tr className="font-bold border-t border-slate-200 dark:border-slate-800"><td className="pt-2">Итого в месяц</td><td className="pt-2 text-right whitespace-nowrap">{formatRub(r.b24Total)}</td></tr>
                  </tbody></table>
                </div>
                <div className={CARD}>
                  <p className="text-sm font-bold mb-3">Интеграм, «{r.plan.move}»</p>
                  <table className="w-full text-sm"><tbody>
                    {r.igRows.map((x, i) => (
                      <tr key={x.id}><td className="py-1 pr-2"><span className="inline-block w-2.5 h-2.5 rounded-sm mr-2" style={{ background: SEG_IG[i] }} />{x.label}</td><td className="py-1 text-right whitespace-nowrap">{formatRub(x.value)}</td></tr>
                    ))}
                    <tr className="font-bold border-t border-slate-200 dark:border-slate-800"><td className="pt-2">Итого в месяц</td><td className="pt-2 text-right whitespace-nowrap">{formatRub(r.igTotal)}</td></tr>
                  </tbody></table>
                </div>
              </div>

              <div className={CARD} aria-live="polite">
                <p className="text-sm text-slate-500 dark:text-slate-400 mb-1">Экономия</p>
                <div className="grid gap-3 sm:grid-cols-3 mb-3">
                  <div><p className="text-xs text-slate-500">в месяц</p><p className="text-xl font-bold">{formatRub(r.saveMonth)}</p></div>
                  <div><p className="text-xs text-slate-500">за год</p><p className="text-xl font-bold">{formatRub(r.saveYear)}</p></div>
                  <div><p className="text-xs text-slate-500">за 3 года</p><p className="text-xl font-bold">{formatRub(r.save3y)}</p></div>
                </div>
                <p className="font-semibold text-blue-600 dark:text-blue-400">{saves ? `Полная стоимость: ${timesLabel(r.times)}` : timesLabel(r.times)}</p>
              </div>

              <div className={CARD}>
                <Chart b24={r.b24Rows} ig={r.igRows} max={max} />
              </div>
              <div className="flex flex-wrap gap-3">
                <button type="button" onClick={onGetCalc} className={BTN}>Получить расчёт <ArrowRight size={18} /></button>
              </div>
            </div>
          </div>

          <details className="mt-8 text-sm text-slate-600 dark:text-slate-300">
            <summary className="cursor-pointer font-semibold">Как считаем (формула открыта)</summary>
            <div className="mt-3 space-y-2 leading-relaxed">
              <p>Битрикс24 в месяц = тариф × k + подписка «BitrixGPT + Маркетплейс» + коннекторы × {formatRub(CONNECTOR_PRICE)} + платные приложения + вайбкод + интегратор (настройка + программирование).</p>
              <p>Интеграм в месяц = тариф «Переезд» × k + {formatRub(MESSENGER_MODULE_PRICE)} (если коннекторов больше нуля) + программирование. Подписки Маркетплейса нет.</p>
              <p>Почему настройка, приложения и вайбкод в Интеграме — 0: поля, справочники, стадии, отчёты, права, роботы, формы и шаблоны документов ваш администратор собирает в интерфейсе, это входит в тариф. Если приложение — интеграция с внешним сервисом, впишите его стоимость в «программирование»: эта часть в расчёте одинаковая.</p>
              <p>k = 1 при помесячной оплате и {1 - YEAR_DISCOUNT} при оплате за год. Скидка применяется только к тарифу. Экономия за год = разница × 12, за 3 года = разница × 36 при неизменных условиях.</p>
              <p>Цены Битрикс24 — по <a className="text-blue-600 dark:text-blue-400 underline" href={B24_PRICES_URL} target="_blank" rel="noopener noreferrer">bitrix24.ru/prices</a> на {B24_PRICES_DATE}, без НДС. Подписка «BitrixGPT + Маркетплейс» по умолчанию — по <a className="text-blue-600 dark:text-blue-400 underline" href="https://www.bitrix24.ru/prices/cloud_subscription.php" target="_blank" rel="noopener noreferrer">прайсу вендора</a> без акций, коннекторы — рыночная оценка; подставьте свои значения. Телефония в расчёт не входит. Голый тариф «Переезд» ниже тарифа Битрикс24 примерно на треть; в 2–3 раза разница выходит на полной стоимости владения, не у всех.</p>
            </div>
          </details>
        </div>
      </section>

      <section className={SECTION}>
        <div className={WRAP}>
          <h2 className={H2}>Что включено и что подключается</h2>
          <div className="grid gap-6 md:grid-cols-2">
            <div className={CARD}>
              <h3 className="font-bold mb-3">Включено в каждый тариф «Переезд»</h3>
              <ul className="space-y-2">
                {INCLUDED.map((x) => (
                  <li key={x} className="flex gap-2 items-start"><CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" /><span>{x}</span></li>
                ))}
              </ul>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-4">Перенос стандартных сущностей из Битрикс24 — бесплатно.</p>
            </div>
            <div className={CARD}>
              <h3 className="font-bold mb-3">Подключается модулями</h3>
              <table className="w-full text-sm"><tbody>
                {MODULES.map((m) => (
                  <tr key={m.name} className="border-b border-slate-100 dark:border-slate-900 last:border-0"><td className="py-2 pr-3 font-semibold align-top"><PlugZap size={14} className="inline mr-1.5 text-blue-600" />{m.name}</td><td className="py-2 text-slate-500 dark:text-slate-400">{m.note}</td></tr>
                ))}
              </tbody></table>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-4">{MODULES_PRICE_NOTE}</p>
            </div>
          </div>
        </div>
      </section>

      <section className={`${SECTION} bg-slate-50/60 dark:bg-slate-900/30`}>
        <div className={WRAP}>
          <h2 className={H2}>На что жалуются пользователи Битрикс24 и как это у нас</h2>
          <div className="grid gap-5 md:grid-cols-2">
            {COMPLAINTS.map((c) => (
              <div key={c.t} className={CARD}>
                <h3 className="font-bold mb-2">{c.t}</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed mb-3">{c.b}</p>
                <p className="text-sm leading-relaxed"><strong>У нас:</strong> {c.us}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-6">
            Источники:{' '}
            {COMPLAINT_SOURCES.map((s, i) => (
              <span key={s.href}>{i > 0 && ' · '}<a className="underline" href={s.href} target="_blank" rel="noopener noreferrer">{s.name}</a></span>
            ))}
            . Формулировки пересказаны, на других площадках есть и положительные отзывы.
          </p>
        </div>
      </section>

      <section className={SECTION}>
        <div className={WRAP}>
          <h2 className={H2}>Тарифы «Переезд»</h2>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {PEREZD_TIERS.map((t) => (
              <div key={t.name} className={CARD}>
                <h3 className="font-bold text-lg">{t.name}</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 mb-3">{t.users} пользователей</p>
                <p className="text-2xl font-bold">{formatRub(t.price)}<span className="text-sm font-normal text-slate-500"> /мес</span></p>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">Битрикс24 «{t.b24Name}»: <s>{formatRub(t.b24)}</s>/мес</p>
              </div>
            ))}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-5">{PEREZD_TIERS_NOTE} Цены Битрикс24 — по <a className="underline" href={B24_PRICES_URL} target="_blank" rel="noopener noreferrer">bitrix24.ru/prices</a> на {B24_PRICES_DATE}. Тариф фиксируется в договоре после заявки.</p>
        </div>
      </section>

      <section id="demo" className={`${SECTION} scroll-mt-24 bg-slate-50/60 dark:bg-slate-900/30`}>
        <div className={WRAP}>
          <h2 className={H2}>Посмотрите на своих данных</h2>
          <div className={`${CARD} flex flex-col md:flex-row gap-6 md:items-center`}>
            <ShieldCheck size={40} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="flex-1">
              <p className="text-slate-700 dark:text-slate-200 leading-relaxed mb-2">Демо подключается к вашему Битрикс24 по вебхуку и переносит данные прямо в браузере. Они не попадают на наш сервер: вы видите канбан, графики и сводную на своих сделках до всякого договора.</p>
              <p className="text-sm text-slate-500 dark:text-slate-400">Можно открыть и на демо-данных.</p>
            </div>
            <a href={PEREZD_DEMO_URL} onClick={onDemo} className={BTN}>Открыть демо <ExternalLink size={16} /></a>
          </div>
        </div>
      </section>

      <section className={SECTION}>
        <div className={WRAP}>
          <h2 className={H2}>Частые вопросы</h2>
          <div className="space-y-3">
            {FAQ.map((f, i) => (
              <details key={f.q} name="pz-faq" className={`${CARD} !p-4`} open={openFaq === i}
                onToggle={(e) => { const open = (e.currentTarget as HTMLDetailsElement).open; setOpenFaq((cur) => (open ? i : cur === i ? null : cur)) }}>
                <summary className="cursor-pointer font-semibold">{f.q}</summary>
                <p className="mt-3 text-slate-600 dark:text-slate-300 leading-relaxed">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section id="zayavka" className={`${SECTION} scroll-mt-24`}>
        <div className={WRAP}>
          <h2 className={`${H2} text-center`}>Оставьте заявку на переезд</h2>
          <div className="max-w-3xl mx-auto">
            <LeadForm source={PEREZD_SOURCE} onSent={onLead} prefill={prefill}
              taskPlaceholder="Расскажите, сколько у вас пользователей, какие модули нужны и что хотите улучшить. Если считали в калькуляторе, нажмите «Получить расчёт» выше — итог подставится сюда." />
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-4 text-center">
              <a href={LOSS_PHONE.href} className="hover:underline">{LOSS_PHONE.text}</a> · <a href={`mailto:${LOSS_EMAIL}`} className="hover:underline">{LOSS_EMAIL}</a>
            </p>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-3 text-center">
              Читайте также:{' '}
              {PEREZD_RELATED.map((l, i) => (<span key={l.href}>{i > 0 && ' · '}<a className="underline" href={l.href}>{l.name}</a></span>))}
            </p>
          </div>
        </div>
      </section>
    </div>
  )
}
