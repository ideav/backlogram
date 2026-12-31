import assert from 'node:assert/strict'

export function parseGroups(text) {
  const groups = []
  let current = null
  let lastWasAgent = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim()
    if (!line) continue
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/)
    if (!m) continue
    const key = m[1].toLowerCase()
    const value = m[2].trim()
    if (key === 'user-agent') {
      if (!lastWasAgent) {
        current = { agents: [], rules: [] }
        groups.push(current)
      }
      current.agents.push(value.toLowerCase())
      lastWasAgent = true
    } else {
      lastWasAgent = false
      if ((key === 'allow' || key === 'disallow') && current) {
        current.rules.push({ allow: key === 'allow', path: value })
      }
    }
  }
  return groups
}

function groupFor(groups, agent) {
  const a = agent.toLowerCase()
  return (
    groups.find((g) => g.agents.includes(a)) ?? groups.find((g) => g.agents.includes('*'))
  )
}

function ruleRegex(path) {
  const anchored = path.endsWith('$')
  const body = (anchored ? path.slice(0, -1) : path)
    .split('*')
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  // Google нормализует регистр %xx, поэтому сравнение %-последовательностей без учёта регистра.
  return new RegExp('^' + body + (anchored ? '$' : ''), /%/.test(path) ? 'i' : '')
}

export function robotsAllowed(text, agent, url) {
  const group = groupFor(parseGroups(text), agent)
  assert.ok(group, `нет группы для ${agent}`)
  let best = null
  for (const r of group.rules) {
    if (!r.path || !ruleRegex(r.path).test(url)) continue
    const len = r.path.length
    if (!best || len > best.len || (len === best.len && r.allow)) best = { len, allow: r.allow }
  }
  return best ? best.allow : true
}
