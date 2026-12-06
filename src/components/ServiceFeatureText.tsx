import React from 'react'
import { createPortal } from 'react-dom'
import { Server, Layers, X } from 'lucide-react'
import { LICENSE_SCOPE as L } from '../data/services'

/**
 * Текст пункта карточки услуги. В карточке локальной лицензии фраза
 * «одну установку» — пунктирная ссылка: по ней открывается окно, где расписано,
 * что покрывает одна лицензия (сервер или проект, ideav/python2node#1560).
 */
export default function ServiceFeatureText({ serviceId, text }: { serviceId: string; text: string }) {
  const [open, setOpen] = React.useState(false)
  const at = serviceId === L.serviceId ? text.indexOf(L.phrase) : -1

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

  if (at < 0) return <>{text}</>

  return (
    <>
      <span>
        {text.slice(0, at)}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className="inline p-0 bg-transparent border-0 text-blue-600 dark:text-blue-400 underline decoration-dotted decoration-1 underline-offset-4 hover:decoration-solid cursor-pointer"
        >
          {L.phrase}
        </button>
        {text.slice(at + L.phrase.length)}
      </span>
      {/* Порталом в body: transform у предка-карточки (hover-сдвиг) запер бы
          position: fixed внутри карточки (ideav/backlogram#1082). */}
      {open && createPortal(<LicenseScopeDialog onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

const ICONS = [Server, Layers]

function LicenseScopeDialog({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[100] flex items-start sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={L.title}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="relative w-full max-w-3xl bg-white dark:bg-slate-950 rounded-3xl shadow-2xl p-5 sm:p-8 my-auto text-left">
        <button
          type="button"
          aria-label="Закрыть"
          onClick={onClose}
          className="absolute top-3 right-3 p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <X size={20} />
        </button>
        <h2 className="text-xl md:text-2xl font-bold mb-2 pr-10 text-slate-900 dark:text-white">{L.title}</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-6">{L.lead}</p>

        <div className="grid md:grid-cols-2 gap-4 mb-6">
          {L.variants.map((v, i) => {
            const Icon = ICONS[i] ?? Server
            return (
              <div key={v.name} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col">
                <h3 className="font-bold text-lg mb-3 flex items-center gap-2 text-slate-900 dark:text-white">
                  <Icon size={20} className="text-blue-600 shrink-0" />
                  {v.name}
                </h3>
                <ul className="space-y-2 mb-4 flex-1 list-disc pl-5 marker:text-blue-500">
                  {v.points.map((p) => (
                    <li key={p} className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{p}</li>
                  ))}
                </ul>
                <p className="text-sm font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 rounded-xl px-3 py-2">{v.fit}</p>
              </div>
            )
          })}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-5 mb-6">
          <h3 className="font-bold mb-2 text-slate-900 dark:text-white">Серверы сред кроме прод — до {L.environments.max}</h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{L.environments.text}</p>
        </div>

        <h3 className="font-bold mb-3 text-slate-900 dark:text-white">Частые вопросы</h3>
        <dl className="space-y-3">
          {L.faq.map((f) => (
            <div key={f.q}>
              <dt className="text-sm font-semibold text-slate-800 dark:text-slate-100">{f.q}</dt>
              <dd className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{f.a}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}
