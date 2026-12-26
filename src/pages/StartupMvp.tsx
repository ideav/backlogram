import { useEffect } from 'react'
import { ArrowDown } from 'lucide-react'
import LeadForm from '../components/LeadForm'
import { pushLedger } from '../lib/ledger'
import { mvp } from '../data/mvp.mjs'

export default function StartupMvp() {
  useEffect(() => {
    document.title = mvp.title
    document.querySelector('meta[name="description"]')?.setAttribute('content', mvp.lead)
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]') ?? document.createElement('link')
    canonical.rel = 'canonical'
    canonical.href = 'https://ideav.ru/mvp.html'
    if (!canonical.isConnected) document.head.appendChild(canonical)
  }, [])

  return (
    <div className="home-scene min-h-screen text-slate-900 dark:text-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-8 pt-28 lg:pt-36 pb-20 grid lg:grid-cols-2 gap-10 lg:gap-16 items-start">
        <div className="min-w-0">
          <p className="font-bold text-blue-600 dark:text-blue-400 uppercase tracking-widest text-sm">Разработка для стартапов</p>
          <h1 className="mt-4 text-4xl sm:text-6xl xl:text-7xl font-extrabold tracking-tight">{mvp.heading}</h1>
          <p className="mt-6 text-xl leading-relaxed">{mvp.lead}</p>
          <p className="mt-6 text-3xl font-bold">{mvp.price}</p>
          <a href="#cta" className="lg:hidden inline-flex items-center gap-2 mt-5 rounded-xl bg-blue-600 text-white font-bold px-6 py-3">
            {mvp.formTitle} <ArrowDown size={18} aria-hidden="true" />
          </a>
          <h2 className="mt-10 text-2xl font-bold">Что входит в стоимость</h2>
          <ol className="mt-6 space-y-6">
            {mvp.steps.map(([name, detail], i) => (
              <li className="flex gap-4" key={name}>
                <span aria-hidden="true" className="text-blue-600 dark:text-blue-400 font-bold text-lg">0{i + 1}</span>
                <div>
                  <h3 className="text-lg font-bold">{name}</h3>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">{detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <section id="cta" className="min-w-0 scroll-mt-24">
          <div className="p-4 sm:p-8 bg-white dark:bg-slate-900 rounded-3xl shadow-xl shadow-blue-900/5 border border-blue-100 dark:border-slate-800">
            <h2 className="text-2xl font-bold">{mvp.formTitle}</h2>
            <p className="mt-2 mb-6 text-slate-600 dark:text-slate-300">{mvp.prompt}</p>
            <LeadForm source="startup-mvp" serverSource="MVP за 2 часа"
              onSent={lead => pushLedger('startup-mvp', lead)}
              taskPlaceholder="Для кого вы делаете приложение? Что человек сможет в нём сделать?"
              submitLabel="Записаться на интервью"
              successText="Заявка отправлена! Свяжемся с вами, чтобы согласовать время интервью." />
          </div>
          <p className="mt-8 pl-5 border-l-4 border-blue-500 text-slate-600 dark:text-slate-300">{mvp.example}</p>
        </section>
      </div>
    </div>
  )
}
