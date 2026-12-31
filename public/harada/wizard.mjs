import { h, day, palettes, colors, views, map } from './ui.mjs'
import { catalog } from './catalog.mjs'
import { due, shift } from './stats.mjs'

const steps = ['Цель', 'Контекст', 'Направления', 'Действия', 'Фокус', 'Вид и цвет', 'Утверждение', 'Сборка', 'Готово']
const week = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const daily = [1, 2, 3, 4, 5, 6, 7]
const normal = text => text.toLowerCase().trim().replaceAll('ё', 'е').replace(/\s+/g, ' ')
const eight = make => Array.from({ length: 8 }, (_, i) => make(i))
const button = (text, onClick, attrs = {}) => h('button', { type: 'button', onClick, ...attrs }, text)
const row = (...children) => h('div', { class: 'row' }, children)
const stack = (...children) => h('div', { class: 'stack' }, children)
const note = text => h('div', { class: 'muted' }, text)
const chat = text => h('div', { class: 'w-chat' }, text)
const field = (title, value, change, attrs = {}) => h('label', {}, title,
  h('input', { value, onInput: e => change(e.target.value), ...attrs }))
const choice = (label, options, current, change) => h('select', {
  'aria-label': label, onChange: e => change(e.target.value),
}, options.map(([value, text]) => h('option', { value, selected: current === value }, text)))

function action(item = {}) {
  const period = { 'разово': 'once', 'раз в месяц': 'monthly' }[item.period]
  const days = { 'раз в неделю': [1], '3 раза в неделю': [1, 3, 5] }[item.period]
  return {
    id: crypto.randomUUID(), text: item.text || '', focus: false,
    days: item.days || days || [...daily], minutes: item.minutes || 10,
    ...(period ? { period, date: day() } : {}),
  }
}

function direction(code) {
  const entry = catalog.directions.find(d => d.code === code)
  const items = catalog.actions.filter(a => a.direction === code)
  return { id: crypto.randomUUID(), name: entry?.name || '', actions: eight(i => action(items[i])) }
}

const blankGoal = () => ({title:'', metric:'', unit:'', start:'', target:'', date:''})
export function newDraft() {
  return {step:1, goal:blankGoal(), topic:'', template:'', context:[], dirs:[], created:day(),
    marks:{}, measurements:{}, reviews:{}, archive:[], view:'grid', palette:1}
}

export function selectGoal(state, entry, topic = '') {
  state.topic = entry ? catalog.spheres.find(s => s.code === entry.sphere).name : topic
  state.template = entry?.code || ''
  state.goal = blankGoal()
  if (entry) Object.assign(state.goal, {title:entry.title, metric:entry.unit, unit:entry.unit, start:0})
  state.dirs = []
  state.cursor = 0
  state.confirmed = []
}

export function example(state) {
  const g = catalog.goals[0]
  state.template = g.code
  state.goal = {title:g.title, metric:g.unit, unit:g.unit, start:0, target:3, date:shift(day(),30)}
  state.dirs = g.directions.map(direction)
  for (const d of state.dirs) d.actions[0].focus = true
  state.confirmed = state.dirs.map(d => d.id)
  state.step = 7
}

function duplicates(names) {
  const values = names.map(normal).filter(Boolean)
  return new Set(values).size !== values.length
}

function matches(title) {
  const words = text => normal(text).match(/[а-яa-z]{4,}/g) || []
  const query = new Set(words(title).filter(w => !['хочу', 'нужно', 'больше', 'стать', 'найти'].includes(w))
    .map(w => w.slice(0, 5)))
  return catalog.goals.map(goal => {
    const labels = [goal.title, ...goal.examples]
    const score = Math.max(...labels.map(label => normal(label) === normal(title) ? 100 :
      words(label).filter(w => query.has(w.slice(0, 5))).length))
    return { goal, score }
  }).filter(item => item.score).sort((a, b) => b.score - a.score).slice(0, 3)
}

function crisis(values) {
  return values.some(value => /хочу умереть|не хочу жить|покончить с собой|убить себя|суицид|причинить себе вред|свести сч[её]ты с жизнью/i.test(value))
}

