import React from 'react'
import { Building2, CheckCircle2, ArrowRight, X } from 'lucide-react'
import LeadForm from './LeadForm'
import { CORPORATE_OFFER as O } from '../data/services'

/**
 * Плашка «Корпоративным клиентам и партнёрам» + отдельная форма в окне (issue #1045).
 *
 * Стоит под ценами на /uslugi.html и в блоках цен разделов. Форма — та же
 * LeadForm (капча, вложения), но со своим источником `corporate`: сервер шлёт
 * заявку в Telegram и письмом на почту. Якорь `#corporate` открывает окно
 * сразу — на него ведёт кнопка с integram.io/#tariffs.
 */
export default function CorporateOffer({ className = '', anchor = false }: { className?: string; anchor?: boolean }) {
  const [open, setOpen] = React.useState(false)
  // На /uslugi.html плашка — раздел страницы (h2), в блоке цен раздела — подраздел (h3).
  const Heading = anchor ? 'h2' : 'h3'

  React.useEffect(() => {
    if (!anchor) return
    const check = () => { if (window.location.hash === `#${O.id}`) setOpen(true) }
    check()
    window.addEventListener('hashchange', check)
    return () => window.removeEventListener('hashchange', check)
  }, [anchor])

  React.useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open])

  return (
    <>
      <div
        id={anchor ? O.id : undefined}
        className={`scroll-mt-24 rounded-3xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center gap-6 ${className}`}
      >
        <div className="flex-1">
          <Heading className="text-xl md:text-2xl font-bold mb-2 flex items-center gap-3">
            <Building2 size={24} className="text-blue-600 shrink-0" />
            {O.title}
          </Heading>
          <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed mb-4">{O.lead}</p>
          <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-2">
            {O.features.map((f) => (
              <li key={f} className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
                <CheckCircle2 size={14} className="text-blue-500 mt-1 shrink-0" />{f}
              </li>
            ))}
          </ul>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="shrink-0 px-6 py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg shadow-blue-600/20 transition-all inline-flex items-center justify-center gap-2 group"
        >
          {O.cta}
          <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
        </button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-start sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={O.formTitle}
          onClick={(e) => { if (e.target === e.currentTarget) setOpen(false) }}
        >
          <div className="relative w-full max-w-2xl bg-white dark:bg-slate-950 rounded-3xl shadow-2xl p-4 sm:p-6 my-auto">
            <button
              type="button"
              aria-label="Закрыть"
              onClick={() => setOpen(false)}
              className="absolute top-3 right-3 p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X size={20} />
            </button>
            <h2 className="text-xl font-bold mb-1 pr-10">{O.formTitle}</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">{O.lead}</p>
            <LeadForm
              source={O.source}
              serverSource={O.source}
              submitLabel={O.submit}
              taskPlaceholder={O.taskPlaceholder}
              successText={O.success}
            />
          </div>
        </div>
      )}
    </>
  )
}
