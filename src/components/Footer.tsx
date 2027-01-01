import { PRIVACY_OPERATOR } from '../data/privacy'
import { Link } from 'react-router-dom'
import { Send, Mail, Phone, ExternalLink } from 'lucide-react'
import { Logo } from './Logo'
import { footerNavGroups, externalLinkAttrs } from '../data/nav'
import type { NavLink } from '../data/nav'
import { visitParams } from '../lib/metrika'

const LINK_CLASS =
  'text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 text-sm transition-colors'

// Пункт подвала. Внутренние адреса — через Link (роутер, без перезагрузки),
// внешние — обычной <a> в новой вкладке. Сами ссылки лежат в src/data/nav.mjs:
// оттуда их же берёт статический блок навигации в сыром HTML (issue #627, п. 3).
// Клик пишется в параметры визита {footer_click: {группа: пункт}} — по ним
// подвал можно будет сокращать по данным (issue #820).
function FooterLink({ link, group }: { link: NavLink; group: string }) {
  const track = () => visitParams({ footer_click: { [group]: link.name } })
  const icon = link.icon === 'external' ? <ExternalLink size={12} /> : null
  if (link.external) {
    return (
      <a
        href={link.href}
        onClick={track}
        {...externalLinkAttrs(link)}
        className={icon ? `${LINK_CLASS} flex items-center gap-2` : LINK_CLASS}
      >
        {link.name}
        {icon}
      </a>
    )
  }
  // Якоря главной (/#technology) роутеру не нужны — это навигация внутри
  // документа, и <a> отрабатывает её сама.
  if (link.href.startsWith('/#')) {
    return (
      <a href={link.href} onClick={track} className={LINK_CLASS}>
        {link.name}
      </a>
    )
  }
  return (
    <Link to={link.href} onClick={track} className={LINK_CLASS}>
      {link.name}
    </Link>
  )
}

