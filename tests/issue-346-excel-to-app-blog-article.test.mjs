import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { isPublished } from '../blog-v2/src/lib/published.mjs'

const postsDir = new URL('../blog-v2/src/content/posts/', import.meta.url)
const postFile = 'excel-v-prilozhenie-za-45-minut-kak-rabotaet-ii-agent-integrama.md'
const postPath = new URL(postFile, postsDir)

function frontmatterValue(source, field) {
  const match = source.match(new RegExp(`^${field}:\\s*['"]?(.*?)['"]?$`, 'm'))
  return match?.[1]
}

test('blog publishes the Excel to app AI-agent article requested in issue 346', () => {
  assert.ok(existsSync(postPath), `expected ${postFile} to exist`)

  const post = readFileSync(postPath, 'utf8')

  assert.match(post, /title:\s*['"]Excel в приложение за 45 минут: чем отличается подход Интеграма['"]/)
  assert.match(post, /pubDate:\s*['"]?2026-06-12['"]?/)
  assert.match(post, /category:\s*['"]?О платформе['"]?/)
  assert.match(post, /author:\s*['"]?Команда Интеграм['"]?/)
  assert.doesNotMatch(post, /^draft:\s*true/m)
  assert.doesNotMatch(post, /^canonical:/m, 'new article should use the new blog canonical URL')

  // #1157: страница загрузки Excel переехала на excel-to-app.ru.
  assert.match(post, /\[странице «Excel → приложение»\]\(https:\/\/excel-to-app\.ru\/\)/)
  assert.match(post, /примерно за 45 минут/)
  assert.match(post, /разбор процесса с ТЗ за 20 000 ₽/)
  assert.doesNotMatch(post, /12 500 ₽/)
  assert.match(post, /Тематика приложения/)
  assert.match(post, /существующие файлы клиента/)
  assert.match(post, /сайт клиента/)

  assert.match(post, /разбирает реальные Excel-файлы/)
  assert.match(post, /повторяющиеся колонки/)
  assert.match(post, /один-ко-многим/)
  assert.match(post, /ссылка или подчинённая таблица/)
  assert.match(post, /роль × данные × интерфейс/)

  assert.match(post, /## Короткий ответ/)
  assert.match(post, /## Что на самом деле делает агент/)
  assert.match(post, /## Чем это отличается от соседних подходов/)
  assert.match(post, /## Где заканчивается автоматизация/)
  assert.match(post, /## Как корректно говорить про «аналогов нет»/)
  assert.match(post, /## Практический вывод/)

  assert.match(post, /\| Подход \| Что получает заказчик \| Главное ограничение \|/)
  assert.match(post, /не нужно формулировать как «в мире нет ничего похожего»/)
})

test('Excel to app article incorporates the issue 351 editorial improvements', () => {
  const post = readFileSync(postPath, 'utf8')

  // 1. The human role inside the 45 minutes is made transparent.
  // #1025: проверяет сам агент, человек подсказывает то, чего ещё не сказал.
  assert.match(post, /### Кто проверяет результат за эти 45 минут/)
  assert.match(post, /сам проверяет результат/)
  assert.doesNotMatch(post, /оператором Интеграма/)

  // 2. It states what does NOT migrate from Excel (formulas, VBA, conditional formatting).
  assert.match(post, /макросы VBA/)
  assert.match(post, /ЕСЛИ, ВПР, СУММЕСЛИ/)
  assert.match(post, /условное форматирование/i)

  // 3. The no-code contrast highlights the cost of maintaining changes.
  assert.match(post, /поменяли исходный Excel — агент пересобирает приложение/)

  // 4. The site-style extraction lists concrete signals.
  assert.match(post, /акцентный цвет/)
  assert.match(post, /семейство шрифтов/)
  assert.match(post, /скругление углов/)

  // 5. The closing no longer blames the client for a failed extraction.
  assert.doesNotMatch(post, /сначала нужно привести в порядок исходные правила/)
  assert.match(post, /мы вернём не «нет», а разбор/)
})

test('Excel to app AI-agent article is issue 64 in the chronological blog archive', () => {
  assert.ok(existsSync(postPath), `expected ${postFile} to exist`)

  const posts = readdirSync(postsDir)
    .filter((file) => file.endsWith('.md'))
    .map((file) => {
      const source = readFileSync(new URL(file, postsDir), 'utf8')
      return {
        file,
        pubDate: frontmatterValue(source, 'pubDate'),
        draft: frontmatterValue(source, 'draft') === 'true',
      }
    })
    .filter((post) => isPublished(post, '2026-06-12'))
    .sort((a, b) => new Date(a.pubDate) - new Date(b.pubDate))

  // Removing the 2024 retail case (37d8750) moved later archive entries back one.
  assert.equal(posts.findIndex((post) => post.file === postFile) + 1, 64)
})
