const field = (name, type = 'SHORT') => ({ name, type })
const table = (name, fields, children = [], type = 'SHORT') => ({
  name, type, fields: [...fields, { ...field('Ключ Харады'), key: true }], children,
})
const position = field('Позиция Харады', 'NUMBER')
const archived = field('В архиве', 'BOOLEAN')
const mark = table('Отметка', [field('Выполнено', 'BOOLEAN'), field('Комментарий отметки', 'MEMO')], [], 'DATE')
const action = table('Действие', [
  position, field('Периодичность'), field('Дни недели'), field('В фокусе', 'BOOLEAN'), archived,
  field('Дата действия', 'DATE'), field('История расписания', 'MEMO'),
], [mark])
const direction = table('Направление', [position, archived], [action])
const measurement = table('Замер', [field('Значение замера', 'SIGNED')], [], 'DATE')
const review = table('Обзор', ['Получилось', 'Мешало', 'Изменить'].map(name => field(name, 'MEMO')), [], 'DATE')
const map = table('Карта', [
  field('Показатель'), field('Начальное значение', 'SIGNED'), field('Целевое значение', 'SIGNED'),
  field('Единица цели'), field('Срок цели', 'DATE'), field('Статус цели'),
], [direction, measurement, review])
const style = table('Настройка оформления', [field('Палитра')])
const tables = [map, direction, action, mark, measurement, review, style]

function report(name, sources) {
  const columns = sources.flatMap(({name: table, fields}) => [
    { table, name: table },
    ...fields.filter(f => f.name !== 'Комментарий отметки')
      .map(({name: field}) => ({ table, field, name: table + ' — ' + field })),
  ])
  return { name, columns }
}
const reports = [
  report('harada_map', [map, direction, action]),
  report('harada_today', [direction, action, mark]),
  report('harada_progress', [direction, action, mark]),
  report('harada_goal', [map, measurement]),
  report('harada_reviews', [map, review]),
]
export const roles = { owner: 'harada_owner', mentor: 'harada_mentor' }
export const schema = {
  tables: [map, style], reports,
  roles: Object.entries(roles).map(([key, name]) => ({
    name, grants: [
      ...tables.filter(t => key === 'owner' || t !== mark).map(({name: table}) => ({
        table, level: key === 'owner' ? 'WRITE' : 'READ', delete: key === 'owner' && table === mark.name,
      })),
      ...reports.map(({name: report}) => ({ report, level: 'READ' })),
    ],
  })),
}

const date = iso => iso.split('-').reverse().join('.')
export function planRows(state, previous) {
  const rows = []
  function add(key, parent, source, values) {
    const names = [source.name, ...source.fields.map(f => f.name)]
    const fields = Object.fromEntries([...values, key].map((v, i) => [names[i], String(v)]))
    rows.push({ key, parent, table: source.name, fields })
  }
  const g = state.goal
  add('map', null, map, [g.title, g.metric, g.start, g.target, g.unit, date(g.date), 'Активна'])
  const seen = new Set()
  ;[...state.dirs, ...(state.archive || [])].forEach((d, i) => {
    const parent = 'dir-' + d.id
    if (!seen.has(parent)) {
      add(parent, 'map', direction, [d.name || '—', d.position || i + 1, +!!d.until])
      if (d.until) rows.at(-1).archived = true
      seen.add(parent)
    }
    d.actions.forEach((a, j) => {
      add('action-' + a.id, parent, action, [
        a.text || '—', a.position || j + 1, a.period || 'weekly', (a.days || []).join(','), +a.focus, +!!d.until,
        a.date ? date(a.date) : '', JSON.stringify(a.history || []),
      ])
      if (d.until) rows.at(-1).archived = true
    })
  })
  add('style', null, style, [state.view, state.palette])
  for (const [key, value] of Object.entries(state.marks ?? {})) {
    const [id, iso] = key.split(':')
    add('mark-' + key, 'action-' + id, mark, [date(iso), +value.done, value.comment || ''])
  }
  for (const [iso, value] of Object.entries(state.measurements ?? {}))
    add('measure-' + iso, 'map', measurement, [date(iso), value])
  for (const [iso, values] of Object.entries(state.reviews ?? {}))
    add('review-' + iso, 'map', review, [date(iso), ...values])

  const active = new Set(rows.map(r => r.key))
  for (const [key, old] of Object.entries(previous)) {
    if (!active.has(key) && /^(action|dir)-/.test(key) && !old.archived)
      rows.push({ key, table: old.table, parent: old.parent, fields: { 'В архиве': '1' }, archived: true })
    if (!active.has(key) && key.startsWith('mark-') && !previous[old.parent]?.archived && active.has(old.parent))
      rows.push({ key, table: old.table, parent: old.parent, remove: true, fields: {} })
  }
  return rows
}
