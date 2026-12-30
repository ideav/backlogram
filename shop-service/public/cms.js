'use strict'

window.CMS = (() => {
  const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  const kinds = { page: 'Страница', news: 'Новости', blog: 'Блог', forum: 'Форум' }
  const layouts = { article: 'Статья', wide: 'Во всю ширину', cover: 'Обложка' }
  const themes = { light: 'Светлая', forest: 'Лес', ink: 'Чернила' }
  const states = { pending: 'На проверке', approved: 'Опубликован', rejected: 'Отклонён' }
  const blocks = { p: 'Текст', h2: 'Заголовок', h3: 'Подзаголовок', blockquote: 'Цитата',
    list: 'Список', link: 'Кнопка', image: 'Фото товара' }
  const matches = tab => /^(?:page\/|list\/|sites\/|(?:news|blog|forum|search)$)/.test(tab)
  const links = (pages, sites = [], lists = []) => [
    ...lists.map(l => `<a href="/list/${l.slug}">${esc(l.name)}</a>`),
    ...pages.filter(p => !p.parent && (!p.kind || p.kind === 'page') && p.menu !== false)
      .map(p => `<a href="/page/${p.slug}">${esc(p.title)}</a>`),
    ...['news', 'blog', 'forum'].filter(k => pages.some(p => p.kind === k)).map(k => `<a href="/${k}">${kinds[k]}</a>`),
    ...sites.map(s => `<a href="/sites/${s.slug}">${esc(s.name)}</a>`),
    '<a href="/search">Поиск по сайту</a>',
  ].join('')

  async function view({ main, tab, api, run }) {
    const params = new URLSearchParams(location.search)
    params.set('path', '/' + tab)
    const result = await api('content?' + params)
    main.innerHTML = result.html
    document.title = result.title
    const search = main.querySelector('[data-search]')
    if (search) search.onsubmit = event => event.stopPropagation()
    const submission = main.querySelector('[data-submission]')
    if (submission) submission.onsubmit = event => {
      event.preventDefault()
      event.stopPropagation()
      run(async () => {
        await api('submissions', 'POST', { page: Number(submission.dataset.submission),
          site: Number(submission.dataset.site), version: Number(submission.dataset.version),
          answers: [...new FormData(submission).values()] })
        submission.innerHTML = '<p role="status">Спасибо! Заявка принята.</p>'
      })
    }
    const poll = main.querySelector('[data-poll]')
    if (poll) poll.onsubmit = event => {
      event.preventDefault()
      event.stopPropagation()
      run(async () => {
        const page = Number(poll.dataset.poll)
        const key = 'cms-vote-' + page
        let voter
        try {
          voter = localStorage.getItem(key) || crypto.randomUUID()
          localStorage.setItem(key, voter)
        } catch {
          throw new Error('Для голосования нужны HTTPS или localhost и доступ к хранилищу браузера.')
        }
        const result = await api('votes', 'POST', {
          page, voter, version: Number(poll.dataset.version), site: Number(poll.dataset.site),
          choice: Number(new FormData(poll).get('choice')),
        })
        poll.outerHTML = result.html
        const updated = main.querySelector('[data-poll]')
        updated.querySelector('button').remove()
        updated.querySelectorAll('input').forEach(el => el.remove())
        updated.insertAdjacentHTML('beforeend', '<p role="status">Ваш голос учтён.</p>')
      })
    }
    const form = main.querySelector('[data-comment]')
    if (!form) return
    form.onsubmit = event => {
      event.preventDefault()
      event.stopPropagation()
      run(async () => {
        await api('comments', 'POST', { ...Object.fromEntries(new FormData(form)),
          page: Number(form.dataset.comment), site: Number(form.dataset.site) })
        form.innerHTML = '<p role="status">Спасибо! Комментарий передан на проверку.</p>'
      })
    }
  }

  const input = (name, label, value, attrs = '') =>
    `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`
  const select = (name, label, choices, value) =>
    `<label>${label}<select name="${name}">${Object.entries(choices).map(([key, title]) =>
      `<option value="${esc(key)}" ${String(value) === key ? 'selected' : ''}>${esc(title)}</option>`).join('')}</select></label>`
  const tick = (name, label, checked) =>
    `<label class="cms-check"><input name="${name}" type="checkbox" ${checked ? 'checked' : ''}>${label}</label>`
  const btn = (key, name, id = '', style = 'plain') =>
    `<button type="button" class="${style}" data-cmd="${key}" data-key="${id}">${name}</button>`
  const slug = value => input('slug', 'Адрес', value, 'required maxlength="80" pattern="[a-z0-9\\-]+" placeholder="about"')
  function localDate(value) {
    if (!value) return ''
    const d = new Date(value)
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  }
  function block({ type = 'p', text, href } = {}) {
    const row = document.createElement('div')
    row.className = 'cms-block'
    row.dataset.type = type
    row.innerHTML = `<div class="bar"><strong>${blocks[type]}</strong>
      <div class="actions">${btn('up', 'Выше')}${btn('down', 'Ниже')}${btn('remove', 'Убрать')}</div></div>
      <div class="cms-body" contenteditable="plaintext-only" role="textbox" aria-label="${blocks[type]}" aria-multiline="true">${esc(text)}</div>
      ${type === 'list' ? '<small>Каждая строка станет пунктом списка.</small>' : ''}
      ${type === 'link' || type === 'image' ? input('href', type === 'image' ? 'Путь к фото, например /photo/1.jpg' :
        'Ссылка от корня или HTTPS', href, 'required maxlength="500"') : ''}`
    return row
  }

  function formField(item = {}) {
    return `<div class="cms-grid" data-field>
      ${input('caption', 'Название поля', item.label, 'required maxlength="100"')}
      ${select('format', 'Формат', { text: 'Строка', textarea: 'Сообщение', email: 'Почта', tel: 'Телефон' }, item.type)}
      ${tick('mandatory', 'Обязательно', item.required ?? true)}${btn('drop-field', 'Убрать поле')}
    </div>`
  }

  async function admin({ main, api, run, refresh }) {
    const root = document.createElement('div')
    root.className = 'cms'
    const state = await api('cms')
    main.replaceChildren(root)
    let site = state.sites[0]
    let current
    const localPages = () => state.pages.filter(p => p.site === site.id)
    const path = () => site.slug ? '/sites/' + site.slug : ''
    const findPage = id => localPages().find(p => p.id === id)
    const discussion = () => state.comments.filter(c => findPage(c.page))
    async function reload(message) {
      await refresh()
      Object.assign(state, await api('cms'))
      site = state.sites.find(s => s.id === site.id)
      tree(message)
    }
    function tree(message = '') {
      function branch(parent = 0, hidden = false) {
        const rows = localPages().filter(p => p.parent === parent)
        return !rows.length ? '' : '<ul>' + rows.map(p => {
          const now = new Date().toISOString()
          const status = p.status === 'draft' ? 'Черновик' : p.start > now ? 'Запланировано' :
            p.end && p.end <= now ? 'Архив' : hidden ? 'Раздел скрыт' : 'Опубликовано'
          return `<li><div class="bar line"><div class="grow"><h3>${esc(p.title)}</h3>
            <small>${kinds[p.kind]} · ${status} · ${p.position}</small></div>
            <div class="actions">
              ${status === 'Опубликовано' ? `<a target="_blank" rel="noopener" href="${path()}/page/${p.slug}">Открыть</a>` : ''}
              ${btn('edit', 'Изменить', p.id)}${btn('child', 'Добавить внутри', p.id)}
              ${btn('history', 'История', p.id)}${btn('delete', 'Удалить', p.id, 'plain danger')}
            </div></div>${branch(p.id, status !== 'Опубликовано')}</li>`
        }).join('') + '</ul>'
      }
      root.innerHTML = `<div class="bar">
        ${select('site', 'Сайт', Object.fromEntries(state.sites.map(s => [s.id, s.name])), site.id)}
        <a href="${path() || '/'}" target="_blank" rel="noopener">Открыть сайт</a>
        ${btn('site', 'Оформление', site.id)}${btn('site', 'Новый сайт')}
        ${btn('comments', 'Комментарии · ' + discussion().filter(c => c.state === 'pending').length)}
        ${state.owner ? btn('inbox', 'Заявки с сайта') : ''}
        ${btn('lists', 'Списки')}
      </div>
      ${message ? `<p role="status">${esc(message)}</p>` : ''}
      <section class="cms-tree"><div class="bar"><h2>Структура сайта</h2>${btn('new', 'Добавить страницу', '', '')}</div>
      ${branch() || '<p>У сайта пока нет страниц.</p>'}</section>`
      root.querySelector('[name=site]').onchange = event => {
        site = state.sites.find(s => s.id === Number(event.target.value))
        tree()
      }
    }

    let lists, results
    const recordUrl = id => 'cms/lists/' + id + '/records'
    async function showLists() {
      lists = (await api('cms/lists')).filter(l => l.site === site.id)
      root.innerHTML = `<div class="bar"><h2>Списки · ${esc(site.name)}</h2>
        ${btn('list', 'Создать список', '', '')}${btn('tree', 'К страницам')}</div>` +
        (lists.map(l => `<article><h3>${esc(l.name)}</h3>
          <div class="actions">${l.published ? `<a href="${path()}/list/${l.slug}" target="_blank" rel="noopener">Открыть</a>` : 'Скрыт'}
          ${btn('records', 'Записи', l.id)}${btn('list', 'Настроить', l.id)}
          ${btn('remove-list', 'Удалить', l.id, 'plain danger')}</div></article>`).join('') || '<p>Списков пока нет.</p>')
    }
    function column(f = {}) {
      return `<div data-field class="cms-grid">
        ${input('caption', 'Название поля', f.label, 'required maxlength="80"')}
        ${select('format', 'Тип', { text: 'Строка', textarea: 'Текст', number: 'Число', date: 'Дата' }, f.type)}
        ${tick('mandatory', 'Обязательно', f.required ?? false)}${btn('drop-field', 'Убрать поле')}</div>`
    }
    function listEditor(id) {
      const l = lists.find(row => row.id === id) || {}
      root.innerHTML = `<form data-form="list" data-id="${id}"><h2>Настройки списка</h2>
        ${input('name', 'Название списка', l.name, 'required maxlength="120"')}${slug(l.slug)}
        ${tick('published', 'Вывести на сайте опубликованные записи', l.published)}
        <p>После добавления записей можно переименовывать поля и добавлять необязательные поля в конец.</p>
        <div class="stack" data-fields>${(l.fields || [{}]).map(column).join('')}</div>
        ${btn('column', 'Добавить поле')}
        <div class="actions"><button>Сохранить список</button>${btn('lists', 'Отмена')}</div></form>`
    }
    async function showRecords(id, page = 1, q = '') {
      results = await api(recordUrl(id) + '?' + new URLSearchParams({ page, q }))
      const { list, rows, more } = results
      root.innerHTML = `<div class="bar"><h2>${esc(list.name)}</h2>${btn('record', 'Добавить запись', '', '')}
        ${btn('lists', 'К спискам')}</div>
        <form data-form="filter">${input('q', 'Поиск по списку', q, 'type="search" maxlength="200"')}<button>Найти</button></form>
        ${rows.map(r => `<article><span class="tag">${r.published ? 'Опубликовано' : 'Черновик'}</span>
          ${r.values.map((v, i) => v ? `<p class="copy"><strong>${esc(list.fields[i].label)}</strong> · ${esc(v)}</p>` : '').join('')}
          <div class="actions">${btn('record', 'Изменить', r.id)}${btn('remove-record', 'Удалить', r.id, 'plain danger')}</div></article>`).join('') || '<p>Записей нет.</p>'}
        <div class="actions">${page > 1 ? btn('turn', 'Назад', page - 1) : ''}Страница ${page}
          ${more ? btn('turn', 'Далее', page + 1) : ''}</div>`
    }
    function recordEditor(id) {
      const r = results.rows.find(row => row.id === id) || {}
      root.innerHTML = `<form data-form="record" data-id="${id}"><h2>${esc(results.list.name)}</h2>
        ${results.list.fields.map((f, i) => {
          const required = f.required ? 'required' : ''
          const value = r.values?.[i]
          return f.type === 'textarea' ? `<label>${esc(f.label)}<textarea name="value" ${required} maxlength="2000">${esc(value)}</textarea></label>` :
            input('value', esc(f.label), value, `type="${f.type}" ${required} maxlength="250" ${f.type === 'number' ? 'step="any"' : ''}`)
        }).join('')}
        ${tick('published', 'Опубликовать запись при открытом списке', r.published)}
        <div class="actions"><button>Сохранить запись</button>${btn('turn', 'Отмена', results.page)}</div></form>`
    }
    function siteForm(id) {
      const row = id ? site : {}
      root.innerHTML = `<form data-form="site" data-id="${id}">
        <h2>${id ? 'Настройки сайта' : 'Новый сайт'}</h2>
        ${id === 1 ? '' : input('name', 'Название', row.name, 'required maxlength="120"') + slug(row.slug)}
        ${select('theme', 'Тема страниц', themes, row.theme)}
        <p>Дополнительные сайты открываются по адресу /sites/адрес. Каталог товаров и кабинет общие.</p>
        <div class="actions"><button>Сохранить</button>${btn('tree', 'Отмена')}</div></form>`
    }
    async function inbox() {
      const rows = (await api('cms/submissions')).filter(row => row.site === site.id)
      root.innerHTML = `<div class="bar"><h2>Заявки с сайта</h2>${btn('tree', 'К списку')}</div>` +
        (rows.map(row => `<article><h3>${esc(row.title)}</h3><small>№ ${row.id} · ${localDate(row.created).replace('T', ' ')}</small>
          ${row.answers.map(a => `<p class="copy"><strong>${esc(a.label)}</strong> · ${esc(a.value)}</p>`).join('')}
          ${btn('erase', 'Удалить заявку', row.id, 'plain danger')}</article>`).join('') || '<p>Заявок пока нет.</p>')
    }
    function moderation() {
      root.innerHTML = `<div class="bar"><h2>Комментарии</h2>${btn('tree', 'К списку')}</div>` +
        (discussion().map(c => `<article><div class="bar"><h3>${esc(findPage(c.page).title)}</h3>
        <span class="tag">${states[c.state]}</span></div><strong>${esc(c.author)} · ${localDate(c.created).replace('T', ' ')}</strong>
        <p class="copy">${esc(c.text)}</p><div class="actions">
          ${c.state === 'approved' ? '' : btn('approved', 'Опубликовать', c.id)}
          ${c.state === 'rejected' ? '' : btn('rejected', 'Отклонить', c.id)}
        </div></article>`).join('') || '<p>Комментариев пока нет.</p>')
    }
    let history
    async function versions(id) {
      history = await api('cms/history/' + id)
      current = findPage(id)
      root.innerHTML = `<div class="bar"><h2>История · ${esc(current.title)}</h2>${btn('tree', 'К списку')}</div>` +
        (history.map((p, i) => `<article><h3>Версия ${p.version} · ${esc(p.title)}</h3>
          <p>Заменена ${localDate(p.saved).replace('T', ' ')}</p><p class="copy">${esc(p.text)}</p>
          ${btn('restore', 'Загрузить в редактор', i)}</article>`).join('') || '<p>Предыдущих версий нет.</p>')
    }
    function editor(p) {
      current = p
      const parents = { 0: 'Корень сайта' }
      for (const row of localPages()) if (row.id !== p.id) parents[row.id] = row.title
      root.innerHTML = `<form data-form="page">
        <div class="bar"><h2>${p.id ? 'Редактирование' : 'Новая страница'}</h2>${btn('tree', 'Отмена')}</div>
        <div class="cms-grid">
        ${input('title', 'Заголовок', p.title, 'required maxlength="120"')}${slug(p.slug)}
        ${select('parent', 'Родительский раздел', parents, p.parent)}
        ${input('position', 'Порядок в разделе', p.position ?? 0, 'type="number" required min="-100000" max="100000"')}
        ${select('kind', 'Тип', kinds, p.kind)}${select('layout', 'Шаблон', layouts, p.layout)}
        ${input('lang', 'Код языка', p.lang || 'ru', 'required maxlength="12"')}
        ${input('translation', 'Группа переводов', p.translation, 'maxlength="80" placeholder="delivery"')}
        </div>
        <small>Для переключения языков укажите одинаковую группу у страниц на разных языках, например ru и en.</small>
        <div class="actions">${tick('menu', 'Показывать в меню', p.menu ?? true)}
          ${tick('comments', 'Разрешить комментарии', p.comments)}</div>
        <div class="cms-blocks"></div>
        <div class="actions">${Object.entries(blocks).map(([k, title]) => btn('add', '+ ' + title, k)).join('')}</div>
        <details ${p.webForm ? 'open' : ''}><summary>Веб-форма</summary>
          ${input('formTitle', 'Заголовок формы', p.webForm?.title, 'maxlength="120"')}
          <div class="stack" data-fields>${(p.webForm?.fields || []).map(formField).join('')}</div>
          ${btn('add-field', 'Добавить поле')}
          <small>Заявки доступны только владельцу. Чтобы снять форму, очистите заголовок и уберите все поля.</small>
        </details>
        <details ${p.poll ? 'open' : ''}><summary>Опрос</summary>
          ${input('question', 'Вопрос', p.poll?.question, 'maxlength="200"')}
          <label>Варианты ответа, каждый с новой строки (от 2 до 12)
            <textarea name="answers" rows="4">${esc(p.poll?.answers.join('\n'))}</textarea></label>
          ${tick('closed', 'Завершить голосование', p.poll?.closed)}
          <small>После первого голоса менять вопрос и варианты нельзя.</small>
          ${p.counts ? p.counts.map((n, i) => `<p>${esc(p.poll.answers[i])} · ${n}</p>`).join('') : ''}
        </details>
        <details><summary>Поисковая оптимизация</summary>
          ${input('seo', 'Заголовок в поиске', p.seo, 'maxlength="160"')}
          ${input('description', 'Описание', p.description, 'maxlength="500"')}
          ${input('keywords', 'Ключевые слова', p.keywords, 'maxlength="250"')}
          ${tick('noindex', 'Запретить индексацию', p.noindex)}
        </details>
        <div class="cms-grid">
          ${input('start', 'Показать с (местное время)', localDate(p.start), 'type="datetime-local"')}
          ${input('end', 'Скрыть с (местное время)', localDate(p.end), 'type="datetime-local"')}
        </div>
        <p>Сохранение в черновики скроет страницу и весь вложенный раздел.</p>
        <div class="actions"><button value="published">Опубликовать</button>
          <button value="draft" class="plain">Сохранить черновик</button>${btn('preview', 'Предпросмотр')}</div>
        <div class="cms-preview cms-${site.theme}" hidden></div>
      </form>`
      const container = root.querySelector('.cms-blocks')
      for (const data of p.blocks ?? [{}]) container.append(block(data))
      root.querySelector('[name=kind]').onchange = event => {
        if (event.target.value === 'forum') root.querySelector('[name=comments]').checked = true
      }
    }

    function readBlocks() {
      return Array.from(root.querySelectorAll('.cms-block'), row => ({
        type: row.dataset.type, text: row.querySelector('.cms-body').innerText.trim(), href: row.querySelector('input')?.value,
      }))
    }
    function preview() {
      const form = root.querySelector('form')
      const area = form.querySelector('.cms-preview')
      area.hidden = false
      const body = readBlocks().map(({ type, text, href }) => {
        if (type === 'image' && /^\/photo\/[1-9]\d{0,15}\.jpg$/.test(href)) return `<img src="${href}" alt="${esc(text)}">`
        if (type === 'link') return `<span class="button">${esc(text)}</span>`
        if (type === 'list') return '<ul>' + text.split('\n').map(s => '<li>' + esc(s) + '</li>').join('') + '</ul>'
        const tag = type === 'image' ? 'p' : type
        return `<${tag}>${esc(text).replaceAll('\n', '<br>')}</${tag}>`
      }).join('')
      area.innerHTML = `<article class="cms-${form.elements.layout.value}"><h1>${esc(form.elements.title.value)}</h1>${body}</article>`
      area.scrollIntoView({ block: 'nearest' })
    }
    root.onclick = event => {
      const button = event.target.closest('button')
      if (!button) return
      event.stopPropagation()
      const { cmd, key } = button.dataset
      const id = Number(key)
      const row = button.closest('.cms-block')
      switch (cmd) {
        case 'lists': return run(showLists)
        case 'list': return listEditor(id)
        case 'column': return root.querySelector('[data-fields]').insertAdjacentHTML('beforeend', column())
        case 'records': return run(() => showRecords(id))
        case 'turn': return run(() => showRecords(results.list.id, id, results.q))
        case 'record': return recordEditor(id)
        case 'remove-list':
          if (confirm('Удалить пустой список?')) run(async () => {
            await api('cms/lists/' + id, 'DELETE')
            await refresh()
            await showLists()
          })
          break
        case 'remove-record':
          if (confirm('Удалить запись?')) run(async () => {
            await api(recordUrl(results.list.id) + '/' + id, 'DELETE')
            await showRecords(results.list.id, results.page, results.q)
          })
          break
        case 'tree': return tree()
        case 'site': return siteForm(id)
        case 'comments': return moderation()
        case 'inbox': return run(inbox)
        case 'erase':
          if (confirm('Удалить заявку без возможности восстановления?')) run(async () => {
            await api('cms/submissions/' + id, 'DELETE')
            await inbox()
          })
          break
        case 'add-field': return root.querySelector('[data-fields]').insertAdjacentHTML('beforeend', formField())
        case 'drop-field': return button.closest('[data-field]').remove()
        case 'new': return editor({})
        case 'child': return editor({ parent: id })
        case 'edit': return editor(findPage(id))
        case 'preview': return preview()
        case 'history': return run(() => versions(id))
        case 'restore': return editor({ ...history[id], version: current.version })
        case 'add': {
          const next = block({ type: key })
          root.querySelector('.cms-blocks').append(next)
          next.querySelector('.cms-body').focus()
          break
        }
        case 'up': return row.previousElementSibling?.before(row)
        case 'down': return row.nextElementSibling?.after(row)
        case 'remove': return row.remove()
        case 'delete':
          if (confirm('Удалить страницу «' + findPage(id).title + '» вместе с историей, голосами и комментариями?')) run(async () => {
            await api('cms/pages/' + id, 'DELETE')
            await reload('Страница удалена.')
          })
          break
        case 'approved':
        case 'rejected':
          run(async () => {
            await api('cms/comments/' + id, 'PATCH', { state: cmd })
            state.comments.find(c => c.id === id).state = cmd
            moderation()
          })
      }
    }
    root.onsubmit = event => {
      event.stopPropagation()
      event.preventDefault()
      const form = event.target
      const data = Object.fromEntries(new FormData(form))
      const status = event.submitter?.value || 'draft'
      run(async () => {
        if (form.dataset.form === 'site') {
          const id = Number(form.dataset.id)
          site = await api(id ? 'cms/sites/' + id : 'cms/sites', id ? 'PUT' : 'POST', data)
          return reload('Сайт сохранён.')
        }
        if (form.dataset.form === 'filter') return showRecords(results.list.id, 1, data.q)
        if (form.dataset.form === 'record') {
          const key = Number(form.dataset.id)
          const url = recordUrl(results.list.id)
          await api(key ? url + '/' + key : url, key ? 'PUT' : 'POST', {
            values: new FormData(form).getAll('value'), published: form.elements.published.checked,
            listVersion: results.list.version, version: results.rows.find(row => row.id === key)?.version,
          })
          return showRecords(results.list.id)
        }
        const fields = Array.from(form.querySelectorAll('[data-field]'), row => ({
          label: row.querySelector('[name=caption]').value,
          type: row.querySelector('[name=format]').value,
          required: row.querySelector('[name=mandatory]').checked,
        }))
        if (form.dataset.form === 'list') {
          const key = Number(form.dataset.id)
          await api(key ? 'cms/lists/' + key : 'cms/lists', key ? 'PUT' : 'POST', {
            name: data.name, slug: data.slug, site: site.id, fields, published: form.elements.published.checked,
            version: lists.find(row => row.id === key)?.version,
          })
          await refresh()
          return showLists()
        }
        const { id, version } = current
        data.webForm = fields.length || data.formTitle.trim() ? { title: data.formTitle, fields } : null
        for (const name of ['comments', 'noindex', 'menu']) data[name] = form.elements[name].checked
        for (const name of ['start', 'end']) if (data[name]) data[name] = new Date(data[name]).toISOString()
        await api(id ? 'cms/pages/' + id : 'cms/pages', id ? 'PUT' : 'POST', {
          ...data, position: Number(data.position), parent: Number(data.parent), site: site.id,
          status, version, blocks: readBlocks(),
          poll: data.question.trim() || data.answers.trim() ? {
            question: data.question, answers: data.answers.trim().split('\n'), closed: form.elements.closed.checked,
          } : null,
        })
        await reload('Страница сохранена.')
      })
    }
    tree()
  }
  return { matches, links, view, admin }
})()
