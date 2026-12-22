import { B24 } from '../data/b24'
import { reachGoal } from '../lib/metrika'

export default function BitrixPartners() {
  return (
    <div className="text-slate-900 dark:text-white">
      <section className="bg-gradient-to-b from-blue-50 dark:from-slate-900 px-5 pt-28 sm:pt-36 pb-14">
        <div className="mx-auto max-w-6xl grid lg:grid-cols-[3fr_2fr] gap-10 items-center">
          <div>
            <p className="font-bold text-blue-700 dark:text-blue-300">Интеграторам Битрикс24</p>
            <h1 className="mt-4 text-4xl sm:text-5xl font-extrabold tracking-tight">{B24.h1}</h1>
            <p className="mt-6 text-lg leading-relaxed">{B24.intro}</p>
            <div className="mt-7 flex flex-wrap items-center gap-5 font-semibold">
              <a href="#zayavka" className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-3 rounded-xl">Обсудить проект</a>
              <a href="/bitrix24-demo/" target="_blank" rel="noopener" className="underline underline-offset-4"
                onClick={() => reachGoal('b24_partner_interest', { action: 'demo' })}>Открыть демо ↗</a>
            </div>
          </div>
          <aside className="rounded-3xl bg-slate-950 p-7 sm:p-10 text-white">
            <h2 className="text-xl font-semibold">Ваша комиссия</h2>
            {B24.terms.map(([rate, text]) => (
              <div key={rate} className="mt-5 pt-5 border-t border-slate-700">
                <strong className="text-4xl text-sky-300">{rate}</strong>
                <p className="mt-2">{text}</p>
              </div>
            ))}
            <a href="#economics" className="inline-block mt-6 underline underline-offset-4"
              onClick={() => reachGoal('b24_partner_interest', { action: 'terms' })}>Посмотреть расчёт ↓</a>
          </aside>
        </div>
      </section>
      <div className="mx-auto max-w-3xl px-5 leading-relaxed space-y-14">
        <section id="economics" className="scroll-mt-24">
          <h2 className="font-bold text-3xl">Сколько вы заработаете на проекте</h2>
          <p className="mt-4">{B24.example}</p>
          <p className="mt-4">{B24.compare}</p>
        </section>
        <section id="case" className="scroll-mt-24">
          <h2 className="font-bold text-3xl">От сделки до сервисного обращения</h2>
          <p className="mt-4">Представьте завод, где дилер принимает заказ, производство собирает изделие, а сервис ведёт историю ремонта. Дилеру нужен статус только своих заказов. Сервису нужны все обращения по серийному номеру.</p>
          <p className="mt-4">Начните с тестовых данных в демо. Покажите воронку и карточку сделки. Связи с изделиями и доступ дилеров оцените отдельно. Перед переносом в базу проверьте состав доступных записей и согласуйте с клиентом доработки.</p>
          <div className="mt-5 flex flex-wrap gap-5 text-blue-700 dark:text-blue-300 underline">
            <a href="/bitrix24/tipovoe-tz.html">Изучить пример ТЗ</a>
            <a href="/bitrix24/pochemu-nelzya.html">Сравнить облако и коробку Битрикс24</a>
          </div>
        </section>
        <section id="faq" className="scroll-mt-24">
          <h2 className="font-bold text-3xl mb-5">Когда можно остаться на Битрикс24</h2>
          {B24.faq.map(([question, answer]) => (
            <details key={question} className="border-b border-slate-300 py-4">
              <summary className="cursor-pointer font-semibold text-lg">{question}</summary>
              <p className="mt-3">{answer}</p>
            </details>
          ))}
        </section>
      </div>
    </div>
  )
}
