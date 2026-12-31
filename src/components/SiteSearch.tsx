import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search, X, ArrowUpRight } from 'lucide-react'
import { SITE_SEARCH_URL, prepareSiteSearch, searchSite } from '../lib/siteSearch.mjs'
import { fetchQueryVector } from '../lib/helpVectors'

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
    setStatus(q ? 'Ищем…' : '')
    if (!q) return
    const timer = setTimeout(async () => {
      try {
        const data = await loadIndex()
        if (!active) return
        const lexical = searchSite(data, q)
        setHits(lexical)
        setStatus('Уточняем результаты по смыслу…')
        const vec = await fetchQueryVector(q)
        if (!active) return
        const results = vec ? searchSite(data, q, vec) : lexical
        setHits(results)
        setStatus(results.length ? `Найдено: ${results.length}` : 'Ничего не найдено. Попробуйте описать задачу другими словами.')
      } catch {
        if (active) setStatus('Не удалось загрузить поиск. Проверьте соединение и повторите попытку.')
      }
    }, 350)
    return () => { active = false; clearTimeout(timer) }
  }, [query, retry])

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
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
            {!query.trim() && <p className="text-slate-500 dark:text-slate-400">Поиск по страницам сайта, базе знаний, блогу и справке. Например: «Как перенести данные из Excel?»</p>}
            <p role="status" className="mb-5 text-sm text-slate-500 dark:text-slate-400">{status}</p>
            {status.startsWith('Не удалось') && <button type="button" onClick={() => setRetry((n) => n + 1)} className="mb-6 rounded-lg border px-4 py-2">Повторить</button>}
            <ul className="space-y-3">
              {hits.map(({ article }) => <li key={article.url}>
                <a href={article.url} target="_blank" rel="noopener noreferrer" className="group block rounded-xl border border-slate-200 p-5 hover:border-blue-500 focus-visible:outline-blue-600 dark:border-slate-800 dark:hover:border-blue-500">
                  <h2 className="flex items-start justify-between gap-3 text-lg font-semibold group-hover:text-blue-600 dark:group-hover:text-blue-400">{article.title}<ArrowUpRight size={18} className="mt-1 shrink-0" aria-hidden="true" /></h2>
                  <p className="mt-2 break-words text-sm leading-relaxed text-slate-600 dark:text-slate-300">{article.summary.slice(0, 320)}{article.summary.length > 320 ? '…' : ''}</p>
                  <span className="sr-only">Откроется в новой вкладке</span>
                </a>
              </li>)}
            </ul>
          </div>
        </div>
      </div>
    </dialog>, document.body,
  )
}
