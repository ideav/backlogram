import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search, X, ArrowUpRight, Newspaper, BookOpen, CircleHelp, LayoutGrid, GraduationCap, BookA, FileText } from 'lucide-react'
import { resourceType, siteResults, type ResourceType, SITE_SEARCH_URL, prepareSiteSearch, searchSite, fetchSiteQueryVector } from '../lib/siteSearch.mjs'

const resources = {
  blog: [Newspaper, 'Блог'],
  'knowledge-base': [BookOpen, 'База знаний'],
  help: [CircleHelp, 'Справка'],
  solutions: [LayoutGrid, 'Каталог решений'],
  kurs: [GraduationCap, 'Курсы'],
  'slovar-terminov': [BookA, 'Словарь'],
  page: [FileText, 'Страницы сайта'],
} as const

const shortLabels: Partial<Record<ResourceType, string>> = { page: 'Сайт', solutions: 'Решения' }

function ResourceLabel({ type, compact = false }: { type: ResourceType; compact?: boolean }) {
  const [Icon, label] = resources[type]
  return <><Icon size={compact ? 14 : 16} aria-hidden="true" />{compact ? shortLabels[type] ?? label : label}</>
}

let cached: Promise<ReturnType<typeof prepareSiteSearch>> | null = null
function loadIndex() {
  if (!cached) cached = fetch(SITE_SEARCH_URL, { cache: 'no-cache' }).then((r) => {
    if (!r.ok) throw new Error('index unavailable')
    return r.json()
  }).then(prepareSiteSearch).catch((e) => { cached = null; throw e })
  return cached
}

