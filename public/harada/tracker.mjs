import { day, h } from './ui.mjs'
import { due, monday, planned, shift, streak, tally } from './stats.mjs'

const ruDate = date => new Date(date).toLocaleDateString('ru-RU', { timeZone: 'UTC' })
const later = (a, b) => a > b ? a : b
const note = text => h('span', { class: 'muted' }, text)
const status = mark => !mark ? 'Не отмечено' : mark.done ? '✓ Сделано' : '× Не сделано'
const direction = dir => (dir.name || 'Без названия') + (dir.until ? ' · архив' : '')
const summary = result => result.total
  ? `${result.done} из ${result.total} · ${result.percent}%` : 'Нет плана'

export function tracker(state, { page, save, readonly }) {
  const root = h('section', { class: 'stack tracker' })
  const today = day()
  let date = today
  let count = 7
  const dirs = [...state.dirs, ...state.archive]

  function calendar(min = state.created) {
    const picker = h('input', {
      type: 'date', min, max: today, value: date,
      onChange() {
        if (!picker.value || !picker.validity.valid) {
          picker.value = date
          return
        }
        date = picker.value
        render()
        root.querySelector('input[type=date]').focus()
      },
    })
    return h('label', {}, page === 'Обзор' ? 'День недели для обзора' : 'Дата', picker)
  }

  function tasks() {
    const start = later(state.created, shift(today, -6))
    const rows = dirs.flatMap(dir => planned(state, dir, date).map(action => ({ dir, action })))
    const total = h('strong', { 'aria-live': 'polite' })
    function updateTotal() {
      const done = rows.filter(({ action }) => state.marks[action.id + ':' + date]?.done).length
      total.textContent = rows.length ? `Выполнено ${done} из ${rows.length}` : 'На этот день в фокусе нет действий'
    }
    updateTotal()
    return [
      h('div', { class: 'row tracker-head' }, calendar(start), total),
      readonly ? null : note('Отметки за последние 7 дней. Повторное нажатие снимает отметку вместе с комментарием.'),
      ...rows.map(({ dir, action }) => {
        const key = action.id + ':' + date
        const label = h('small', { 'aria-live': 'polite' })
        const comment = h('textarea', {
          rows: 2, value: state.marks[key]?.comment || '', 'aria-label': 'Комментарий к действию «' + action.text + '»',
          onInput() {
            if (!readonly && date >= shift(day(), -6) && state.marks[key]) {
              state.marks[key].comment = comment.value
              save()
            }
          },
        })
        const details = h('details', {}, h('summary', {}, 'Комментарий'), comment)
        function button(done, text) {
          return h('button', {
            type: 'button', 'aria-label': text + ' · ' + action.text, onClick() {
              if (readonly || date < shift(day(), -6)) return
              if (state.marks[key]?.done === done) {
                delete state.marks[key]
                comment.value = ''
              } else {
                state.marks[key] = { done, comment: comment.value }
              }
              save()
              update()
              updateTotal()
            },
          }, text)
        }
        const yes = button(true, '✓ Сделано')
        const no = button(false, '× Не сделано')
        function update() {
          const mark = state.marks[key]
          label.textContent = status(mark)
          for (const [button, value] of [[yes, true], [no, false]]) {
            const selected = mark?.done === value
            button.classList.toggle('active', selected)
            button.setAttribute('aria-pressed', String(selected))
          }
          details.hidden = !mark
          details.open = Boolean(mark?.comment)
        }
        update()
        return h('article', { class: 'card tracker-task', 'aria-label': action.text },
          h('div', {}, note(direction(dir)), h('h3', {}, action.text), label),
          readonly ? note(comment.value) : h('div', { class: 'row' }, yes, no),
          readonly ? null : details)
      }),
    ]
  }

  function progress() {
    const start = later(state.created, shift(date, 1 - count))
    const cards = []
    let total = 0
    let done = 0
    for (const dir of dirs) {
      const group = tally(state, dir.actions, count, date, dir.until)
      total += group.total
      done += group.done
      const items = []
      for (const action of dir.actions) {
        const stats = tally(state, [action], count, date, dir.until)
        const history = []
        for (let d = date; d >= start; d = shift(d, -1)) {
          const mark = state.marks[action.id + ':' + d]
          const scheduled = (!dir.until || d < dir.until) && due(state, action, d)
          if (!scheduled && !mark) continue
          history.push(h('li', {}, ruDate(d), ' · ', status(mark),
            scheduled ? '' : ' (вне плана)', mark?.comment ? ' · ' + mark.comment : ''))
        }
        if (!history.length) continue
        const end = dir.until && date >= dir.until ? shift(dir.until, -1) : date
        items.push(h('details', {},
          h('summary', {}, action.text, ' · ', summary(stats),
            note(' · Серия по плану — ' + streak(state, action, end, today) + ' дн.')),
          h('ul', {}, history)))
      }
      if (!items.length && (dir.until || !dir.name)) continue
      cards.push(h('article', { class: 'card stack' },
        h('div', { class: 'row tracker-head' }, h('h3', {}, direction(dir)), summary(group)),
        group.total ? h('progress', { max: 100, value: group.percent, 'aria-label': direction(dir) }) : null,
        items))
    }
    return [
      h('div', { class: 'row tracker-head' }, calendar(),
        h('div', { class: 'row' }, [[1, 'День'], [7, 'Неделя'], [30, 'Месяц']].map(([length, name]) =>
          h('button', { class: count === length ? 'active' : '', 'aria-pressed': String(count === length),
            onClick() {
              count = length
              render()
              root.querySelector('button.active').focus()
            },
          }, name)))),
      h('strong', {}, ruDate(start), ' — ', ruDate(date), ' · ',
        summary({ total, done, percent: total ? Math.round(100 * done / total) : 0 })),
      note('Неделя — 7 дней, месяц — 30 дней до выбранной даты включительно. Раскройте действие, чтобы увидеть историю. Серия учитывает все дни по расписанию до выбранной даты.'),
      ...cards,
    ]
  }

  function review() {
    const start = monday(date)
    const end = shift(start, 6) > today ? today : shift(start, 6)
    const values = state.reviews[start] || ['', '', '']
    const elapsed = 1 + (Date.parse(end) - Date.parse(start)) / 86400000
    const neglected = state.dirs.filter(dir => {
      const stats = tally(state, dir.actions, elapsed, end)
      return stats.total && !stats.done
    })
    return [
      calendar(),
      h('strong', {}, ruDate(start), ' — ', ruDate(shift(start, 6))),
      neglected.length ? h('aside', { class: 'card' }, 'Пока нет выполненных действий по направлениям «',
        neglected.map(direction).join('», «'), '». Какой небольшой шаг можно сделать?') : null,
      ...['Что получилось?', 'Что мешало?', 'Что изменить?'].map((question, i) =>
        h('label', {}, question, h('textarea', {
          rows: 3, value: values[i], readOnly: readonly,
          onInput(event) {
            if (readonly) return
            values[i] = event.target.value
            state.reviews[start] = values
            save()
          },
        }))),
      h('div', { class: 'row' }, Object.keys(state.reviews).sort().reverse().filter(d => d !== start)
        .map(d => h('button', { onClick() { date = later(d, state.created); render() } }, 'Неделя с ' + ruDate(d)))),
    ]
  }

  function goal() {
    const { goal, measurements } = state
    const entries = Object.entries(measurements).sort(([a], [b]) => a.localeCompare(b))
    const number = h('input', { type: 'number', step: 'any', required: true, value: measurements[date] ?? '' })
    const form = h('form', {
      class: 'row',
      onSubmit(event) {
        event.preventDefault()
        if (readonly || !Number.isFinite(number.valueAsNumber)) return
        measurements[date] = number.valueAsNumber
        save()
        render()
      },
    }, calendar(), h('label', {}, goal.metric + ', ' + goal.unit, number),
      h('button', { class: 'primary', type: 'submit' }, 'Сохранить замер'))
    return [
      h('h3', {}, goal.title),
      h('div', { class: 'row tracker-head' },
        note('Старт · ' + goal.start + ' ' + goal.unit),
        h('strong', {}, 'Последнее значение · ', String(entries.at(-1)?.[1] ?? goal.start), ' ', goal.unit),
        note('Цель · ' + goal.target + ' ' + goal.unit + ' к ' + ruDate(goal.date))),
      chart(state, entries),
      readonly ? null : form,
      h('h3', {}, 'Замеры · ', goal.metric),
      entries.length ? h('ul', {}, entries.reverse().map(([d, value]) =>
        h('li', {}, ruDate(d), ' · ', String(value), ' ', goal.unit))) : note('Замеров пока нет.'),
    ]
  }

  function render() {
    const pages = { 'Сегодня': tasks, 'Прогресс': progress, 'Обзор': review, 'Цель': goal }
    root.replaceChildren(...pages[page]().filter(Boolean))
  }
  render()
  return root
}

