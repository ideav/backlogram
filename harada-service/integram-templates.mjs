export const screens = {
  today: 'Сегодня', map: 'Карта', progress: 'Прогресс', reviews: 'Обзор', settings: 'Настройки',
}

// The template parser treats braces as placeholders. Ship JS and CSS as separate files.
function workspace() {
  const el = document.querySelector('[data-harada]')
  const page = el.dataset.harada
  const db = location.pathname.split('/')[1]
  const get = async path => {
    const response = await fetch('/' + db + '/' + path, { credentials: 'same-origin' })
    if (!response.ok) throw new Error()
    const data = await response.json()
    if (!Array.isArray(data) || data[0]?.error) throw new Error()
    return data
  }
  const append = (tag, text) => {
    const node = document.createElement(tag)
    node.textContent = text
    el.append(node)
    return node
  }
  const yes = v => Boolean(v && v !== '0' && v !== 'false')
  async function render() {
    const [settings] = await get('object/' + encodeURIComponent('Настройка оформления') + '?JSON_OBJ&NAMED')
    el.dataset.palette = settings['Палитра']
    el.dataset.view = settings['Настройка оформления']
    if (page === 'settings') {
      append('p', 'Вид карты — ' + settings['Настройка оформления'])
      append('p', 'Палитра — ' + ['Сакура', 'Индиго', 'Матча', 'Закат', 'Тушь и бумага', 'Ночь'][settings['Палитра']])
      return
    }
    const report = name => get('report/harada_' + name + '?JSON_KV=1&LIMIT=1000')
    const rows = await report(page)
    const now = new Date()
    const today = new Intl.DateTimeFormat('ru-RU').format(now)
    const day = String(now.getDay() || 7)
    if (page === 'map' && rows.length) append('h3', rows[0]['Карта'])
    if (page === 'progress') {
      for (const row of await report('goal')) {
        if (row['Замер']) append('p', row['Замер'] + ' · ' + row['Замер — Значение замера'])
      }
    }
    const groups = new Map()
    for (const r of rows) {
      if (page === 'reviews') {
        if (r['Обзор']) append('p', [r['Обзор'], r['Обзор — Получилось'], r['Обзор — Мешало'], r['Обзор — Изменить']].join(' · '))
        continue
      }
      if (yes(r['Направление — В архиве']) || yes(r['Действие — В архиве'])) continue
      if (page === 'today') {
        const period = r['Действие — Периодичность']
        const scheduled = String(r['Действие — Дата действия']).split('.').reverse().join('-')
        const iso = today.split('.').reverse().join('-')
        const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
        const due = period === 'monthly'
          ? iso >= scheduled && now.getDate() === Math.min(lastDay, +scheduled.slice(-2))
          : period === 'once' ? iso === scheduled : String(r['Действие — Дни недели']).split(',').includes(day)
        if (!yes(r['Действие — В фокусе']) || !due) continue
      }
      if (page === 'progress' && !r['Отметка']) continue
      const name = r['Направление']
      if (!groups.has(name)) groups.set(name, new Map())
      const items = groups.get(name)
      const key = r['Действие — Ключ Харады'] + (page === 'progress' ? r['Отметка'] : '')
      if (page === 'today' && r['Отметка'] !== today && items.has(key)) continue
      const marked = page === 'progress' || (page === 'today' && r['Отметка'] === today)
      const status = marked ? (yes(r['Отметка — Выполнено']) ? '✓ ' : '× ') : ''
      items.set(key, status + (page === 'progress' ? r['Отметка'] + ' · ' : '') + r['Действие'])
    }
    for (const [name, items] of groups) {
      append('h4', name)
      for (const item of items.values()) append('p', item)
    }
    if (!el.children.length) append('p', 'Пока нет записей')
  }
  render().catch(() => append('p', 'Не удалось прочитать данные. Проверьте доступ.'))
}

const palettes = [
  ['#FFF7F8', '#2B1F23', '#A8325A', '#F2A7B8'], ['#F5F7FC', '#171C2E', '#2F3E8F', '#8EA2F0'],
  ['#F6F8F1', '#1F261B', '#3F6B2A', '#A9C77D'], ['#FFF8F1', '#2D2016', '#A14A12', '#F5B455'],
  ['#FAF7F0', '#1C1B19', '#33302B', '#C0392B'], ['#12141A', '#E9ECF3', '#8AB4FF', '#FFC46B'],
]
export function assets() {
  const css = palettes.map(([bg, fg, main, accent], index) =>
    '[data-harada][data-palette="' + index + '"]{--bg:' + bg + ';--fg:' + fg + ';--main:' + main + ';--accent:' + accent + '}'
  ).join('\n') + '\n[data-harada]{background:var(--bg);color:var(--fg);padding:1rem;overflow-wrap:anywhere}' +
    '[data-harada] h4{color:var(--main);border-bottom:2px solid var(--accent)}'
  return [
    { folder: 'download', name: 'harada.css', content: css },
    { folder: 'download', name: 'harada.js', content: '(' + workspace.toString() + ')()' },
    ...Object.entries(screens).map(([page, label]) => ({
      folder: 'templates', name: 'harada_' + page + '.html',
      content: '<link rel="stylesheet" href="/download/{_global_.z}/harada.css">' +
        '<h2>' + label + '</h2><section data-harada="' + page + '"></section>' +
        '<script src="/download/{_global_.z}/harada.js"></script>',
    })),
  ]
}
