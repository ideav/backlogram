/**
 * issue #520 — тесты не изменяют собранный dist/.
 *
 * `tests/issue-341-knowledge-base-canonical.test.mjs` писал исходный index.html
 * прямо в `dist/` репозитория и запускал там пререндер. В итоге `npm test`
 * после `npm run build` затирал собранный `dist/index.html` дев-шеллом со
 * ссылкой на `/src/main.tsx`: локальная проверка сборки показывала пустую
 * страницу и 404 в консоли.
 *
 * Правило простое: пререндеры в тестах гоняются в песочнице, а `dist/`
 * репозитория принадлежит сборке. Тест сторожит его по исходникам самих
 * тестов — иначе такое возвращается незаметно.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const testsDir = fileURLToPath(new URL('.', import.meta.url))
const repo = resolve(testsDir, '..')
const dist = resolve(repo, 'dist')
const mutatingArguments = new Map([
  ...['appendFile', 'chmod', 'chown', 'createWriteStream', 'lchmod', 'lchown', 'lutimes',
    'mkdir', 'mkdtemp', 'rm', 'rmdir', 'truncate', 'unlink', 'utimes', 'writeFile'].map((name) => [name, [0]]),
  ...['copyFile', 'cp', 'link', 'symlink'].map((name) => [name, [1]]),
  ['rename', [0, 1]],
])
const processCalls = new Set(['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync', 'fork'])

function inspectTests(sources) {
  const options = { allowJs: true, noLib: true, noResolve: true }
  const host = ts.createCompilerHost(options)
  host.getSourceFile = (name) => {
    const source = sources.get(resolve(name))
    return source === undefined ? undefined : ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true)
  }
  const program = ts.createProgram([...sources.keys()], options, host)
  const checker = program.getTypeChecker()
  const issues = []

  function initializer(node) {
    if (!node || !ts.isIdentifier(node)) return undefined
    const symbol = ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(node)
    const declaration = symbol?.valueDeclaration
    return declaration && ts.isVariableDeclaration(declaration) ? declaration.initializer : undefined
  }

  function callName(node) {
    if (ts.isPropertyAccessExpression(node)) return node.name.text
    if (!ts.isIdentifier(node)) return undefined
    const declaration = checker.getSymbolAtLocation(node)?.declarations?.[0]
    if (declaration && ts.isImportSpecifier(declaration)) return declaration.propertyName?.text ?? node.text
    return node.text
  }

  // Resolve common static path expressions without running the tests being inspected.
  function value(node, depth = 0) {
    if (!node || depth > 12) return undefined
    const get = (part) => value(part, depth + 1)
    if (ts.isStringLiteralLike(node)) return node.text
    if (ts.isIdentifier(node)) return get(initializer(node))
    if (ts.isTemplateExpression(node)) {
      return node.head.text + node.templateSpans.map((span) => (get(span.expression) ?? '_') + span.literal.text).join('')
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const prefix = get(node.left)
      if (prefix !== undefined) return prefix + (get(node.right) ?? '_')
    }
    if (node.getText() === 'import.meta.url') return pathToFileURL(node.getSourceFile().fileName).href
    if (node.getText() === 'import.meta.dirname') return dirname(node.getSourceFile().fileName)
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'pathname') {
      const url = get(node.expression)
      if (url?.startsWith('file:')) return fileURLToPath(url)
    }
    if (!(ts.isCallExpression(node) || ts.isNewExpression(node))) return undefined
    const [base, ...parts] = (node.arguments ?? []).map(get)
    const name = callName(node.expression)
    if (name === 'tmpdir') return tmpdir()
    if (node.expression.getText() === 'process.cwd') return repo
    if (base === undefined) return undefined
    if (name === 'URL') {
      try {
        return new URL(base, parts[0]).href
      } catch {
        return undefined
      }
    }
    if (name === 'fileURLToPath' && base.startsWith('file:')) return fileURLToPath(base)
    if (name === 'pathToFileURL') return pathToFileURL(resolve(repo, base)).href
    if (name === 'dirname') return dirname(base)
    if (name === 'mkdtempSync' || name === 'mkdtemp') return base + 'XXXXXX'
    if (name === 'resolve') return resolve(repo, base, ...parts.map((part) => part ?? '_'))
    if (name === 'join') return join(base, ...parts.map((part) => part ?? '_'))
    return undefined
  }

  function absolutePath(path, base = repo) {
    if (path === undefined) return undefined
    return resolve(base, path.startsWith('file:') ? fileURLToPath(path) : path)
  }

  function inDist(path) {
    if (path === undefined) return false
    const fromDist = relative(dist, absolutePath(path))
    return !isAbsolute(fromDist) && fromDist !== '..' && !fromDist.startsWith('..' + sep)
  }

  for (const source of program.getSourceFiles()) {
    function report(node, message) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart())
      issues.push({ line: line + 1, file: relative(testsDir, source.fileName), message })
    }

    function visit(node) {
      if (ts.isCallExpression(node)) {
        const name = callName(node.expression)
        const operation = name?.replace(/Sync$/, '')
        const flags = operation === 'open' ? value(node.arguments[1]) : undefined
        const paths = operation === 'open' && /[wa+]/.test(flags ?? '')
          ? [0]
          : mutatingArguments.get(operation) ?? []
        if (paths.some((index) => inDist(value(node.arguments[index])))) {
          report(node, name + ' меняет dist/ репозитория')
        }
        if (processCalls.has(name)) {
          const [command, args, options] = node.arguments
          const array = initializer(args) ?? args
          const scripts = [command, ...(array && ts.isArrayLiteralExpression(array) ? array.elements : [])]
          const prerenders = scripts.map((script) => value(script)).filter((script) => /(?:^|[\\/])prerender-[\w-]+\.mjs\b/.test(script))
          if (prerenders.length > 0) {
            const settings = (name === 'exec' || name === 'execSync') ? args : options
            const object = initializer(settings) ?? settings
            const cwd = object && ts.isObjectLiteralExpression(object)
              ? object.properties.find((prop) => prop.name?.getText().replace(/['"]/g, '') === 'cwd')
              : undefined
            const work = cwd ? value(cwd.initializer ?? cwd.name) : repo
            const cwdPath = absolutePath(work)
            const cwdIsRepo = cwdPath !== undefined && relative(repo, cwdPath) === ''
            const scriptIsFromRepo = prerenders.some((script) =>
              (cwdPath !== undefined || isAbsolute(script) || script.startsWith('file:')) &&
              relative(resolve(repo, 'scripts'), dirname(absolutePath(script, cwdPath))) === '')
            if (cwdIsRepo || inDist(work) || scriptIsFromRepo) {
              report(node, name + ' запускает пререндер из репозитория')
            }
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return issues
}

test('тесты не меняют dist/ репозитория и запускают пререндеры в песочнице', () => {
  const sources = new Map(readdirSync(testsDir)
    .filter((name) => name.endsWith('.test.mjs') && resolve(testsDir, name) !== fileURLToPath(import.meta.url))
    .map((name) => {
      const path = resolve(testsDir, name)
      return [path, readFileSync(path, 'utf8')]
    }))
  assert.deepEqual(inspectTests(sources), [])
})

test('проверка разрешает чтение dist/ и изменение песочницы', () => {
  const source = [
    "const repo = fileURLToPath(new URL('..', import.meta.url))",
    "const dist = new URL('../dist/', import.meta.url)",
    "readFileSync(new URL('put-adepta.html', dist))",
    "existsSync(resolve(repo, 'dist', '.vite'))",
    'readdirSync(dist)',
    "openSync(new URL('index.html', dist), 'r')",
    "const work = mkdtempSync(resolve(repo, '.tmp-test-'))",
    "cpSync(resolve(repo, 'dist/index.html'), resolve(work, 'dist/index.html'))",
    "execFileSync(process.execPath, [resolve(work, 'scripts/prerender-landing.mjs')], { cwd: work })",
    "execFileSync(process.execPath, ['scripts/prerender-landing.mjs'], { cwd: work })",
    "rmSync(resolve(work, 'dist'), { recursive: true })",
  ].join('\n')
  assert.deepEqual(inspectTests(new Map([[resolve(testsDir, 'sample.mjs'), source]])), [])
})

test('проверка обнаруживает запись, удаление, копирование и пререндер в рабочей сборке', () => {
  const source = [
    "import { writeFileSync as write } from 'node:fs'",
    "const repo = new URL('..', import.meta.url).pathname",
    "const dist = resolve(repo, 'dist')",
    "const output = resolve(dist, 'index.html')",
    'mkdirSync(dist, { recursive: true })',
    "write(output, readFileSync(resolve(repo, 'index.html')))",
    "rmSync(new URL('../dist/index.html', import.meta.url))",
    "cpSync('index.html', 'dist/index.html')",
    "renameSync(output, 'saved.html')",
    "execFileSync('node', ['scripts/prerender-knowledge-base.mjs'], { cwd: repo, stdio: 'pipe' })",
    "spawnSync(process.execPath, ['scripts/prerender-landing.mjs'])",
    "execFileSync(process.execPath, [resolve(repo, 'scripts/prerender-terms.mjs')], { cwd: tmpdir() })",
    "execFileSync('node', ['scripts/prerender-landing.mjs'], { cwd: new URL('..', import.meta.url) })",
    "openSync(output, 'r+')",
    'const cwd = process.cwd()',
    "execFileSync('node', ['scripts/prerender-landing.mjs'], { cwd })",
    "execFileSync('node', ['../scripts/prerender-landing.mjs'], { cwd: new URL('.', import.meta.url) })",
  ].join('\n')
  assert.deepEqual(
    inspectTests(new Map([[resolve(testsDir, 'sample.mjs'), source]])).map(({ line }) => line),
    [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 17],
  )
})
