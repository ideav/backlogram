import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const bundle = await build({ entryPoints: [resolve(root, 'src/data/knowledgeBase.ts')], bundle: true, write: false, format: 'esm' })
const { knowledgeBaseArticles: articles } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

test('#1290: every article exposes its complete answer without JavaScript', () => {
  const work = mkdtempSync(resolve(root, '.tmp-kb-body-'))
  try {
    for (const dir of ['scripts/lib', 'src/data', 'src/lib', 'dist']) mkdirSync(resolve(work, dir), { recursive: true })
    for (const path of ['scripts/prerender-knowledge-base.mjs', 'scripts/lib/root-main.mjs', 'src/data/knowledgeBase.ts', 'src/lib/dates.mjs']) cpSync(resolve(root, path), resolve(work, path))
    cpSync(resolve(root, 'index.html'), resolve(work, 'dist/index.html'))
    execFileSync(process.execPath, [resolve(work, 'scripts/prerender-knowledge-base.mjs')], { cwd: work })
    const index = readFileSync(resolve(work, 'dist/knowledge-base.html'), 'utf8')
    for (const article of articles) {
      const html = readFileSync(resolve(work, `dist/knowledge-base/${article.slug}.html`), 'utf8')
      // Check visible body, never JSON-LD or metadata that could hide missing text.
      const body = html.match(/<article id="kb-prerender"[\s\S]*?<\/article>/)?.[0]
      assert.ok(body, article.slug)
      const expected = [article.summary, article.context, article.limitations, article.conclusion,
        article.scenario?.intro, ...(article.scenario?.symptoms ?? []), article.scenario?.note,
        article.integramScenario?.intro, ...(article.integramScenario?.steps ?? []),
        article.flowDiagram?.title, article.flowDiagram?.description,
        ...(article.flowDiagram?.steps.flatMap((s) => [s.title, s.body]) ?? []),
        article.comparisonTable?.title, article.comparisonTable?.description,
        ...(article.comparisonTable?.columns ?? []), ...(article.comparisonTable?.rows.flat() ?? []),
        ...(article.integramDifferenceDetailed?.length
          ? article.integramDifferenceDetailed.flatMap((s) => [s.title, s.body]) : article.integramDifference),
        ...(article.limitationsList ?? []), article.limitationsNote,
        ...(article.faq?.flatMap((f) => [f.question, f.answer]) ?? []),
      ].filter(Boolean)
      for (const text of expected) assert.ok(body.includes(escape(text)), `${article.slug}: missing ${text.slice(0, 80)}`)
      assert.ok(body.indexOf('kb-article__conclusion') > body.indexOf('kb-article__limitations'), article.slug)
      assert.ok(body.includes(`datetime="${article.updatedAt || article.publishedAt}"`), article.slug)
      assert.ok(body.includes(article.updatedAt ? 'Обновлено:' : 'Опубликовано:'), article.slug)
      assert.ok(index.includes(escape(article.summary)), `${article.slug}: hub summary`)
      assert.equal(readFileSync(resolve(work, `dist/knowledge-base/${article.slug}/index.html`), 'utf8'), html)
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

test('#1290: pricing examples state assumptions and use reproducible arithmetic', () => {
  const pricing = articles.find((a) => a.slug === '16-pricing-policy')
  const airtable = articles.find((a) => a.slug === '06-airtable-control')
  assert.match(pricing.scenario.intro, /Условный/)
  assert.match(airtable.scenario.intro, /не клиентский кейс/)
  const total = 25 * 20 * 20 + 100 * 2 * 2 + 5 * 4 * 5 + 2 * 5
  assert.equal(total, 10510)
  assert.ok(pricing.comparisonTable.rows.flat().some((text) => text.includes('10 510')))
  assert.ok(pricing.comparisonTable.rows.flat().some((text) => text.includes('8 820')))
  assert.ok(airtable.sources.some((s) => s.url?.includes('regional-access-restrictions')))
  assert.ok(!pricing.sources.some((s) => s.url?.includes('github.com/ideav/audit')))
})