export function Footer() {
  const currentYear = new Date().getFullYear()

  return (
    <footer className="isolate bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-900 pt-16 pb-8 transition-colors duration-300">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-12 mb-12">
          {/* Brand and Mission */}
          <div className="lg:col-span-1">
            <Link to="/" aria-label="Интеграм — на главную" className="inline-flex items-center mb-6">
              <Logo className="h-8 w-auto text-slate-900 dark:text-white" />
            </Link>
            <p className="text-slate-700 dark:text-slate-300 text-sm leading-relaxed mb-6">
              Промышленная платформа для корпоративной разработки без программирования.<br />
              Разгружаем программистов, сохраняя контроль над архитектурой и безопасностью.
            </p>
            <div className="inline-flex flex-col rounded-2xl border border-blue-500/20 bg-blue-500/5 px-4 py-3 text-sm leading-snug">
              <span className="font-semibold text-slate-700 dark:text-slate-200">В реестре отечественного ПО</span>
              <span className="mt-1 text-slate-700 dark:text-slate-300">Реестровая запись №30872</span>
            </div>
          </div>

          {/* Группы ссылок: «Продукт» и «Ресурсы» из src/data/nav.mjs. Пункты с
              `more: true` свёрнуты под «Ещё…» (#820). <details> держит их в DOM —
              краулер видит ссылки, а раскрытие работает и без JS. */}
          {footerNavGroups.map((group) => {
            const shown = group.links.filter((l) => !l.more)
            const more = group.links.filter((l) => l.more)
            return (
              <div key={group.title}>
                <p className="text-slate-800 dark:text-slate-100 font-semibold mb-6">{group.title}</p>
                <ul className="space-y-4">
                  {shown.map((link) => (
                    <li key={link.href}>
                      <FooterLink link={link} group={group.title} />
                    </li>
                  ))}
                  {more.length > 0 && (
                    <li>
                      <details className="group">
                        <summary className={`${LINK_CLASS} cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden`}>
                          <span className="group-open:hidden">Ещё…</span>
                          <span className="hidden group-open:inline">Свернуть</span>
                        </summary>
                        <ul className="mt-4 space-y-4">
                          {more.map((link) => (
                            <li key={link.href}>
                              <FooterLink link={link} group={group.title} />
                            </li>
                          ))}
                        </ul>
                      </details>
                    </li>
                  )}
                </ul>
              </div>
            )
          })}

          {/* Contacts */}
          <div id="contacts" className="flex flex-col">
            <p className="text-slate-800 dark:text-slate-100 font-semibold mb-6">Контакты</p>
            <ul className="space-y-4">
              <li>
                <a href="https://t.me/qdmadept" className="flex items-center gap-3 text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 text-sm transition-colors">
                  <Send size={16} /> @qdmadept
                </a>
              </li>
              <li>
                <a href="mailto:welcome@ideav.ru" className="flex items-center gap-3 text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 text-sm transition-colors">
                  <Mail size={16} /> welcome@ideav.ru
                </a>
              </li>
              <li>
                <a href="tel:+79955060167" className="flex items-center gap-3 text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 text-sm transition-colors">
                  <Phone size={16} /> +7 (995) 506-01-67
                </a>
              </li>
            </ul>

            {/* bl#1219: маркетинг-партнёр «Белая Лошадь» (whpr.ru) */}
            {/* mt-auto: на десктопе плашка прижата к низу колонки и читается как сторонняя, а не наш контакт (bl#1219) */}
            <div className="mt-auto pt-10">
              <a href="https://whpr.ru/" target="_blank" rel="noopener" aria-label="Белая Лошадь — маркетинг (whpr.ru)" className="inline-block">
                <img src="/whpr-horse.webp" alt="Белая Лошадь" className="w-20 h-auto" loading="lazy" />
              </a>
              <p className="mt-2 text-sm leading-snug text-slate-600 dark:text-slate-400">
                Маркетинг — <a href="https://whpr.ru/" target="_blank" rel="noopener" className="hover:text-blue-700 dark:hover:text-blue-400 transition-colors">Белая Лошадь</a>
                <br />
                <a href="https://whpr.ru/" target="_blank" rel="noopener" className="hover:text-blue-700 dark:hover:text-blue-400 transition-colors">whpr.ru</a>
              </p>
            </div>
          </div>
        </div>

        <div className="pt-8 border-t border-slate-200 dark:border-slate-900 flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="text-slate-600 dark:text-slate-400 text-xs">
            {/* Реквизиты на каждой странице — коммерческий сигнал для Яндекса (issue #578). */}
            © {currentYear} АО «Интеграм». Все права защищены. · ИНН 9716002710 · ОГРН 1247700757590
            <div>Юридический адрес — {PRIVACY_OPERATOR.address}</div>
            <button type="button" className="mt-2 underline" onClick={() => window.dispatchEvent(new Event('ideav-cookie-settings'))}>
              Настройки аналитики
            </button>
            {/* #820: юридические ссылки переехали из «Ресурсов» сюда, к реквизитам.
                Тот же список — footerLegalLinks в src/data/nav.mjs (статический блок). */}
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              <Link to="/terms.html" onClick={() => visitParams({ footer_click: { legal: 'Правила использования' } })} className="hover:text-blue-700 dark:hover:text-blue-400 transition-colors">
                Правила использования
              </Link>
              <Link to="/privacy.html" onClick={() => visitParams({ footer_click: { legal: 'Обработка персональных данных' } })} className="hover:text-blue-700 dark:hover:text-blue-400 transition-colors">
                Обработка персональных данных
              </Link>
              <Link to="/partner-adept.html" onClick={() => visitParams({ footer_click: { legal: 'Партнёрам и адептам: условия' } })} className="hover:text-blue-700 dark:hover:text-blue-400 transition-colors">
                Партнёрам и адептам: условия
              </Link>
            </div>
          </div>
          <div className="text-slate-600 dark:text-slate-400 text-xs italic">
            Не только замена Excel. Промышленный инструмент ускорения разработки.
          </div>
        </div>
      </div>
    </footer>
  )
}
