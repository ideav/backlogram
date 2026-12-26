/**
 * Статичный снапшот лендинга «Автоматизация по вашим правилам» (backlogram#1062):
 * общий для рекламных вариантов (scripts/prerender-ad-landings.mjs) и главной
 * (scripts/prerender-landing.mjs, #1157). Зеркалит src/pages/AdLanding.tsx.
 */
import {
  AD_APPROACH, AD_BADGES, AD_DIRECTIONS, AD_FAQ, AD_QDM, AD_RESULTS, AD_TASKS, adLandingById,
} from '../../src/data/adLandings.mjs'

export const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c])
export const li = (items) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`

export const STYLE = `
<style>
  #ad-prerender { max-width: 64rem; margin: 0 auto; padding: 4rem 1rem 2rem;
    font-family: ui-sans-serif, system-ui, sans-serif; color: #1e293b; }
  #ad-prerender h1 { font-size: 2.2rem; line-height: 1.12; margin: 0.5rem 0 1rem; }
  #ad-prerender h2 { font-size: 1.4rem; margin: 2.25rem 0 0.75rem; }
  #ad-prerender p, #ad-prerender li, #ad-prerender dd { line-height: 1.6; }
  #ad-prerender dt { font-weight: 700; margin-top: 1rem; }
  #ad-prerender dd { margin: 0.25rem 0 0; }
  #ad-prerender .ad-eyebrow { text-transform: uppercase; letter-spacing: 0.1em; font-size: 0.72rem; color: #3b82f6; font-weight: 700; margin: 0; }
  .dark #ad-prerender { color: #e2e8f0; }
</style>`

export const BLOCKS = {
  directions: () => `<section><h2>Два направления</h2><ul>${AD_DIRECTIONS.map((d) => {
    const t = adLandingById(d.id)
    return `<li><a href="/${esc(t?.slug)}.html">${esc(d.title)}</a>: ${esc(d.text)}</li>`
  }).join('')}</ul></section>`,
  approach: () => `<section><h2>${esc(AD_APPROACH.title.join(' '))}</h2><p>${esc(AD_APPROACH.text)}</p>` +
    `<p><strong>${esc(AD_APPROACH.traditional.title)}</strong>. ${esc(AD_APPROACH.traditional.sub)}</p>` +
    li([...AD_APPROACH.traditional.steps, `${AD_APPROACH.traditional.result.title}: ${AD_APPROACH.traditional.result.text}`]) +
    `<p><strong>${esc(AD_APPROACH.integram.title)}</strong>. ${esc(AD_APPROACH.integram.sub)}</p>` +
    li([AD_APPROACH.integram.first, `${AD_APPROACH.integram.demo.value}: ${AD_APPROACH.integram.demo.text}`, ...AD_APPROACH.integram.steps]) +
    `</section>`,
  tasks: () => `<section><h2>${esc(AD_TASKS.title)}</h2><p>${esc(AD_TASKS.text)}</p>` +
    li(AD_TASKS.items.map((t) => `${t.title}: ${t.text}`)) + `</section>`,
  results: () => `<section><h2>${esc(AD_RESULTS.title)}</h2><p>${esc(AD_RESULTS.text)}</p>` +
    AD_RESULTS.cases.map((c) => `<p><strong>${esc(c.tag)}: ${esc(c.title)}</strong></p>` + li(c.facts.map((f) => `${f.value} — ${f.text}`))).join('') +
    `</section>`,
  qdm: () => `<section><h2>${esc(AD_QDM.title.join(' '))}</h2>${li(AD_QDM.items.map((q) => q.text))}</section>`,
  // Вопросы — списком определений, не заголовками: бюджет заголовков (#514).
  faq: () => `<section><h2>Частые вопросы</h2><dl>${AD_FAQ.items.map((f) => `<dt>${esc(f.q)}</dt><dd>${esc(f.a)}</dd>`).join('')}</dl></section>`,
}

/**
 * @param lp вариант из AD_LANDINGS
 * @param opts.afterHero HTML сразу после шапки (главная: выбор «Excel / автоматизация»)
 * @param opts.beforeFooter HTML после блоков (главная: блог)
 * @param opts.cta текст кнопки первого экрана
 * @param opts.leadId якорь формы
 * @param opts.footer подвал снапшота (по умолчанию — ссылка на главную)
 */
const BACK_HOME = '<footer><p><a href="/">На главную</a></p></footer>'

export function adLandingBody(lp, { afterHero = '', beforeFooter = '', leadId = 'lead', cta = 'Получить демо за 45 минут', footer = BACK_HOME } = {}) {
  return `
<article id="ad-prerender">
  <header>
    <p class="ad-eyebrow">${esc(lp.kicker)}</p>
    <h1>${esc(lp.h1[0])} ${esc(lp.h1[1])}</h1>
    <p>${esc(lp.lead)}</p>
    ${lp.hooks ? li(lp.hooks) : ''}
    ${li(AD_BADGES.map((b) => (b.nowrap ? `${b.text} ${b.nowrap.replace(/ /g, '\u00a0')}` : b.text)))}
    <p><a href="#${leadId}">${esc(cta)}</a></p>
  </header>${afterHero}
  ${lp.blocks.map((b) => BLOCKS[b]()).join('\n  ')}${beforeFooter}
  ${footer}
</article>${STYLE}`
}