export function wizard(state, { save, refresh, build, suggest }) {
  const { step, goal, context, dirs } = state
  const template = catalog.goals.find(g => g.code === state.template)
  const cursor = state.cursor ||= 0
  const dir = dirs[cursor]
  const confirmed = state.confirmed ||= []
  const focus = () => dirs.flatMap(d => d.actions.filter(a => a.focus))
  const preview = h('section', { class: 'w-preview stack', 'aria-label': 'Предпросмотр' })
  const error = h('div', { role: 'alert', class: 'w-error' })
  const editor = h('form', { class: 'card stack w-editor', onSubmit: e => { e.preventDefault(); advance() } })
  const tabs = h('div', { class: 'w-tabs' })

  function showPreview(display) {
    editor.classList.toggle('w-hide', display)
    preview.classList.toggle('w-hide', !display)
    tabs.replaceChildren(...['Диалог', 'Предпросмотр'].map((text, i) =>
      button(text, () => showPreview(Boolean(i)), { class: Boolean(i) === display ? 'active' : '' })))
  }

  function go(to, index = cursor) {
    state.cursor = index
    state.step = to
    refresh()
    document.querySelector('.w-editor h2')?.focus()
  }

  function live() {
    error.textContent = ''
    save()
    renderPreview()
  }

  function fail(message) {
    error.textContent = message
    error.scrollIntoView({ block: 'nearest' })
  }

  function inCrisis() {
    return crisis([goal.title, goal.metric, ...context, ...dirs.flatMap(d => [d.name, ...d.actions.map(a => a.text)])])
  }

  function advance() {
    if (!editor.reportValidity()) return
    if (inCrisis()) {
      return fail('Приостановим работу над целью. Пожалуйста, обратитесь к близкому человеку или специалисту. При непосредственной опасности вызовите местную экстренную помощь.')
    }
    if (step === 1 && (!goal.title.trim() || !goal.metric.trim() || !goal.unit.trim())) return fail('Заполните цель, показатель и единицу измерения.')
    if (step === 2 && !dirs.length) state.dirs = eight(i => direction(template?.directions[i]))
    if (step === 3) {
      if (duplicates(dirs.map(d => d.name))) return fail('Названия направлений должны различаться.')
      if (!dirs.some(d => d.name.trim())) return fail('Укажите хотя бы одно направление.')
      for (const d of dirs) if (!d.name.trim()) d.actions.forEach(a => { a.focus = false })
    }
    if (step === 4) {
      if (duplicates(dir.actions.map(a => a.text))) return fail('Действия в направлении должны различаться.')
      if (dir.actions.some(a => a.text.trim() && !a.period && !a.days.length)) return fail('Выберите дни недели для каждого действия.')
      if (!confirmed.includes(dir.id)) confirmed.push(dir.id)
      const next = dirs.findIndex(d => !confirmed.includes(d.id))
      if (next >= 0) return go(4, next)
      if (!dirs.some(d => d.name.trim() && d.actions.some(a => a.text.trim()))) return fail('Заполните хотя бы одно действие в направлении с названием.')
    }
    if (step === 5 && !focus().length) return fail('Выберите хотя бы одно действие.')
    if (step === 7) return build()
    go(step + 1, step === 3 ? 0 : cursor)
  }

  function propose(kind, apply) {
    if (!suggest) return null
    const status = note('')
    status.setAttribute('role', 'status')
    const ask = button(kind === 'goal' ? 'Уточнить с ИИ' : 'Предложить другое с ИИ', async () => {
      if (inCrisis()) return advance()
      const snapshot = JSON.stringify(state)
      ask.disabled = true
      status.textContent = 'Подбираю варианты…'
      try {
        const result = await suggest(kind, state, cursor)
        if (!ask.isConnected) return
        if (snapshot !== JSON.stringify(state)) {
          status.textContent = 'Ответы изменились. Запросите новую подсказку.'
          return
        }
        if (confirm('Заменить текущий вариант?\n' + (kind === 'goal'
          ? Object.values(result).join(' · ') : result.map(item => item.text || item).join('\n')))) {
          apply(result)
          refresh()
        }
        status.textContent = ''
      } catch {
        status.textContent = 'Не удалось получить подсказку. Можно продолжить вручную.'
      } finally {
        ask.disabled = false
      }
    })
    return stack(note('По кнопке ваши ответы будут отправлены языковой модели.'), ask, status)
  }

  function catalogPicker() {
    const sphere = !state.customTopic && catalog.spheres.find(s => s.code === template?.sphere || s.name === state.topic)
    const custom = !sphere && (state.customTopic || state.topic)
    const goals = sphere ? catalog.goals.filter(g => g.sphere === sphere.code) : catalog.goals
    const change = (entry, topic, own = false) => {
      if ((dirs.length || Object.values(goal).some(v => v !== '')) &&
          !confirm('Заменить цель, показатель, срок, направления и действия в черновике?')) return refresh()
      selectGoal(state, entry, topic)
      state.customTopic = own
      refresh()
    }
    return stack(
      h('label', {}, 'Тематика', choice('Тематика', [['', 'Все темы'],
        ...catalog.spheres.map(s => [s.code, s.name]), ['custom', 'Своя тема']],
        sphere?.code || (custom ? 'custom' : ''), code => {
          const topic = catalog.spheres.find(s => s.code === code)?.name || ''
          if (template) return change(null, topic, code === 'custom')
          state.topic = topic
          state.customTopic = code === 'custom'
          refresh()
        })),
      custom ? field('Своя тема', state.topic, value => { state.topic = value; live() }, { maxlength: 80 }) :
        h('label', {}, 'Цель из каталога', choice('Цель из каталога',
          [['', 'Напишу свою'], ...goals.map(g => [g.code, g.title])], template?.code || '',
          code => change(goals.find(g => g.code === code), sphere?.name || ''))))
  }

  function palettePicker() {
    return row(...palettes.map((text, i) => button(text, () => { state.palette = i; refresh() },
      { class: state.palette === i ? 'active' : '', 'aria-pressed': String(state.palette === i),
        'data-palette': i, style: '--swatch:' + colors[i][2] })))
  }

  function goalFields() {
    const options = h('div', { class: 'row', 'aria-live': 'polite' })
    function search() {
      const found = matches(goal.title).filter(({goal}) => !state.topic || catalog.spheres.some(s => s.name === state.topic && s.code === goal.sphere))
      options.replaceChildren(...found.map(({ goal: item }) => button(item.title, () => {
        state.template = item.code
        state.topic = catalog.spheres.find(s => s.code === item.sphere).name
        state.customTopic = false
        goal.metric ||= item.unit
        goal.unit ||= item.unit
        if (goal.start === '') goal.start = 0
        refresh()
      })))
      if (!found.length) options.append('Совпадений нет. Можно выбрать пример из списка или заполнить карту вручную.')
    }
    const input = (name, title, attrs = {}) => field(title, goal[name], value => {
      goal[name] = attrs.type === 'number' && value !== '' ? Number(value) : value
      live()
    }, { required: true, maxlength: 120, ...attrs })
    return [
      chat('Чего хотите добиться? Напишите своими словами или выберите пример.'),
      input('title', 'Ваша цель'),
      catalogPicker(),
      !dirs.length && !template && !state.customTopic ? stack(button('Подобрать пример по цели', search), options) : null,
      h('strong', {}, 'Палитра карты'), palettePicker(),
      propose('goal', result => Object.assign(goal, result)),
      chat('Как поймёте, что достигли цели? Укажите показатель, числа и срок.'),
      input('metric', 'Показатель'),
      h('div', { class: 'w-pair' }, input('start', 'Сейчас', { type: 'number', step: 'any' }),
        input('target', 'Хочу', { type: 'number', step: 'any' }),
        input('unit', 'Единица', { maxlength: 80 }), input('date', 'Срок', { type: 'date', min: day() })),
    ]
  }

  function contextFields() {
    return [chat('Что стоит учесть при планировании? Можно пропустить любой вопрос.'),
      ...['С чего начинаете?', 'Сколько минут в день есть на цель?', 'Что может помешать?',
        'Какие у вас сильные стороны?', 'Какие есть ограничения?'].map((q, i) =>
        field(q, context[i] ?? '', value => { context[i] = value; save() },
          i === 1 ? { type: 'number', min: 1, max: 1440 } : { maxlength: 400 }))]
  }

  function move(i, offset) {
    const dest = i + offset
    dirs.splice(dest, 0, ...dirs.splice(i, 1))
    refresh()
  }

  function directions() {
    return [chat('Какие восемь направлений приведут к цели? Выберите готовые или впишите свои.'),
      propose('directions', names => {
        state.dirs = names.map(name => ({ ...direction(), name }))
        state.confirmed = []
      }),
      ...dirs.map((d, i) => {
        const replace = code => {
          if (d.actions.some(a => a.text) && !confirm('Заменить направление вместе с его действиями?')) return refresh()
          dirs[i] = direction(code)
          refresh()
        }
        return stack(h('div', { class: 'w-item' },
          field('Направление ' + (i + 1), d.name, value => { d.name = value; live() }, { maxlength: 30, id: 'w-item-' + i }),
          button('↑', () => move(i, -1), { disabled: i === 0, 'aria-label': 'Выше ' + (i + 1) }),
          button('↓', () => move(i, 1), { disabled: i === 7, 'aria-label': 'Ниже ' + (i + 1) })),
        choice('Заменить направление ' + (i + 1), [['', 'Предложить другое'], ['own', 'Напишу сам'], ['later', 'Оставить пустым на потом'],
          ...catalog.directions.map(item => [item.code, item.name])], '', code => {
          if (code === 'own') return editCell(i)
          if (code) replace(code === 'later' ? '' : code)
        }))
      })]
  }

  function actionFields(a, i) {
    const mode = a.period || (a.days.length === 7 ? 'daily' : 'weekly')
    const change = () => {
      if (confirmed.includes(dir.id)) confirmed.splice(confirmed.indexOf(dir.id), 1)
      live()
    }
    return h('div', { class: 'w-action stack' },
      field('Действие ' + (i + 1), a.text, value => {
        a.text = value
        if (!value.trim()) a.focus = false
        change()
      }, { maxlength: 60, id: 'w-item-' + i }),
      h('div', { class: 'w-schedule' },
        choice('Периодичность действия ' + (i + 1), [['daily', 'Ежедневно'], ['weekly', 'По дням недели'],
          ['monthly', 'Раз в месяц'], ['once', 'Разово']], mode, value => {
          if (['monthly', 'once'].includes(value)) {
            a.period = value
            a.date ||= day()
          } else {
            delete a.period
            delete a.date
            a.days = value === 'daily' ? [...daily] : [1, 3, 5]
          }
          change()
          refresh()
        }),
        field('Минут', a.minutes, value => { a.minutes = Number(value); change() },
          { type: 'number', required: true, min: 1, max: 1440 })),
      a.period ? field('Первая дата', a.date, value => { a.date = value; change() },
        { type: 'date', required: true, min: day() }) : null,
      mode === 'weekly' ? h('div', { class: 'w-week' }, week.map((name, j) =>
        button(name, e => {
          a.days = a.days.includes(j + 1) ? a.days.filter(d => d !== j + 1) : [...a.days, j + 1].sort()
          e.currentTarget.setAttribute('aria-pressed', String(a.days.includes(j + 1)))
          change()
        }, { 'aria-pressed': String(a.days.includes(j + 1)) }))) : null)
  }

  function actions() {
    const replace = items => {
      dir.actions = eight(i => action(items[i]))
      state.confirmed = confirmed.filter(id => id !== dir.id)
    }
    return [chat('Проверьте восемь действий и расписание. Пустые клетки можно заполнить позже.'),
      choice('Направление', dirs.map((d, i) => [String(i), (confirmed.includes(d.id) ? '✓ ' : '') + (d.name || 'Направление ' + (i + 1))]),
        String(cursor), index => go(4, Number(index))),
      propose('actions', replace),
      choice('Действия из каталога', [['', 'Предложить другое'], ...catalog.directions.map(d => [d.code, d.name])], '', code => {
        if (code && confirm('Взять восемь действий из этого направления?')) replace(catalog.actions.filter(a => a.direction === code))
        refresh()
      }),
      row(button('Напишу сам', () => editCell(0)), button('Оставить пустым на потом', () => {
        if (dir.actions.some(a => a.text) && !confirm('Очистить восемь действий?')) return
        replace([])
        refresh()
      })),
      ...dir.actions.map(actionFields)]
  }

  function focusFields() {
    return [chat('Выберите действия, за которыми сейчас хотите следить. Для начала рекомендуем 8–16.'),
      button('Выбрать по одному из каждого направления', () => {
        dirs.forEach(d => {
          const first = d.actions.find(a => a.text.trim())
          if (first && d.name.trim()) first.focus = true
        })
        refresh()
      }),
      ...dirs.map((d, i) => !d.name.trim() ? null : h('details', { open: i === 0 },
        h('summary', {}, d.name || 'Направление ' + (i + 1)),
        d.actions.filter(a => a.text.trim()).map(a => h('label', { class: 'w-check' },
          h('input', { type: 'checkbox', checked: a.focus, onChange: e => { a.focus = e.target.checked; live() } }),
          a.text + ' · ' + a.minutes + ' мин'))))]
  }

  function styleFields() {
    return [chat('Выберите вид и палитру. Их можно будет изменить позже.'),
      h('div', { class: 'w-pair' }, Object.entries(views).map(([view, text]) =>
        h('div', { class: 'stack' }, h('div', { inert: true, class: 'w-mini' }, map(state, { view, mini: true })),
          button(text, () => { state.view = view; refresh() }, { class: state.view === view ? 'active' : '' })))),
      palettePicker()]
  }

  function review() {
    const blanks = dirs.filter(d => !d.name.trim()).length + dirs.flatMap(d => d.actions).filter(a => !a.text.trim()).length
    return [chat('Проверьте план. После сборки вы сможете отмечать действия, следить за показателем и подводить итоги недели.'),
      state.topic && note(state.topic), h('strong', {}, goal.title), metric(), h('ol', {}, dirs.map(d => h('li', {}, d.name || 'Пусто'))),
      views[state.view] + ' · ' + palettes[state.palette],
      h('strong', {}, 'В фокусе — ' + focus().length), h('ul', {}, focus().map(a => h('li', {}, a.text))),
      blanks ? h('label', { class: 'w-check' }, h('input', { type: 'checkbox', required: true }),
        'Подтверждаю, что оставляю пустые клетки (' + blanks + ')') : null]
  }

  function editCell(i) {
    showPreview(false)
    editor.querySelector('#w-item-' + i)?.focus()
  }

  function metric() {
    return row(...[goal.metric, goal.start !== '' && goal.target !== '' && [goal.start, goal.target].join(' → ') + ' ' + goal.unit,
      goal.date && 'до ' + goal.date.split('-').reverse().join('.')].filter(Boolean).map(text => h('span', { class: 'w-pill' }, text)))
  }

  function renderPreview() {
    const nodes = [h('h2', {}, step < 3 ? 'Ваша цель' : step === 4 ? dir.name || 'Действия' : 'Ваша карта')]
    if (step <= 4) {
      const cells = eight(i => {
        if (step < 3) return h('span', {}, dirs[i]?.name || '')
        return button((step === 4 ? dir.actions[i].text : dirs[i].name) || String(i + 1), () => editCell(i))
      })
      cells.splice(4, 0, h('strong', {}, step === 4 ? dir.name || 'Направление' : goal.title || 'Ваша цель'))
      nodes.push(h('div', { class: 'w-square' }, cells), step === 4
        ? note('Подтверждено ' + dirs.filter(d => confirmed.includes(d.id)).length * 8 + ' из 64') : metric())
    } else {
      const selected = focus()
      const peak = Math.max(...daily.map(i => {
        const date = shift(day(), i - 1)
        return selected.reduce((total, a) => total + (due(state, a, date) ? a.minutes : 0), 0)
      }))
      nodes.push(h('strong', {}, 'В фокусе ' + selected.length + ' · до ' + peak + ' мин в день на ближайшую неделю'))
      if (Number(context[1]) && peak > Number(context[1])) nodes.push(chat('В некоторые дни не хватит времени. Сократите фокус или измените расписание.'))
      nodes.push(map(state, { onOpen: index => go(4, index) }))
    }
    preview.replaceChildren(...nodes)
  }

  const fields = [goalFields, contextFields, directions, actions, focusFields, styleFields, review]
  const labels = ['Принять цель', 'Дальше', 'Подтвердить 8 направлений', 'Подтвердить действия', 'Выбрать оформление', 'Проверить план', 'Собрать']
  editor.append(h('h2', { tabindex: -1 }, steps[step - 1]), ...fields[step - 1]().filter(Boolean), error,
    row(step > 1 ? button('Назад', () => go(step - 1)) : null, h('button', { type: 'submit', class: 'primary' }, labels[step - 1])))
  renderPreview()
  showPreview(false)
  return h('div', { class: 'w-root stack' },
    h('nav', { class: 'w-progress', 'aria-label': 'Этапы создания карты' },
      steps.map((name, i) => button('', () => go(i + 1), {
        title: name, 'aria-label': name, disabled: i >= step, class: i < step ? 'w-done' : '',
        'aria-current': i + 1 === step ? 'step' : 'false',
      })), h('span', {}, 'Шаг ' + step + ' из 9')),
    tabs, h('div', { class: 'w-layout' }, editor, preview))
}
