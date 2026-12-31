// #1308: npm run build создаёт индекс без сети; --embed обновляет векторный кэш.
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join, resolve } from 'node:path'
import { collectDocuments } from './lib/site-search-index.mjs'
import { packVector } from '../src/lib/helpVectors.mjs'
import { mergeVectorCaches, missingVectors, validSiteVector, siteVectorHash, siteVectorText } from '../src/lib/siteSearch.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const cacheFile = join(root, 'src/data/siteSearchVectors.json')
const output = join(root, 'dist/site-search.json')
const MODEL = 'Xenova/bge-m3'
const read = (file) => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { model: MODEL, dims: 1024, items: {} }
export async function main() {
  const documents = collectDocuments(root)
  const cache = read(cacheFile)
  const help = read(join(root, 'public/help-vectors.json'))
  const json = mergeVectorCaches(documents, [cache, help])
  const items = json.items
  const stale = missingVectors(json)
  console.log(`Индекс: ${new Set(documents.map((a) => a.url)).size} адресов, ${documents.length} фрагментов; без актуальных векторов: ${stale.length}`)
  if (process.argv.includes('--check') && stale.length) throw new Error('Обновите векторы: npm run search:embed')
  if (process.argv.includes('--embed')) {
    const shimAt = process.argv.indexOf('--shim')
    const shim = shimAt >= 0 ? process.argv[shimAt + 1] : process.env.HELP_EMBED_SHIM
    if (!shim) throw new Error('Нужен --shim <OpenAI-совместимый адрес>/v1 или HELP_EMBED_SHIM. Публичный endpoint вопросов ограничен 300 символами.')
    const batchAt = process.argv.indexOf('--batch-size')
    const batchSize = batchAt >= 0 ? Number(process.argv[batchAt + 1]) : 1
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 16) throw new Error('--batch-size должен быть от 1 до 16')
    for (let i = 0; i < stale.length; i += batchSize) {
      const batch = stale.slice(i, i + batchSize)
      const response = await fetch(shim.replace(/\/$/, '') + '/embeddings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: MODEL, input: batch.map(siteVectorText) }), signal: AbortSignal.timeout(180000) })
      if (!response.ok) throw new Error(`Embeddings: HTTP ${response.status}`)
      const body = await response.json()
      const values = body.data?.sort((a, b) => a.index - b.index)
      if (body.model !== MODEL || values?.length !== batch.length) throw new Error('Несовместимый ответ векторизатора')
      batch.forEach((a, offset) => {
        const vec = values[offset]?.embedding
        if (values[offset]?.index !== offset || vec?.length !== json.dims || !vec.every(Number.isFinite)) throw new Error(`Нет совместимого вектора для ${a.id}`)
        items[a.id] = [siteVectorHash(a), packVector(vec)]
      })
      // Сохраняем прогресс: при недоступности модели повторный запуск продолжает работу.
      {
        const known = new Set(documents.map((d) => d.id))
        const lines = Object.entries(items).filter(([id, value]) => known.has(id) && help.items?.[id]?.[0] !== value[0]).sort(([a], [b]) => a.localeCompare(b)).map(([id, value]) => `    ${JSON.stringify(id)}: ${JSON.stringify(value)}`)
        writeFileSync(cacheFile + '.tmp', `{\n  "model": "${MODEL}",\n  "dims": ${json.dims},\n  "items": {\n${lines.join(',\n')}\n  }\n}\n`)
        renameSync(cacheFile + '.tmp', cacheFile)
        console.log(`Векторы: ${Math.min(i + batch.length, stale.length)}/${stale.length}`)
      }
    }
  }
  // Только актуальные векторы опубликованных документов попадают в поставку.
  json.items = Object.fromEntries(documents.filter((a) => validSiteVector(json, a)).map((a) => [a.id, items[a.id]]))
  writeFileSync(output, JSON.stringify(json) + '\n')
  writeFileSync(join(root, 'public/site-search.json'), JSON.stringify(json) + '\n')
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch((e) => { console.error(e.message); process.exitCode = 1 })
