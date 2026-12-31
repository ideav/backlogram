// Calendar arithmetic on local YYYY-MM-DD labels, independent of DST.
export function shift(date, days) {
  const value = new Date(date)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

const weekday = date => new Date(date).getUTCDay() || 7
export const monday = date => shift(date, 1 - weekday(date))

export function due(state, action, date) {
  if (date < state.created || (action.until && date >= action.until)) return false
  const rule = action.history?.length
    ? action.history.findLast(entry => entry.from <= date)
    : action
  if (!rule?.focus) return false
  if (rule.period === 'once') return date === rule.date
  if (rule.period === 'monthly') {
    if (!rule.date || date < rule.date) return false
    const plannedDay = rule.date.slice(-2)
    const currentDay = date.slice(-2)
    return currentDay === plannedDay || (currentDay < plannedDay && shift(date, 1).endsWith('-01'))
  }
  return rule.days.includes(weekday(date))
}

export function planned(state, dir, date) {
  if (dir.until && date >= dir.until) return []
  return dir.actions.filter(action => due(state, action, date))
}

const completed = (state, action, date) => state.marks[action.id + ':' + date]?.done === true

export function tally(state, actions, count, end, until) {
  let total = 0
  let done = 0
  for (let i = 0; i < count; i++) {
    const date = shift(end, -i)
    if (date < state.created) break
    if (until && date >= until) continue
    for (const action of actions) {
      if (!due(state, action, date)) continue
      total++
      if (completed(state, action, date)) done++
    }
  }
  return { done, total, percent: total ? Math.round(done * 100 / total) : 0 }
}

export function percent(state, dir, date) {
  return tally(state, dir.actions, 7, date, dir.until).percent
}

// Only scheduled days can break a run. Today remains open until midnight.
export function streak(state, action, end, today) {
  let result = 0
  for (let date = end; date >= state.created; date = shift(date, -1)) {
    if (!due(state, action, date)) continue
    if (completed(state, action, date)) result++
    else if (date !== today || state.marks[action.id + ':' + date]) break
  }
  return result
}
