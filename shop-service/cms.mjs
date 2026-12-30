
export function cmsPath(path) {
  if (/^\/(?:sites\/[a-z0-9-]{1,80}\/)?list\/[a-z0-9-]{1,80}$/.test(path)) return true
  return /^\/(?:sites\/[a-z0-9-]{1,80}(?:\/(?:news|blog|forum|search|page\/[a-z0-9-]{1,80}))?|news|blog|forum|search|page\/[a-z0-9-]{1,80})$/.test(path)
}

export function escape(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function renderBlock({ type, text, href }) {
  const copy = escape(text)
  if (type === 'list') return '<ul>' + copy.split('\n').map(line => '<li>' + line + '</li>').join('') + '</ul>'
  if (type === 'link') return `<a class="button" href="${escape(href)}">${copy}</a>`
  if (type === 'image') return `<img src="${escape(href)}" alt="${copy}">`
  return `<${type}>${copy.replaceAll('\n', '<br>')}</${type}>`
}

function renderForm(page) {
  const { title, fields } = page.webForm
  return `<form method="post" data-submission="${page.id}" data-version="${page.version}" data-site="${page.site}">
    <h2>${escape(title)}</h2>
    ${fields.map(({ label, type, required }, i) => {
      const attrs = `name="field${i}" ${required ? 'required' : ''}`
      return `<label>${escape(label)}${required ? ' *' : ''}${type === 'textarea' ?
        `<textarea ${attrs} maxlength="2000"></textarea>` : `<input type="${type}" ${attrs} maxlength="250">`}</label>`
    }).join('')}
    <p>Ответы видны владельцу сайта. Звёздочкой отмечены обязательные поля.</p>
    <button>Отправить заявку</button></form>`
}

function discussion(db, page) {
  const rows = db.prepare("SELECT author,text,created FROM cms_comments WHERE page=? AND state='approved' ORDER BY id").all(page.id)
  return `<section><h2>Обсуждение · ${rows.length}</h2>
    ${rows.map(c => `<div class="line"><strong>${escape(c.author)}</strong> · ${c.created.slice(0, 10)}
      <p class="copy">${escape(c.text)}</p></div>`).join('')}
    <form data-comment="${page.id}" data-site="${page.site}">
      <label>Ваше имя<input required maxlength="80" name="author"></label>
      <label>Комментарий<textarea required maxlength="2000" rows="3" name="text"></textarea></label>
      <p>Имя и комментарий станут общедоступны после проверки.</p>
      <button>Отправить на проверку</button></form></section>`
}

export function renderContent(db, path, params = new URLSearchParams()) {
  const parts = path.split('/').slice(1)
  const list = sites(db)
  const site = parts[0] === 'sites' ? list.find(s => s.slug === parts[1]) : list[0]
  if (!site) return null
  const base = site.slug ? '/sites/' + site.slug : ''
  const [, section, slug] = path.slice(base.length).split('/')
  const rows = visible(db, site.id)
  const page = section === 'page' ? rows.find(p => p.slug === slug) : undefined
  if (section === 'page' && !page) return null
  const link = p => `<a href="${base}/page/${p.slug}">${escape(p.title)}</a>`
  const lists = publicLists(db, site.id)
  const nav = [
    `<a href="${base || '/'}">${escape(site.name)}</a>`,
    ...rows.filter(p => !p.parent && p.menu && p.kind === 'page').map(link),
    ...lists.map(l => `<a href="${base}/list/${l.slug}">${escape(l.name)}</a>`),
    ...['news', 'blog', 'forum'].filter(k => rows.some(p => p.kind === k))
      .map(k => `<a href="${base}/${k}">${kinds[k]}</a>`),
    `<a href="${base}/search">Поиск</a>`,
  ].join('')
  let title = site.name
  let html = ''
  if (section === 'list') {
    const entry = lists.find(l => l.slug === slug)
    if (!entry) return null
    title = entry.name
    html = renderList(db, entry.id, base + '/list/' + slug, params)
  } else if (page) {
    title = page.title
    const parents = ancestors(new Map(rows.map(p => [p.id, p])), page)
    const children = rows.filter(p => p.parent === page.id && p.menu)
    const translations = page.translation ? rows.filter(p => p.translation === page.translation && p.id !== page.id) : []
    html = `<article lang="${page.lang}" class="cms-${page.layout}">
      ${translations.length ? `<nav aria-label="Другие языки">${translations.map(p =>
        `<a lang="${p.lang}" hreflang="${p.lang}" href="${base}/page/${p.slug}">${p.lang.toUpperCase()} · ${escape(p.title)}</a>`).join('')}</nav>` : ''}
      ${parents.length ? `<nav aria-label="Путь">${parents.map(link).join(' / ')}</nav>` : ''}
      ${page.kind === 'page' ? '' : `<p><a href="${base}/${page.kind}">${kinds[page.kind]}</a> · ${(page.start || page.created).slice(0, 10)}</p>`}
      <h1>${escape(title)}</h1>${page.blocks.map(renderBlock).join('')}
      ${children.length ? `<nav aria-label="В разделе">${children.map(link).join('')}</nav>` : ''}
    </article>${page.webForm ? renderForm(page) : ''}${page.poll ? renderPoll(db, page) : ''}${page.comments ? discussion(db, page) : ''}`
  } else {
    const searching = section === 'search'
    const query = (params.get('q') ?? '').trim().slice(0, 200).toWellFormed()
    const terms = query.toLowerCase().split(/\s+/)
    const match = text => terms.every(term => text.toLowerCase().includes(term))
    title = searching ? 'Поиск по сайту' : kinds[section] ?? site.name
    html = `<h1>${escape(title)}</h1>`
    if (searching) html += `<form method="get" action="${base}/search" data-search>
      <label>Что найти<input name="q" type="search" maxlength="200" value="${escape(query)}" required></label><button>Найти</button></form>`
    const found = rows.filter(p => searching ? query && match([p.title, p.text, p.keywords].join(' ')) :
      section ? p.kind === section : !p.parent && p.menu)
    if (section && !searching) found.sort((a, b) => (b.start || b.created).localeCompare(a.start || a.created) || b.id - a.id)
    const results = found.map(p => `<article><h2>${link(p)}</h2>
      <p>${escape(searching ? p.text.slice(0, 180) : p.description || p.text.slice(0, 180))}</p></article>`)
    if (searching && query) {
      for (const l of lists) {
        if (match(l.name) || records(db, l.id, params, true).rows.length) {
          const suffix = match(l.name) ? '' : '?q=' + encodeURIComponent(query)
          results.push(`<article><h2><a href="${base}/list/${l.slug}${suffix}">${escape(l.name)}</a></h2></article>`)
        }
      }
      for (const p of db.prepare('SELECT id,name,description,category FROM products WHERE active=1').all()) {
        if (match([p.name, p.description, p.category].join(' '))) results.push(
          `<article><h2><a href="/product/${p.id}">${escape(p.name)}</a></h2><p>${escape(p.description.slice(0, 180))}</p></article>`)
      }
    }
    html += results.join('') || (searching && !query ? '' : '<p>Нет материалов.</p>')
    if (!section) html += list.filter(s => s.id !== site.id)
      .map(s => `<a href="${s.slug ? '/sites/' + s.slug : '/'}">${escape(s.name)}</a>`).join('')
  }
  return {
    title: page?.seo || (title === site.name ? title : title + ' — ' + site.name),
    description: page?.description || page?.text.slice(0, 160) || '',
    keywords: page?.keywords || '', noindex: page?.noindex || section === 'search' || section === 'list' && params.has('q'),
    html: `<div class="cms cms-${site.theme}"><nav aria-label="Разделы сайта">${nav}</nav>${html}</div>`,
  }
}

export function publicSites(db) {
  return sites(db).filter(s => s.id !== 1)
}

// #1278. Keep legacy page rows and their public API valid after migration.
export function initCms(db, name) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cms_lists (
      id INTEGER PRIMARY KEY AUTOINCREMENT, site INTEGER NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL,
      fields TEXT NOT NULL, published INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1, UNIQUE(site, slug)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cms_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT, list INTEGER NOT NULL, payload TEXT NOT NULL,
      published INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE INDEX IF NOT EXISTS cms_records_page ON cms_records(list,published,id);
    CREATE INDEX IF NOT EXISTS cms_records_admin ON cms_records(list,id);
    CREATE VIRTUAL TABLE IF NOT EXISTS cms_index USING fts5(content);
    CREATE TRIGGER IF NOT EXISTS cms_record_insert AFTER INSERT ON cms_records BEGIN
      INSERT INTO cms_index(rowid,content) VALUES(new.id,new.payload);
    END;
    CREATE TRIGGER IF NOT EXISTS cms_record_edit AFTER UPDATE OF payload ON cms_records BEGIN
      DELETE FROM cms_index WHERE rowid=old.id;
      INSERT INTO cms_index(rowid,content) VALUES(new.id,new.payload);
    END;
    CREATE TRIGGER IF NOT EXISTS cms_record_delete AFTER DELETE ON cms_records BEGIN
      DELETE FROM cms_index WHERE rowid=old.id;
    END;
    CREATE TABLE IF NOT EXISTS cms_sites (
      id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, theme TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cms_comments (
      id INTEGER PRIMARY KEY, page INTEGER NOT NULL, author TEXT NOT NULL, text TEXT NOT NULL,
      state TEXT NOT NULL, created TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS cms_discussion ON cms_comments(page,state);
    CREATE TABLE IF NOT EXISTS cms_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, site INTEGER NOT NULL, page INTEGER NOT NULL,
      title TEXT NOT NULL, answers TEXT NOT NULL, created TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cms_votes (
      page INTEGER NOT NULL, voter TEXT NOT NULL, choice INTEGER NOT NULL,
      PRIMARY KEY (page,voter)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cms_history (
      page INTEGER NOT NULL, version INTEGER NOT NULL, snapshot TEXT NOT NULL, saved TEXT NOT NULL,
      PRIMARY KEY (page,version)
    ) STRICT;
  `)
  if (!db.prepare('PRAGMA table_info(pages)').all().some(c => c.name === 'details')) {
    db.exec("ALTER TABLE pages ADD COLUMN details TEXT NOT NULL DEFAULT '{}'")
  }
  db.prepare("INSERT INTO cms_sites VALUES (1,'',?,'light') ON CONFLICT(id) DO UPDATE SET name=excluded.name").run(name)
}

const kinds = { page: 'Страницы', news: 'Новости', blog: 'Блог', forum: 'Форум' }
const defaults = {
  parent: 0, position: 0, kind: 'page', layout: 'article', status: 'published',
  start: '', end: '', seo: '', description: '', keywords: '', noindex: false,
  comments: false, menu: true, version: 1, lang: 'ru', translation: '',
}
function sites(db) {
  return db.prepare('SELECT * FROM cms_sites ORDER BY id').all()
}

function pages(db) {
  return db.prepare('SELECT * FROM pages ORDER BY id').all().map(row => {
    // Prefix secondary site slugs in storage to retain the original unique constraint.
    const [first, second] = row.slug.split('/')
    return { ...defaults, id: row.id, title: row.title, text: row.text, slug: second ?? first,
      site: second ? Number(first) : 1, blocks: [{ type: 'p', text: row.text }], ...JSON.parse(row.details) }
  }).sort((a, b) => a.position - b.position || a.id - b.id)
}

function ancestors(all, page) {
  const result = []
  while (page.parent) {
    page = all.get(page.parent)
    if (!page || result.includes(page) || result.length >= 32) return null
    result.unshift(page)
  }
  return result
}

function visible(db, site) {
  const now = new Date().toISOString()
  const rows = pages(db).filter(p => p.site === site && p.status === 'published' &&
    p.start <= now && (!p.end || p.end > now))
  const index = new Map(rows.map(p => [p.id, p]))
  return rows.filter(p => ancestors(index, p))
}

export function sitemapPaths(db) {
  const paths = []
  for (const site of sites(db)) {
    const base = site.id === 1 ? '' : '/sites/' + site.slug
    paths.push(base || '/')
    for (const l of publicLists(db, site.id)) paths.push(base + '/list/' + l.slug)
    for (const page of visible(db,site.id)) if (!page.noindex) paths.push(base + '/page/' + page.slug)
  }
  for (const row of db.prepare('SELECT id FROM products WHERE active=1').all()) paths.push('/product/' + row.id)
  return paths
}

export function publicPages(db) {
  return visible(db, 1).map(({ id, title, text, slug, parent, kind, menu }) => ({
    id, title, text, slug, ...(parent || kind !== 'page' || !menu ? { parent, kind, menu } : {}),
  }))
}

function field(value, max, check, optional = false) {
  check(typeof value === 'string' && value.length <= max && (optional || value.trim()), 'Проверьте заполнение и длину полей.')
  return value.trim()
}

function address(value, check) {
  const slug = field(value, 80, check)
  check(/^[a-z0-9-]+$/.test(slug), 'Для адреса используйте латинские строчные буквы, цифры и дефис.')
  return slug
}

function validateBlocks(data, check) {
  const blocks = data.blocks ?? [{ type: 'p', text: data.text }]
  check(Array.isArray(blocks) && blocks.length > 0 && blocks.length <= 100, 'Добавьте от 1 до 100 блоков.')
  return blocks.map(block => {
    const type = block?.type
    check(['p', 'h2', 'h3', 'blockquote', 'list', 'link', 'image'].includes(type), 'Неизвестный блок.')
    const text = field(block.text, 20000, check)
    if (type === 'link') {
      const href = field(block.href, 500, check)
      check(/^\/(?!\/)[^\\\s]*$/.test(href) || /^https:\/\/[^\s]+$/.test(href) && URL.canParse(href), 'Нужна ссылка от корня или HTTPS.')
      return { type, text, href }
    }
    if (type === 'image') {
      const href = field(block.href, 64, check)
      check(/^\/photo\/[1-9]\d{0,15}\.jpg$/.test(href), 'Укажите путь к фото товара вида /photo/1.jpg.')
      return { type, text, href }
    }
    return { type, text }
  })
}

// Only independent root drafts, without parents or translations. Each insert sees
// previous slugs via SQLite. The site tree cannot change during this transaction.
export function draftWriter(db) {
  const rows = pages(db)
  return (title, slug, text, check) =>
    editPage(db, 0, { title, slug, text, status: 'draft' }, check, false, rows)
}

export function editPage(db, id, data, check, legacy = true, rows = pages(db)) {
  const current = rows.find(p => p.id === id)
  if (id) check(current && (!legacy || current.site === 1), 'Страница не найдена.', 404)
  if (legacy && current) check(current.status === 'published' && !current.start && !current.end &&
    current.kind === 'page' && !current.parent && current.blocks.length === 1 && current.blocks[0].type === 'p',
    'Измените эту страницу в редакторе сайта.', 409)
  if (!data) {
    check(!rows.some(p => p.parent === id), 'Сначала перенесите вложенные страницы.', 409)
    db.prepare('DELETE FROM cms_comments WHERE page=?').run(id)
    db.prepare('DELETE FROM cms_votes WHERE page=?').run(id)
    db.prepare('DELETE FROM cms_history WHERE page=?').run(id)
    db.prepare('DELETE FROM pages WHERE id=?').run(id)
    return { ok: true }
  }
  const options = legacy ? current ?? defaults : { ...defaults, ...data }
  const site = options.site ?? 1
  check(sites(db).some(s => s.id === site) && (!current || current.site === site), 'Проверьте сайт.')
  if (current && !legacy) check(data.version === current.version, 'Страница изменилась. Обновите список.', 409)
  const title = field(data.title, 120, check)
  const slug = address(data.slug, check)
  check(!rows.some(p => p.slug === slug && p.site === site && p.id !== id), 'Адрес уже занят.', 409)
  const blocks = validateBlocks(legacy ? { text: data.text } : data, check)
  const text = field(blocks.map(b => b.text).join('\n'), 20000, check)
  const { parent, position, kind, layout, status, menu, comments, noindex } = options
  check(Number.isInteger(position) && Math.abs(position) <= 100000 && Number.isSafeInteger(parent) && parent >= 0,
    'Проверьте раздел и порядок сортировки.')
  check(typeof kind === 'string' && Object.hasOwn(kinds, kind) && ['article', 'wide', 'cover'].includes(layout) &&
    ['draft', 'published'].includes(status) && [menu, comments, noindex].every(v => typeof v === 'boolean'),
    'Проверьте вид и статус страницы.')
  const index = new Map(rows.filter(p => p.site === site).map(p => [p.id, p]))
  index.set(id, { id, parent })
  for (const page of index.values()) check(ancestors(index, page), 'Раздел не найден, зациклен или глубже 32 уровней.')
  function date(value) {
    if (value === '') return ''
    check(typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value)), 'Проверьте дату.')
    return new Date(value).toISOString()
  }
  const start = date(options.start)
  const end = date(options.end)
  check(!end || start < end, 'Окончание публикации должно быть позже начала.')
  const version = (current?.version ?? 0) + 1
  const lang = field(options.lang, 12, check).toLowerCase()
  check(/^[a-z]{2,3}(-[a-z]{2})?$/.test(lang), 'Код языка должен быть в формате ru или en-gb.')
  const translation = options.translation === '' ? '' : address(options.translation, check)
  check(!translation || !rows.some(p => p.site === site && p.id !== id && p.lang === lang && p.translation === translation),
    'В этой группе уже есть страница на выбранном языке.', 409)
  let webForm = null
  if (options.webForm) {
    const { fields } = options.webForm
    check(Array.isArray(fields) && fields.length >= 1 && fields.length <= 15, 'Добавьте от 1 до 15 полей.')
    webForm = { title: field(options.webForm.title, 120, check), fields: fields.map(item => {
      check(['text', 'textarea', 'email', 'tel'].includes(item?.type) && typeof item.required === 'boolean',
        'Проверьте тип поля и обязательность.')
      return { type: item.type, required: item.required, label: field(item.label, 100, check) }
    }) }
  }
  let poll = null
  if (options.poll) {
    const question = field(options.poll.question, 200, check)
    const answers = options.poll.answers
    check(Array.isArray(answers) && answers.length >= 2 && answers.length <= 12, 'Нужно от 2 до 12 вариантов ответа.')
    poll = { question, answers: answers.map(a => field(a, 120, check)), closed: options.poll.closed === true }
    check(new Set(poll.answers).size === answers.length, 'Ответы не должны повторяться.')
  }
  if (current?.poll && (current.poll.question !== poll?.question ||
      JSON.stringify(current.poll.answers) !== JSON.stringify(poll?.answers))) {
    check(!db.prepare('SELECT 1 FROM cms_votes WHERE page=?').get(id),
      'У опроса есть голоса. Закройте опрос и создайте новый на другой странице.', 409)
  }
  const details = JSON.stringify({
    lang, translation, webForm,
    parent, position, kind, layout, status, menu, comments, noindex, blocks, start, end, version, poll,
    seo: field(options.seo, 160, check, true), description: field(options.description, 500, check, true),
    keywords: field(options.keywords, 250, check, true), created: current?.created ?? new Date().toISOString(),
  })
  const key = site === 1 ? slug : site + '/' + slug
  if (current) {
    db.prepare('INSERT INTO cms_history VALUES (?,?,?,?)').run(id, current.version, JSON.stringify(current), new Date().toISOString())
    db.prepare('UPDATE pages SET title=?,slug=?,text=?,details=? WHERE id=?').run(title, key, text, details, id)
  } else {
    id = db.prepare('INSERT INTO pages (title,slug,text,details) VALUES (?,?,?,?)').run(title, key, text, details).lastInsertRowid
  }
  return { id, version }
}

function editSite(db, id, data, check) {
  const current = sites(db).find(s => s.id === id)
  if (id) check(current, 'Сайт не найден.', 404)
  const name = id === 1 ? current.name : field(data.name, 120, check)
  const slug = id === 1 ? '' : address(data.slug, check)
  check(['light', 'ink', 'forest'].includes(data.theme), 'Выберите тему.')
  check(!sites(db).some(s => s.id !== id && s.slug === slug), 'Адрес уже занят.', 409)
  if (id) db.prepare('UPDATE cms_sites SET name=?,slug=?,theme=? WHERE id=?').run(name, slug, data.theme, id)
  else id = db.prepare('INSERT INTO cms_sites(name,slug,theme) VALUES (?,?,?)').run(name, slug, data.theme).lastInsertRowid
  return { id }
}

function totals(db, page) {
  const results = page.poll.answers.map(() => 0)
  for (const row of db.prepare('SELECT choice,COUNT(*) AS n FROM cms_votes WHERE page=? GROUP BY choice').all(page.id)) {
    results[row.choice] = row.n
  }
  return results
}

function renderPoll(db, page) {
  const counts = totals(db, page)
  const { question, answers, closed } = page.poll
  return `<form data-poll="${page.id}" data-version="${page.version}" data-site="${page.site}">
    <h2>${escape(question)}</h2>
    ${answers.map((answer, i) => `<label class="cms-check">
      ${closed ? '' : `<input required type="radio" name="choice" value="${i}">`}
      ${escape(answer)} · ${counts[i]}</label>`).join('')}
    <p>Всего голосов · ${counts.reduce((a, b) => a + b, 0)}</p>
    ${closed ? '<p>Опрос завершён</p>' : '<button>Проголосовать</button>'}</form>`
}

export async function cmsApi(db, req, { pathname, searchParams }, { body, check, transaction, role }) {
  const method = req.method
  const listRoute = /^\/api\/cms\/lists(?:\/([1-9]\d{0,15})(?:\/(records)(?:\/([1-9]\d{0,15}))?)?)?$/.exec(pathname)
  if (listRoute) {
    check(role === 'owner' || role === 'editor', 'Доступ ограничен.', 403)
    const [, key, items, record] = listRoute
    const id = Number(key || 0)
    if (method === 'GET') {
      if (!id) return db.prepare('SELECT * FROM cms_lists ORDER BY id').all().map(parseList)
      const list = parseList(db.prepare('SELECT * FROM cms_lists WHERE id=?').get(id))
      check(list && !record, 'Список не найден.', 404)
      return items ? { list, ...records(db, id, searchParams, false) } : list
    }
    const editing = items ? record : key
    check(editing ? ['PUT', 'DELETE'].includes(method) : method === 'POST', 'Метод недоступен.', 405)
    const data = method === 'DELETE' ? null : await body(req)
    return transaction(db, () => items ? editRecord(db, id, Number(record || 0), data, check) : editList(db, id, data, check))
  }
  if (pathname === '/api/submissions' && method === 'POST') {
    const data = await body(req, 128 * 1024)
    return transaction(db, () => {
      const p = visible(db, data.site ?? 1).find(p => p.id === data.page && p.webForm)
      check(p, 'Форма недоступна.', 404)
      check(p.version === data.version, 'Форма изменилась. Обновите страницу.', 409)
      check(Array.isArray(data.answers) && data.answers.length === p.webForm.fields.length, 'Проверьте ответы.')
      const answers = p.webForm.fields.map(({ label, type, required }, i) => {
        const value = field(data.answers[i], type === 'textarea' ? 2000 : 250, check, !required)
        if (value && type === 'email') check(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value), 'Проверьте почту.')
        if (value && type === 'tel') check(/^[+() 0-9-]+$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, '')), 'Проверьте телефон.')
        return { label, value }
      })
      check(answers.some(a => a.value), 'Заполните хотя бы одно поле.')
      db.prepare('INSERT INTO cms_submissions(site,page,title,answers,created) VALUES (?,?,?,?,?)')
        .run(p.site, p.id, p.title + ' · ' + p.webForm.title, JSON.stringify(answers), new Date().toISOString())
      return { ok: true }
    })
  }
  const inbox = /^\/api\/cms\/submissions(?:\/([1-9]\d{0,15}))?$/.exec(pathname)
  if (inbox) {
    check(role === 'owner', 'Только для владельца.', 403)
    if (method === 'GET' && !inbox[1]) return db.prepare('SELECT * FROM cms_submissions ORDER BY id DESC').all()
      .map(row => ({ ...row, answers: JSON.parse(row.answers) }))
    check(method === 'DELETE' && inbox[1], 'Метод недоступен.', 405)
    check(db.prepare('DELETE FROM cms_submissions WHERE id=?').run(inbox[1]).changes, 'Заявка не найдена.', 404)
    return { ok: true }
  }
  if (method === 'GET' && pathname === '/api/content') {
    const path = searchParams.get('path') ?? ''
    const result = cmsPath(path) && renderContent(db, path, searchParams)
    check(result, 'Страница не найдена.', 404)
    return result
  }
  if (pathname === '/api/votes' && method === 'POST') {
    const data = await body(req, 2048)
    return transaction(db, () => {
      const page = visible(db, data.site ?? 1).find(p => p.id === data.page && p.poll)
      check(page, 'Опрос недоступен.', 404)
      check(!page.poll.closed && page.version === data.version, 'Опрос изменён или завершён.', 409)
      check(Number.isInteger(data.choice) && data.choice >= 0 && data.choice < page.poll.answers.length,
        'Выберите ответ.')
      const voter = field(data.voter, 36, check)
      check(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(voter), 'Проверьте код участника.')
      check(db.prepare('INSERT OR IGNORE INTO cms_votes VALUES (?,?,?)').run(page.id, voter, data.choice).changes,
        'Ваш голос уже учтён.', 409)
      return { html: renderPoll(db, page) }
    })
  }
  if (pathname === '/api/comments' && method === 'POST') {
    const data = await body(req, 16384)
    return transaction(db, () => {
      const page = visible(db, data.site ?? 1).find(p => p.id === data.page && p.comments)
      check(page, 'Обсуждение недоступно.', 404)
      const author = field(data.author, 80, check)
      const text = field(data.text, 2000, check)
      db.prepare("INSERT INTO cms_comments(page,author,text,state,created) VALUES (?,?,?,'pending',?)")
        .run(page.id, author, text, new Date().toISOString())
      return { ok: true }
    })
  }
  if (method === 'GET' && pathname === '/api/cms') {
    const rows = pages(db)
    for (const row of rows) if (row.poll) row.counts = totals(db, row)
    return { owner: role === 'owner', sites: sites(db), pages: rows, comments: db.prepare('SELECT * FROM cms_comments ORDER BY id DESC').all() }
  }
  const route = /^\/api\/cms\/(pages|sites|comments|history)(?:\/([1-9]\d{0,15}))?$/.exec(pathname)
  check(route, 'Не найдено.', 404)
  const [, type, key] = route
  const id = Number(key ?? 0)
  if (type === 'history') {
    check(id && method === 'GET', 'Метод недоступен.', 405)
    return db.prepare('SELECT snapshot,saved FROM cms_history WHERE page=? ORDER BY version DESC').all(id)
      .map(r => ({ ...JSON.parse(r.snapshot), saved: r.saved }))
  }
  if (type === 'comments') {
    check(id && method === 'PATCH', 'Метод недоступен.', 405)
    const { state } = await body(req)
    check(['approved', 'rejected', 'pending'].includes(state), 'Выберите решение.')
    check(db.prepare('UPDATE cms_comments SET state=? WHERE id=?').run(state, id).changes, 'Комментарий не найден.', 404)
    return { ok: true }
  }
  check(id ? method === 'PUT' || type === 'pages' && method === 'DELETE' : method === 'POST', 'Метод недоступен.', 405)
  const data = method === 'DELETE' ? null : await body(req, 256 * 1024)
  return transaction(db, () => type === 'sites' ? editSite(db, id, data, check) : editPage(db, id, data, check, false))
}

export function publicLists(db, site = 1) {
  return db.prepare('SELECT id,name,slug FROM cms_lists WHERE site=? AND published=1 ORDER BY id').all(site)
}

function parseList(row) {
  return row && { ...row, fields: JSON.parse(row.fields), published: Boolean(row.published) }
}

function records(db, id, params, published) {
  const q = (params.get('q') || '').trim().slice(0, 200).toWellFormed()
  const page = Math.max(1, Math.min(10000000, Math.floor(Number(params.get('page'))) || 1))
  const terms = (q.match(/[\p{L}\p{N}]+/gu) || []).slice(0, 12)
  let sql = 'SELECT id,payload,published,version FROM cms_records WHERE list=?'
  const args = [id]
  if (published) sql += ' AND published=1'
  if (terms.length) {
    sql += ' AND id IN (SELECT rowid FROM cms_index WHERE cms_index MATCH ?)'
    args.push(terms.map(t => '"' + t + '"*').join(' AND '))
  } else if (q) sql += ' AND 0'
  const rows = db.prepare(sql + ' ORDER BY id DESC LIMIT 21 OFFSET ?').all(...args, (page - 1) * 20)
  return { q, page, more: rows.length > 20, rows: rows.slice(0, 20).map(r => ({
    id: r.id, values: JSON.parse(r.payload), version: r.version, published: Boolean(r.published),
  })) }
}

function renderList(db, id, path, params) {
  const list = parseList(db.prepare('SELECT * FROM cms_lists WHERE id=?').get(id))
  const { q, page, more, rows } = records(db, id, params, true)
  const href = n => path + '?page=' + n + (q ? '&amp;q=' + encodeURIComponent(q) : '')
  return `<h1>${escape(list.name)}</h1>
    <form action="${path}" data-search><label>Поиск по списку<input type="search" name="q" maxlength="200" value="${escape(q)}"></label><button>Найти</button></form>
    ${rows.map(row => `<article>${row.values.map((v, i) => v === '' ? '' :
      `<p class="copy"><strong>${escape(list.fields[i].label)}</strong> · ${escape(v)}</p>`).join('')}</article>`).join('') || '<p>Записей нет.</p>'}
    <nav aria-label="Страницы списка">${page > 1 ? `<a href="${href(page - 1)}">Назад</a>` : ''}
      Страница ${page} ${more ? `<a href="${href(page + 1)}">Далее</a>` : ''}</nav>`
}

function editList(db, id, data, check) {
  const old = parseList(db.prepare('SELECT * FROM cms_lists WHERE id=?').get(id))
  if (id) check(old, 'Список не найден.', 404)
  const filled = id && db.prepare('SELECT 1 FROM cms_records WHERE list=? LIMIT 1').get(id)
  if (!data) {
    check(!filled, 'Сначала удалите записи.', 409)
    db.prepare('DELETE FROM cms_lists WHERE id=?').run(id)
    return { ok: true }
  }
  const { site, fields, published } = data
  check(sites(db).some(s => s.id === site) && (!old || old.site === site), 'Проверьте сайт.')
  check(!old || old.version === data.version, 'Настройки списка изменились.', 409)
  const name = field(data.name, 120, check)
  const slug = address(data.slug, check)
  check(!db.prepare('SELECT 1 FROM cms_lists WHERE site=? AND slug=? AND id<>?').get(site, slug, id), 'Адрес занят.', 409)
  check(typeof published === 'boolean' && Array.isArray(fields) && fields.length && fields.length <= 20,
    'Укажите публичность и от 1 до 20 полей.')
  const schema = fields.map(f => {
    check(['text', 'number', 'date', 'textarea'].includes(f?.type) && typeof f.required === 'boolean', 'Проверьте тип поля.')
    return { label: field(f.label, 80, check), type: f.type, required: f.required }
  })
  check(new Set(schema.map(f => f.label.toLowerCase())).size === schema.length, 'Названия полей повторяются.')
  if (filled) {
    check(old.fields.every((f, i) => schema[i]?.type === f.type && schema[i].required === f.required) &&
      schema.slice(old.fields.length).every(f => !f.required), 'Можно переименовать поля или добавить необязательные в конец.', 409)
  }
  const args = [name, slug, JSON.stringify(schema), Number(published)]
  if (old) db.prepare('UPDATE cms_lists SET name=?,slug=?,fields=?,published=?,version=version+1 WHERE id=?').run(...args, id)
  else id = db.prepare('INSERT INTO cms_lists(name,slug,fields,published,site) VALUES (?,?,?,?,?)').run(...args, site).lastInsertRowid
  return { id }
}

function editRecord(db, listId, id, data, check) {
  const list = parseList(db.prepare('SELECT * FROM cms_lists WHERE id=?').get(listId))
  check(list, 'Список не найден.', 404)
  const old = db.prepare('SELECT version FROM cms_records WHERE list=? AND id=?').get(listId, id)
  if (id) check(old, 'Запись не найдена.', 404)
  if (!data) {
    db.prepare('DELETE FROM cms_records WHERE id=?').run(id)
    return { ok: true }
  }
  check(data.listVersion === list.version && (!old || data.version === old.version), 'Данные изменились. Обновите список.', 409)
  check(typeof data.published === 'boolean' && Array.isArray(data.values) && data.values.length === list.fields.length,
    'Проверьте состав записи.')
  const values = list.fields.map(({ type, required }, i) => {
    const value = field(data.values[i], type === 'textarea' ? 2000 : 250, check, !required)
    if (value && type === 'number') check(/^-?\d+(\.\d+)?$/.test(value) && Number.isFinite(Number(value)), 'Проверьте число.')
    if (value && type === 'date') check(/^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value, 'Проверьте дату.')
    return value
  })
  check(values.some(Boolean), 'Заполните хотя бы одно поле.')
  const args = [JSON.stringify(values), Number(data.published)]
  if (old) db.prepare('UPDATE cms_records SET payload=?,published=?,version=version+1 WHERE id=?').run(...args, id)
  else id = db.prepare('INSERT INTO cms_records(payload,published,list) VALUES (?,?,?)').run(...args, listId).lastInsertRowid
  return { id }
}
