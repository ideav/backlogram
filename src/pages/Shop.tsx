import { useEffect, useState } from 'react'
import { LampDesk, Minus, Plus, Store } from 'lucide-react'
import LeadForm from '../components/LeadForm'
import { shop } from '../data/shop.mjs'
import { pushLedger } from '../lib/ledger'

function StockDemo() {
  const [count, setCount] = useState(2)
  const [ordered, setOrdered] = useState(false)
  const stock = 5
  return (
    <section aria-label="Пример заказа" className="min-w-0 rounded-3xl bg-white p-5 sm:p-8 text-slate-900 shadow-xl shadow-blue-900/10 border border-blue-100">
      <div className="flex items-center gap-2 font-bold"><Store aria-hidden="true" /> Пример магазина</div>
      <div className="my-6 flex gap-4 items-center">
        <div className="rounded-2xl bg-amber-100 text-amber-900 p-4"><LampDesk size={48} aria-hidden="true" /></div>
        <div><h2 className="text-xl font-bold">Лампа «Луч»</h2><p>1 200 ₽ за штуку</p></div>
      </div>
      <div className="flex items-center justify-between gap-2 border-y py-4">
        Количество
        <div className="flex items-center gap-4">
          <button aria-label="Уменьшить количество" disabled={ordered || count === 1} onClick={() => setCount(count - 1)} className="p-3 rounded-full bg-slate-100 disabled:opacity-40"><Minus size={18} /></button>
          {count}
          <button aria-label="Увеличить количество" disabled={ordered || count === stock} onClick={() => setCount(count + 1)} className="p-3 rounded-full bg-slate-100 disabled:opacity-40"><Plus size={18} /></button>
        </div>
      </div>
      <div aria-live="polite" className="my-5">
        <p className="flex justify-between font-bold text-xl">Итого <span>{(count * 1200).toLocaleString('ru-RU')} ₽</span></p>
        <p className="mt-4">{ordered ? 'Заказ принят. На складе' : 'Сейчас на складе'} {ordered ? stock - count : stock} шт.</p>
        <div className="flex gap-1 mt-2" aria-hidden="true">{Array.from({ length: stock }, (_, i) =>
          <div key={i} className={'h-2 rounded-full flex-1 ' + (ordered && i >= stock - count ? 'bg-slate-200' : 'bg-emerald-500')} />)}</div>
      </div>
      <button onClick={() => setOrdered(!ordered)} className="bg-slate-900 text-white w-full py-3 rounded-xl font-bold">
        {ordered ? 'Отменить заказ' : 'Создать пробный заказ'}
      </button>
      <p className="text-sm text-slate-600 mt-3">Это пример. Данные остаются в браузере.</p>
    </section>
  )
}

export default function Shop() {
  useEffect(() => {
    document.title = shop.title
    document.querySelector('meta[name="description"]')?.setAttribute('content', shop.lead)
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]') ?? document.createElement('link')
    canonical.rel = 'canonical'
    canonical.href = 'https://ideav.ru/internet-magazin.html'
    if (!canonical.isConnected) document.head.appendChild(canonical)
  }, [])
  return (
    <div className="home-scene min-h-screen text-slate-900 dark:text-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 pt-28 lg:pt-36 pb-20">
        <div className="grid lg:grid-cols-2 items-center gap-10 lg:gap-16">
          <div className="min-w-0">
            <p className="font-bold text-blue-600 dark:text-blue-400 uppercase tracking-widest text-sm">Интеграм · Пилот</p>
            <h1 className="mt-4 text-4xl sm:text-6xl font-extrabold tracking-tight">{shop.heading}</h1>
            <p className="my-6 text-xl leading-relaxed">{shop.lead}</p>
            <p className="text-3xl font-bold">{shop.price}</p>
            <a href="#cta" className="inline-block mt-6 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold px-6 py-3">Обсудить запуск</a>
          </div>
          <StockDemo />
        </div>
        <div className="mt-16 grid lg:grid-cols-2 gap-10 lg:gap-16 items-start">
          <section>
            <h2 className="text-3xl font-bold">Тариф и перенос сайта</h2>
            {shop.plans.map(([name, detail], i) => <div key={name} className="my-6">
              <h3 className="font-bold text-xl">{name} — {i ? 'по смете' : shop.price}</h3>
              <p className="mt-2 leading-relaxed">{detail}</p>
            </div>)}
            <p className="border-l-4 border-blue-500 pl-4">{shop.limits}</p>
            <p className="mt-4 text-blue-600 underline"><a href="/internet-magazin/perenos.html">Как перенести товары и страницы из 1С-Битрикс</a></p>
          </section>
          <section id="cta" className="min-w-0 scroll-mt-24 p-4 sm:p-8 bg-white dark:bg-slate-900 rounded-3xl shadow-xl">
            <h2 className="text-2xl font-bold">Обсудить запуск</h2>
            <p className="mt-2 mb-6">{shop.prompt}</p>
            <LeadForm source="shop" serverSource="Интернет-магазин"
              onSent={lead => pushLedger('shop', lead)}
              taskPlaceholder="Например, продаём светильники. Нужно перенести 150 товаров."
              submitLabel="Отправить заявку" successText="Заявка отправлена! Свяжемся с вами, чтобы обсудить магазин." />
          </section>
        </div>
      </div>
    </div>
  )
}
