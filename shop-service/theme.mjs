import { createHash } from 'node:crypto'
import sharp from 'sharp'

// Imported colors can be light even though the shop's cards and inputs are white.
function luminance(hex) {
  const digits = hex.length === 4 ? hex.slice(1).replace(/./g, '$&$&') : hex.slice(1)
  const [r, g, b] = [...Buffer.from(digits, 'hex')].map(value => {
    const v = value / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

async function decodeLogo(value, check) {
  if (value == null || value === '') return null
  check(typeof value === 'string' && value.length < 1_400_000, 'Логотип до 1 МиБ.')
  const match = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(value)
  check(match, 'Вложите логотип PNG, JPEG или WebP.')
  const [, format, encoded] = match
  const bytes = Buffer.from(encoded, 'base64')
  check(bytes.length <= 1048576 && bytes.toString('base64') === encoded, 'Проверьте размер или кодировку логотипа.')
  try {
    const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'warning' })
    const info = await image.metadata()
    if (info.format !== format || info.pages > 1) throw new Error()
    return await image.rotate().resize(900,360,{ fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }).toBuffer()
  } catch {
    check(false, 'Проверьте логотип. Нужен статический PNG, JPEG или WebP до 16 Мп.')
  }
}

async function normalize(item, check) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'Проверьте шаблон.')
  const field = (key, length, fallback = '') => {
    const value = item[key] ?? fallback
    check(typeof value === 'string' && value.length <= length && !value.includes('\0'), 'Проверьте поле шаблона ' + key + '.')
    return value.trim()
  }
  const color = (key, fallback) => {
    const value = field(key, 7) || fallback
    check(/^#[a-f\d]{3}([a-f\d]{3})?$/i.test(value), 'Цвет шаблона должен быть в формате #RRGGBB.')
    return value
  }
  const id = field('id', 100)
  const name = field('name', 150)
  const font = field('font', 80)
  const columns = item.columns ?? 3
  check(id && name && (item.active === undefined || typeof item.active === 'boolean'), 'Укажите код и название шаблона. Для active используйте true или false.')
  check(/^[\p{L}\d _-]*$/u.test(font), 'Укажите одно название шрифта без CSS.')
  check(Number.isInteger(columns) && columns >= 1 && columns <= 5, 'Укажите от 1 до 5 колонок.')
  const image = await decodeLogo(item.logo, check)
  const mime = image ? 'image/webp' : ''
  const config = JSON.stringify({ header: field('header', 500), footer: field('footer', 500),
    accent: color('accent', '#145fbe'), text: color('text', '#172b45'), background: color('background', '#f5f8fc'),
    font, columns, logo: Boolean(image) })
  const digest = createHash('sha256').update(JSON.stringify([name, config, mime])).update(image || '').digest('hex')
  return { id, name, config, image, mime, digest, active: item.active }
}

export function currentTheme(db) {
  const row = db.prepare('SELECT config, revision FROM shop_themes JOIN theme_selection ON code=selected').get()
  return row ? { ...JSON.parse(row.config), revision: row.revision } : null
}

export function initTheme(db, { check, transaction, body }) {
  db.exec(`CREATE TABLE IF NOT EXISTS shop_themes(
    code TEXT PRIMARY KEY, name TEXT NOT NULL, config TEXT NOT NULL, mime TEXT NOT NULL, image BLOB, digest TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS theme_selection(
    id INTEGER PRIMARY KEY CHECK(id=1), selected TEXT REFERENCES shop_themes(code), revision INTEGER NOT NULL
  ) STRICT;
  INSERT OR IGNORE INTO theme_selection VALUES(1,NULL,0);`)
  const state = () => db.prepare('SELECT selected,revision FROM theme_selection').get()
  const select = db.prepare('UPDATE theme_selection SET selected=?, revision=revision+1')
  const current = () => currentTheme(db)
  async function prepare(templates = []) {
    check(Array.isArray(templates) && templates.length <= 50, 'До 50 шаблонов в одном пакете.')
    const prepared = []
    for (const item of templates) prepared.push(await normalize(item, check))
    return prepared
  }
  function importData(templates) {
    const used = new Set()
    const messages = []
    let active
    for (const item of templates) {
      const { id, name, config, mime, image, digest } = item
      check(!used.has(id), 'Повтор кода шаблона.')
      used.add(id)
      if (item.active) {
        check(!active, 'Выберите один активный шаблон.')
        active = id
      }
      const prior = db.prepare('SELECT digest FROM shop_themes WHERE code=?').get(id)
      check(!prior || prior.digest === digest, 'Шаблон с таким кодом отличается. Задайте новый код.', 409)
      if (!prior) db.prepare('INSERT INTO shop_themes VALUES(?,?,?,?,?,?)').run(id,name,config,mime,image,digest)
      messages.push((prior ? 'Пропуск шаблона · ' : 'Новый шаблон · ') + name)
    }
    if (active && !state().revision) {
      select.run(active)
      messages.push('Применить к витрине · ' + active)
    }
    return messages
  }
  async function api(req) {
    check(['GET','PUT'].includes(req.method), 'Метод недоступен.', 405)
    if (req.method === 'PUT') {
      const { selected, revision } = await body(req)
      transaction(db, () => {
        check(revision === state().revision, 'Оформление изменилось. Обновите страницу.', 409)
        check(selected === null || (typeof selected === 'string' &&
          db.prepare('SELECT 1 FROM shop_themes WHERE code=?').get(selected)), 'Шаблон не найден.', 404)
        select.run(selected)
      })
    }
    return { ...state(), templates: db.prepare('SELECT code,name FROM shop_themes ORDER BY name,code').all() }
  }
  function asset(req, res, url) {
    if (req.method !== 'GET' || !['/theme.css','/theme-logo'].includes(url.pathname)) return false
    const config = current()
    check(config && String(config.revision) === url.searchParams.get('v'), 'Оформление не найдено.', 404)
    if (url.pathname === '/theme-logo') {
      const row = db.prepare('SELECT mime,image FROM shop_themes JOIN theme_selection ON selected=code').get()
      check(row?.image, 'Логотип не найден.', 404)
      res.setHeader('Content-Type', row.mime)
      res.end(row.image)
    } else {
      // Only validated colors, local font family and column count may enter CSS.
      const { background, accent, text, font, columns } = config
      res.setHeader('Content-Type','text/css; charset=utf-8')
      const scope = ':root:not(:has(#workspace, #login))'
      const lightAccent = luminance(accent) > 0.18
      res.end(`${scope} {
        background: ${background}; color: ${text}; --accent: ${accent};
        font-family: ${font ? '"' + font + '", ' : ''}system-ui, sans-serif;
      }
      ${scope} :is(article, form, section, header, input, textarea, select, .stack > .line) {
        color: ${luminance(text) > 0.18 ? '#172b45' : text};
      }
      ${lightAccent ? `
        ${scope} :is(button, .button):not(:hover,:disabled,.plain) { color: #172b45 }
        ${scope} :is(article, form, section, header) :is(a:not(.button), summary, .plain, #count) { color: #172b45 }
      ` : ''}
      @media (min-width: 1100px) {
        #grid { grid-template-columns: repeat(${columns}, minmax(0,1fr)) }
      }`)
    }
    return true
  }
  return { prepare, importData, api, asset, current }
}