export function SiteSearch({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<ReturnType<typeof searchSite>>([])
  const [selected, setSelected] = useState<ResourceType[]>([])
  const [pages, setPages] = useState(1)
  const resultsPane = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const { counts, visible, total } = siteResults(hits, selected, pages)
  const [status, setStatus] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    dialog.current?.showModal()
    document.body.style.overflow = 'hidden'
    input.current?.focus()
    return () => {
      dialog.current?.close()
      document.body.style.overflow = overflow
      previous?.focus()
    }
  }, [])

  useEffect(() => {
    let active = true
    const q = query.trim()
    setHits([])
    setSelected([])
    resultsPane.current?.scrollTo(0, 0)
    setPages(1)
    setStatus(q ? 'Ищем…' : '')
    if (!q) return
    const timer = setTimeout(async () => {
      try {
        const data = await loadIndex()
        if (!active) return
        const lexical = searchSite(data, q, null, Infinity)
        setHits(lexical)
        setStatus('Уточняем результаты по смыслу…')
        const vec = await fetchSiteQueryVector(q)
        if (!active) return
        const results = vec ? searchSite(data, q, vec, Infinity) : lexical
        setHits(results)
        setStatus(results.length ? '' : 'Ничего не найдено. Попробуйте описать задачу другими словами.')
      } catch {
        if (active) setStatus('Не удалось загрузить поиск. Проверьте соединение и повторите попытку.')
      }
    }, 350)
    return () => { active = false; clearTimeout(timer) }
  }, [query, retry])

  function toggleType(type: ResourceType | null) {
    resultsPane.current?.scrollTo(0, 0)
    setPages(1)
    setSelected((prev) => !type ? [] : prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type])
  }

  function showMore() {
    const start = visible.length
    setPages((n) => n + 1)
    requestAnimationFrame(() => {
      list.current?.children[start]?.querySelector('a')?.focus({ preventScroll: true })
    })
  }

  return createPortal(
    <dialog ref={dialog} onCancel={(e) => { e.preventDefault(); onClose() }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose() } }} aria-labelledby="site-search-label"
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-white p-0 text-slate-900 dark:bg-slate-950 dark:text-white backdrop:bg-white">
      <div className="flex h-full flex-col">
        <form role="search" onSubmit={(e) => { e.preventDefault(); setRetry((n) => n + 1) }} className="shrink-0 border-b border-slate-200 dark:border-slate-800">
          <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6 lg:px-8">
            <Search size={22} className="shrink-0 text-blue-600" aria-hidden="true" />
            <label id="site-search-label" htmlFor="site-search-input" className="sr-only">Поиск по всему сайту</label>
            <input ref={input} id="site-search-input" type="search" maxLength={300} autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="Опишите, что вы ищете" className="min-w-0 flex-1 bg-transparent py-3 text-base outline-none sm:text-lg" />
            <button type="button" onClick={onClose} aria-label="Закрыть поиск" className="shrink-0 rounded-lg p-2 hover:bg-slate-100 focus-visible:outline-blue-600 dark:hover:bg-slate-800"><X size={24} /></button>
          </div>
        </form>
        {counts.size > 1 && (
          <div className="shrink-0 border-b border-slate-200 dark:border-slate-800">
            <div className="mx-auto max-w-4xl px-4 py-2 sm:px-6">
              <div role="group" aria-label="Тип ресурса" className="flex gap-1 overflow-x-auto p-1 -mx-1">
                {([[null, hits.length], ...counts] as const).map(([type, count]) => (
                  <button key={type ?? 'all'} type="button" aria-pressed={type ? selected.includes(type) : !selected.length}
                    onClick={() => toggleType(type)}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-slate-300 px-1.5 py-1.5 text-[13px] leading-5 hover:border-blue-500 focus-visible:outline-blue-600 dark:border-slate-700 aria-pressed:border-blue-600 aria-pressed:bg-blue-600 aria-pressed:text-white">
                    {type ? <ResourceLabel type={type} compact /> : 'Все'}
                    <span>({count})</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
        <div ref={resultsPane} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-4xl px-4 pt-4 pb-8 sm:px-6">
            {!query.trim() && <p className="text-slate-500 dark:text-slate-400">Поиск по страницам сайта, базе знаний, блогу, справке и каталогу решений. Например: «Как перенести данные из Excel?»</p>}
            <p role="status" className="mb-5 text-sm text-slate-500 dark:text-slate-400">{status || (total > 0 && `Показано ${visible.length} из ${total}`)}</p>
            {status.startsWith('Не удалось') && <button type="button" onClick={() => setRetry((n) => n + 1)} className="mb-6 rounded-lg border px-4 py-2">Повторить</button>}
            <ul ref={list} className="space-y-3">
              {visible.map(({ article }) => <li key={article.url}>
                <a href={article.url} target="_blank" rel="noopener noreferrer" className="group block rounded-xl border border-slate-200 p-5 hover:border-blue-500 focus-visible:outline-blue-600 dark:border-slate-800 dark:hover:border-blue-500">
                  <span className="mb-2 flex items-center gap-1.5 text-sm text-blue-700 dark:text-blue-300">
                    <ResourceLabel type={resourceType(article.url)} />
                  </span>
                  <h2 className="flex items-start justify-between gap-3 text-lg font-semibold group-hover:text-blue-600 dark:group-hover:text-blue-400">{article.title}<ArrowUpRight size={18} className="mt-1 shrink-0" aria-hidden="true" /></h2>
                  <p className="mt-2 break-words text-sm leading-relaxed text-slate-600 dark:text-slate-300">{article.summary.slice(0, 320)}{article.summary.length > 320 ? '…' : ''}</p>
                  <span className="sr-only">Откроется в новой вкладке</span>
                </a>
              </li>)}
            </ul>
            {visible.length < total && (
              <button type="button" onClick={showMore}
                className="mt-5 w-full rounded-xl border border-blue-300 px-4 py-3 font-medium text-blue-700 [overflow-anchor:none] hover:bg-blue-50 focus-visible:outline-blue-600 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-950">
                Показать ещё
              </button>
            )}
          </div>
        </div>
      </div>
    </dialog>, document.body,
  )
}