function chart({ created, goal }, entries) {
  function svg(tag, attrs) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value)
    return el
  }
  const points = [[created, Number(goal.start)], ...entries]
  const values = [Number(goal.target), ...points.map(([, n]) => n)]
  const min = Math.min(...values)
  const max = Math.max(...values)
  const end = later(goal.date, points.at(-1)[0])
  const span = Math.max(86400000, Date.parse(end) - Date.parse(created))
  const x = d => 12 + 576 * (Date.parse(d) - Date.parse(created)) / span
  const y = n => max === min ? 102 : 184 - 164 * (n - min) / (max - min)
  const graph = svg('svg', {
    viewBox: '0 0 600 204', role: 'img', 'aria-label': 'График замеров. Пунктир показывает целевое значение.',
  })
  graph.append(svg('line', { x1: 12, x2: x(goal.date), y1: y(goal.target), y2: y(goal.target),
    stroke: 'var(--muted)', 'stroke-dasharray': '8 6', 'stroke-width': 2 }))
  graph.append(svg('polyline', { points: points.map(([d, n]) => x(d) + ',' + y(n)).join(' '),
    stroke: 'var(--primary)', fill: 'none', 'stroke-width': 4 }))
  for (const [d, n] of points) {
    const point = svg('circle', { cx: x(d), cy: y(n), r: 6, fill: 'var(--primary)' })
    const tooltip = svg('title', {})
    tooltip.textContent = ruDate(d) + ' · ' + n + ' ' + goal.unit
    point.append(tooltip)
    graph.append(point)
  }
  return h('div', { class: 'card' }, note(max + ' ' + goal.unit), graph,
    note(min + ' ' + goal.unit),
    h('div', { class: 'row tracker-head' }, note(ruDate(created)), note(ruDate(end))),
    note('Пунктир — целевое значение'))
}
