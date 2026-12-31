// issue #557 — SEO и доступность изображений главной страницы.
//
// Суть задачи оказалась не в отсутствующих alt (их проставили в #495), а в том,
// что главная — SPA: картинки рисует React, а поиск по изображениям видит
// только статический снапшот из scripts/prerender-landing.mjs, где их не было
// вообще. Тесты закрепляют три вещи:
//   • у каждой картинки главной есть осмысленный alt (или явный alt="" у фона);
//   • снапшот отдаёт те же скриншоты с теми же подписями, что и React;
//   • копии логотипов в бесконечной ленте не дублируют подпись.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { HOME_CASE_SCREENSHOTS } from '../src/data/home-cases.mjs'

const repo = fileURLToPath(new URL('..', import.meta.url))
// #1157: главная — AdLanding (home) + карточки выбора HomeRoutes.
const homeSource = readFileSync(resolve(repo, 'src/pages/AdLanding.tsx'), 'utf8')
const routesSource = readFileSync(resolve(repo, 'src/components/HomeRoutes.tsx'), 'utf8')
const logosSource = readFileSync(resolve(repo, 'src/components/ClientLogos.tsx'), 'utf8')
const indexHtml = readFileSync(resolve(repo, 'index.html'), 'utf8')

const SHOTS = Object.values(HOME_CASE_SCREENSHOTS)

test('every <img> on the home page carries an alt attribute', () => {
  for (const [file, source] of [['AdLanding.tsx', homeSource], ['HomeRoutes.tsx', routesSource], ['ClientLogos.tsx', logosSource]]) {
    const tags = source.match(/<img[\s\S]*?\/>/g) ?? []
    assert.ok(tags.length > 0, `${file}: expected to find <img> tags`)
    for (const tag of tags) {
      assert.match(tag, /\salt[=]/, `${file}: <img> without alt:\n${tag}`)
    }
  }
})

test('case screenshots come from the shared source with real dimensions', () => {
  // #827: кейсы переехали с главной в раздел «Автоматизация бизнеса» —
  // src/pages/SiteSection.tsx берёт картинку по ключу из home-cases.mjs.
  const sectionSource = readFileSync(resolve(repo, 'src/pages/SiteSection.tsx'), 'utf8')
  assert.match(sectionSource, /const shot = HOME_CASE_SCREENSHOTS\[c\.shot\]/)
  for (const attr of ['alt', 'width', 'height']) {
    assert.match(sectionSource, new RegExp(`${attr}=\\{shot\\.${attr}\\}`))
  }
  for (const shot of SHOTS) {
    assert.ok(shot.alt.length > 40, `alt for ${shot.file} is too thin to describe the screenshot`)
    assert.ok(shot.width > 0 && shot.height > 0, `${shot.file}: dimensions must be real pixels`)
  }
})

test('screenshot files exist in public/ and match the declared dimensions', () => {
  // Размеры в home-cases.mjs уходят в атрибуты width/height и в ImageObject.
  // Если они разойдутся с файлом, вёрстка поедет ровно на ту величину, ради
  // которой атрибуты и добавлены, а разметка соврёт поисковику.
  for (const shot of SHOTS) {
    const bytes = readFileSync(resolve(repo, 'public', shot.file))
    assert.match(shot.file, /\.webp$/, `${shot.file}: скриншоты отдаём в WebP (issue #557)`)
    // RIFF….WEBPVP8 — заголовок WebP; размеры лежат по-разному в VP8/VP8L/VP8X,
    // поэтому читаем их через минимальный разбор трёх вариантов.
    assert.equal(bytes.subarray(0, 4).toString('latin1'), 'RIFF', `${shot.file}: не WebP-контейнер`)
    assert.equal(bytes.subarray(8, 12).toString('latin1'), 'WEBP', `${shot.file}: не WebP-контейнер`)
    const kind = bytes.subarray(12, 16).toString('latin1')
    let width, height
    if (kind === 'VP8 ') {
      width = bytes.readUInt16LE(26) & 0x3fff
      height = bytes.readUInt16LE(28) & 0x3fff
    } else if (kind === 'VP8L') {
      const bits = bytes.readUInt32LE(21)
      width = (bits & 0x3fff) + 1
      height = ((bits >> 14) & 0x3fff) + 1
    } else if (kind === 'VP8X') {
      width = (bytes.readUIntLE(24, 3) & 0xffffff) + 1
      height = (bytes.readUIntLE(27, 3) & 0xffffff) + 1
    } else {
      assert.fail(`${shot.file}: неизвестный тип чанка WebP: ${kind}`)
    }
    assert.equal(width, shot.width, `${shot.file}: ширина в данных не совпала с файлом`)
    assert.equal(height, shot.height, `${shot.file}: высота в данных не совпала с файлом`)
  }
})

