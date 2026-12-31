import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'
import { buildSync } from 'esbuild'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// The app uses createRoot, not hydration. Its first render must agree with the
// saved theme applied by index.html before paint (#325), including the fallback.
const compiled = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/context/ThemeContext.tsx', import.meta.url))],
  bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic',
  external: ['react', 'react/jsx-runtime'],
}).outputFiles[0].text
const boot = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  .match(/<script>([\s\S]*?)<\/script>/)[1]

for (const saved of ['dark', 'light', null, 'invalid']) {
  test(`first render and pre-paint script agree for saved theme ${saved}`, () => {
    const localStorage = { getItem: (key) => key === 'theme' ? saved : null }
    const module = { exports: {} }
    runInNewContext(compiled, { module, exports: module.exports, require: createRequire(import.meta.url), localStorage })
    const { ThemeProvider, useTheme } = module.exports
    function Probe() { return createElement('span', null, useTheme().theme) }
    const firstRender = renderToStaticMarkup(createElement(ThemeProvider, null, createElement(Probe)))
    const classes = []
    runInNewContext(boot, { localStorage, document: { documentElement: { classList: { add: (name) => classes.push(name) } } } })
    const expected = saved === 'dark' ? 'dark' : 'light'
    assert.equal(firstRender, `<span>${expected}</span>`)
    assert.deepEqual(classes, [expected])
  })
}
