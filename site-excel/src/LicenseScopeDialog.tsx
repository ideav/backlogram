import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Layers, Server, X } from 'lucide-react'
// Текст «что покрывает одна лицензия» — общий с ideav.ru (src/data/services.mjs):
// правится в одном месте, окно на excel-to-app.ru повторяет окно /uslugi.html.
import { LICENSE_SCOPE as L } from '../../src/data/services.mjs'

const ICONS = [Server, Layers]

/**
 * Пункт карточки локальной лицензии: фраза «одну установку» — пунктирная
 * ссылка, по ней открывается окно с описанием установки (ideav/backlogram#1073).
 */
export function LicenseScopeText({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const at = text.indexOf(L.phrase)
  if (at < 0) return <span>{text}</span>
  return (
    <span>
      {text.slice(0, at)}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="inline p-0 bg-transparent border-0 text-indigo-600 underline decoration-dotted decoration-1 underline-offset-4 hover:decoration-solid cursor-pointer"
      >
        {L.phrase}
      </button>
      {text.slice(at + L.phrase.length)}
      {/* Окно — порталом в body: у карточки тарифа hover:-translate-y-1, а
          transform делает предка точкой отсчёта для position: fixed, и окно
          сжималось до размеров карточки, пока курсор над ней (#1082). */}
      {open && createPortal(<LicenseScopeDialog onClose={() => setOpen(false)} />, document.body)}
    </span>
  )
}

function LicenseScopeDialog({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={L.title}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="relative w-full max-w-3xl bg-white rounded-3xl shadow-2xl p-5 sm:p-8 my-auto text-left">
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть"
          className="absolute top-4 right-4 p-2 rounded-full text-slate-500 hover:bg-slate-100"
        >
          <X size={20} />
        </button>
        <h2 className="text-xl md:text-2xl font-bold mb-2 pr-10 text-slate-900">{L.title}</h2>
        <p className="text-sm text-slate-600 leading-relaxed mb-6">{L.lead}</p>

        <div className="grid md:grid-cols-2 gap-4 mb-6">
          {L.variants.map((v, i) => {
            const Icon = ICONS[i] ?? Server
            return (
              <div key={v.name} className="rounded-2xl border border-slate-200 p-5 flex flex-col">
                <h3 className="font-bold text-lg mb-3 flex items-center gap-2 text-slate-900">
                  <Icon size={20} className="text-indigo-600 shrink-0" />
                  {v.name}
                </h3>
                <ul className="space-y-2 mb-4 flex-1 list-disc pl-5 marker:text-indigo-500">
                  {v.points.map((p) => (
                    <li key={p} className="text-sm text-slate-600 leading-relaxed">{p}</li>
                  ))}
                </ul>
                <p className="text-sm font-medium text-indigo-700 bg-indigo-50 rounded-xl px-3 py-2">{v.fit}</p>
              </div>
            )
          })}
        </div>

        <div className="rounded-2xl border border-slate-200 p-5 mb-6">
          <h3 className="font-bold mb-2 text-slate-900">Серверы сред кроме прод — до {L.environments.max}</h3>
          <p className="text-sm text-slate-600 leading-relaxed">{L.environments.text}</p>
        </div>

        <h3 className="font-bold mb-3 text-slate-900">Частые вопросы</h3>
        <dl className="space-y-3">
          {L.faq.map((f) => (
            <div key={f.q}>
              <dt className="text-sm font-semibold text-slate-800">{f.q}</dt>
              <dd className="text-sm text-slate-600 leading-relaxed">{f.a}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}
