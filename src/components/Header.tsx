import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Menu, X, Sun, Moon, ChevronDown, Search } from 'lucide-react'
import { useState } from 'react'
import { useTheme } from '../context/ThemeContext'
import { Logo } from './Logo'
import { headerNavLinks, headerMoreLinks, externalLinkAttrs } from '../data/nav'
import { SiteSearch } from './SiteSearch'

// Пометка «New» у пункта меню. Одна на десктопный выпадающий список и на
// мобильный — чтобы метка не разъехалась между ними.
//
// Бейдж — оформление, а не часть названия страницы, поэтому он `aria-hidden`,
// а перед ним стоит пробел в разметке. Без того и другого текст ссылки
// склеивался в «Квинтеты или таблицыNew»: визуально зазор давал flex-gap, но
// краулер и скринридер читали анкор слитым (аудит 02.10.2026, issue #627, п. 14).
// Пробел в `sr-only` — он вне потока flex, поэтому лишним элементом не встаёт.
function NewBadge() {
  return (
    <>
      <span className="sr-only"> </span>
      <span
        aria-hidden="true"
        className="shrink-0 rounded-full bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-500 dark:text-blue-400"
      >
        New
      </span>
    </>
  )
}

export function Header() {
  const [isOpen, setIsOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const openSearch = () => { setIsOpen(false); setMoreOpen(false); setSearchOpen(true) }
  const { theme, toggleTheme } = useTheme()

  // Сами ссылки живут в src/data/nav.mjs: тот же список уезжает в статический
  // HTML каждой страницы (scripts/lib/static-nav.mjs), иначе меню видно только
  // после JS и новые страницы остаются сиротами (issue #627, п. 3).
  const navLinks = headerNavLinks
  const moreLinks = headerMoreLinks

  // #1180: сплошной белый фон — полупрозрачный поверх тёмного первого экрана
  // главной давал серую мутную полосу; пункты меню темнее для контраста.
  return (
    <header className="fixed top-0 left-0 right-0 z-50 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/90 shadow-sm shadow-slate-900/5 backdrop-blur-md transition-colors duration-300">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* gap-6 держит зазор между логотипом и меню: на 1024 px они сходились
            вплотную и «ИНТЕГРАМ» слипался с первым пунктом (issue #559, п. 5). */}
        <div className="flex justify-between items-center gap-6 h-16">
          <div className="flex items-center">
            <Link to="/" aria-label="Интеграм — на главную" className="flex items-center">
              <Logo className="h-8 w-auto text-slate-900 dark:text-white" />
            </Link>
          </div>

          {/* Desktop Navigation.
              Брейкпоинт lg, а не md: на 768 px десктопное меню не помещалось —
              header.scrollWidth 1079 против clientWidth 768 (issue #559, п. 5).
              Планшетная ширина теперь получает то же бургер-меню, что и телефон. */}
          <nav className="hidden lg:flex items-center space-x-3 xl:space-x-6">
            {navLinks.map((link) => (
              <a
                key={link.name}
                href={link.href}
                {...externalLinkAttrs(link)}
                className={`${link.wideOnly ? 'hidden xl:inline' : ''} whitespace-nowrap text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors`}
              >
                {link.name}
              </a>
            ))}

            {/* «Ещё...» dropdown */}
            <div className="relative group">
              <button
                type="button"
                aria-haspopup="true"
                className="flex items-center gap-1 text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 group-focus-within:text-blue-500 dark:group-focus-within:text-blue-400 transition-colors"
              >
                Ещё
                <ChevronDown
                  size={14}
                  className="transition-transform group-hover:rotate-180 group-focus-within:rotate-180"
                />
              </button>
              <div className="invisible opacity-0 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 absolute right-0 top-full pt-3 transition-all duration-150">
                <div className="w-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl shadow-slate-900/5 p-2">
                  {moreLinks.map((link) => (
                    <a
                      key={link.name}
                      href={link.href}
                      {...externalLinkAttrs(link)}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-blue-500 dark:hover:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      {link.name}
                      {link.badge && <NewBadge />}
                    </a>
                  ))}
                </div>
              </div>
            </div>

            <button type="button" onClick={openSearch} aria-label="Поиск по сайту" aria-haspopup="dialog" className="p-2 rounded-lg text-slate-700 hover:text-blue-600 dark:text-slate-300 dark:hover:text-blue-400">
              <Search size={20} />
            </button>
            <button
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
              className="p-2 rounded-lg text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
            >
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <a
              href="https://ideav.ru/start.html"
              target="start"
              rel="noopener noreferrer"
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-all"
            >
              Начать
            </a>
          </nav>

          {/* Mobile menu button */}
          <div className="lg:hidden flex items-center gap-2">
            <button type="button" onClick={openSearch} aria-label="Поиск по сайту" aria-haspopup="dialog" className="p-2 rounded-lg text-slate-700 hover:text-blue-600 dark:text-slate-300 dark:hover:text-blue-400">
              <Search size={20} />
            </button>
            <button
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
              className="p-2 rounded-lg text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
            >
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            {/* Кнопка нарисована одной иконкой, поэтому доступное имя задаётся
                aria-label — без него скринридер читал пустую кнопку на всех
                страницах сайта (issue #559, п. 4). */}
            <button
              onClick={() => setIsOpen(!isOpen)}
              aria-label={isOpen ? 'Закрыть меню' : 'Открыть меню'}
              aria-expanded={isOpen}
              aria-controls="mobile-nav"
              className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            >
              {isOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Navigation.
          max-h + overflow: шапка fixed, меню живёт внутри неё и страницей не
          прокручивается — семь крупных пунктов и «Ещё» выталкивали низ блока за
          экран, и кнопка «Войти» была недостижима (issue #572). Высота ограничена
          вьюпортом без шапки (h-16 = 4rem), остальное скроллится внутри. */}
      {isOpen && (
        <motion.div
          id="mobile-nav"
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="lg:hidden bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 max-h-[calc(100dvh-4rem)] overflow-y-auto"
        >
          <div className="px-4 pt-2 pb-6 space-y-1">
            {/* «Войти» — первой строкой: ради неё меню и открывают, а внизу списка
                она оказывалась за краем экрана (issue #572). */}
            <div className="pt-2 pb-3 px-3">
              <a
                href="https://ideav.ru/start.html"
                target="start"
                rel="noopener noreferrer"
                onClick={() => setIsOpen(false)}
                className="flex items-center justify-center w-full px-4 py-3 bg-blue-600 text-white font-semibold rounded-lg"
              >
                Войти
              </a>
            </div>
            {navLinks.map((link) => (
              <a
                key={link.name}
                href={link.href}
                onClick={() => setIsOpen(false)}
                {...externalLinkAttrs(link)}
                className="block px-3 py-4 text-base font-medium text-slate-600 dark:text-slate-300 hover:text-blue-500 dark:hover:text-blue-400 border-b border-slate-100 dark:border-slate-800/50"
              >
                {link.name}
              </a>
            ))}

            {/* «Ещё...» — раскрывающийся раздел */}
            <div className="border-b border-slate-100 dark:border-slate-800/50">
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                aria-expanded={moreOpen}
                className="flex items-center justify-between w-full px-3 py-4 text-base font-medium text-slate-600 dark:text-slate-300 hover:text-blue-500 dark:hover:text-blue-400"
              >
                Ещё
                <ChevronDown
                  size={18}
                  className={`transition-transform ${moreOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {moreOpen && (
                <div className="pb-2">
                  {moreLinks.map((link) => (
                    <a
                      key={link.name}
                      href={link.href}
                      onClick={() => setIsOpen(false)}
                      {...externalLinkAttrs(link)}
                      className="flex items-center gap-2 pl-6 pr-3 py-3 text-base text-slate-500 dark:text-slate-400 hover:text-blue-500 dark:hover:text-blue-400"
                    >
                      {link.name}
                      {link.badge && <NewBadge />}
                    </a>
                  ))}
                </div>
              )}
            </div>

          </div>
        </motion.div>
      )}
      {searchOpen && <SiteSearch onClose={() => setSearchOpen(false)} />}
    </header>
  )
}