test('the /konstruktor-prilozhenij.html og:image stays a PNG social networks can render', () => {
  // Картинку на самой странице перевели в WebP, но og:image — нет: VK и часть
  // мессенджеров webp-превью не показывают, карточка ссылки станет пустой.
  const source = readFileSync(resolve(repo, 'scripts/prerender-konstruktor-prilozhenij.mjs'), 'utf8')
  const ogImage = source.match(/const ogImage = `\$\{SITE\}(\/[^`]+)`/)
  assert.ok(ogImage, 'не нашёл ogImage в пререндере /konstruktor-prilozhenij.html')
  assert.match(ogImage[1], /\.(png|jpg|jpeg)$/, 'og:image должен остаться растровым PNG/JPEG')
  readFileSync(resolve(repo, 'public', ogImage[1].replace(/^\//, '')))
})

test('duplicated logo copies in the infinite strip are not announced twice', () => {
  // Лента показывает три копии списка ради бесшовной прокрутки. Подпись несёт
  // только первая — иначе 14 клиентов превращаются в 42 повтора.
  assert.match(logosSource, /const isDuplicate = i >= CLIENTS\.length/)
  assert.match(logosSource, /alt=\{isDuplicate \? '' : `\$\{client\.name\} — клиент платформы Интеграм`\}/)
  assert.match(logosSource, /aria-hidden=\{isDuplicate \|\| undefined\}/)
  assert.match(logosSource, /loading="lazy"/, 'off-screen logos must not block the first paint')
})

test('prerendered snapshot ships the case screenshots crawlers cannot get from React', () => {
  const work = mkdtempSync(resolve(tmpdir(), 'lp-images-'))
  mkdirSync(resolve(work, 'dist'), { recursive: true })
  mkdirSync(resolve(work, 'scripts'), { recursive: true })
  cpSync(resolve(repo, 'scripts/lib/root-main.mjs'), resolve(work, 'scripts/lib/root-main.mjs'))
  cpSync(resolve(repo, 'scripts/lib/ad-landing-html.mjs'), resolve(work, 'scripts/lib/ad-landing-html.mjs'))
  // #827: снапшот кейсов — у раздела «Автоматизация бизнеса».
  cpSync(resolve(repo, 'scripts/prerender-site-sections.mjs'), resolve(work, 'scripts/prerender-site-sections.mjs'))
  cpSync(resolve(repo, 'src/data'), resolve(work, 'src/data'), { recursive: true })
  writeFileSync(resolve(work, 'dist/index.html'), indexHtml)

  execFileSync('node', ['scripts/prerender-site-sections.mjs'], { cwd: work })
  const out = readFileSync(resolve(work, 'dist/avtomatizaciya-biznesa.html'), 'utf8')

  for (const shot of SHOTS) {
    const tag = out.match(new RegExp(`<img src="/${shot.file}"[^>]*>`))
    assert.ok(tag, `snapshot must contain <img> for ${shot.file}`)
    // Подпись в снапшоте — та же, что видит человек в React.
    assert.ok(
      tag[0].includes(`alt="${shot.alt.replace(/"/g, '&quot;')}"`),
      `snapshot alt for ${shot.file} must match src/data/home-cases.mjs`,
    )
    assert.ok(tag[0].includes(`width="${shot.width}"`), `${shot.file}: width attribute missing`)
    assert.ok(tag[0].includes(`height="${shot.height}"`), `${shot.file}: height attribute missing`)
    // Снапшот заменяется React'ом сразу после загрузки: без lazy живой
    // посетитель качал бы эти PNG зря, конкурируя с LCP.
    assert.ok(tag[0].includes('loading="lazy"'), `${shot.file}: must be lazy in the snapshot`)
    assert.ok(out.includes(shot.caption), `snapshot must carry the caption for ${shot.file}`)
  }
})

test('SoftwareApplication marks up all case screenshots as ImageObject', () => {
  const work = mkdtempSync(resolve(tmpdir(), 'lp-images-ld-'))
  mkdirSync(resolve(work, 'dist'), { recursive: true })
  mkdirSync(resolve(work, 'scripts'), { recursive: true })
  cpSync(resolve(repo, 'scripts/lib/root-main.mjs'), resolve(work, 'scripts/lib/root-main.mjs'))
  cpSync(resolve(repo, 'scripts/lib/ad-landing-html.mjs'), resolve(work, 'scripts/lib/ad-landing-html.mjs'))
  cpSync(resolve(repo, 'scripts/prerender-landing.mjs'), resolve(work, 'scripts/prerender-landing.mjs'))
  cpSync(resolve(repo, 'src/data'), resolve(work, 'src/data'), { recursive: true })
  writeFileSync(resolve(work, 'dist/index.html'), indexHtml)

  execFileSync('node', ['scripts/prerender-landing.mjs'], { cwd: work })
  const out = readFileSync(resolve(work, 'dist/index.html'), 'utf8')
  const ld = JSON.parse(
    out.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1].replace(/\\u003c/g, '<'),
  )
  const app = ld['@graph'].find((n) => n['@type'] === 'SoftwareApplication')
  assert.equal(app.screenshot.length, SHOTS.length)
  for (const [i, shot] of SHOTS.entries()) {
    assert.equal(app.screenshot[i]['@type'], 'ImageObject')
    assert.equal(app.screenshot[i].contentUrl, `https://ideav.ru/${shot.file}`)
    assert.equal(app.screenshot[i].caption, shot.caption)
    assert.equal(app.screenshot[i].width, shot.width)
  }
})
