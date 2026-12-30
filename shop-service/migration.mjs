import { parse } from 'csv-parse/sync'
import { createHash } from 'node:crypto'
import { draftWriter } from './cms.mjs'

function records(csv, check) {
  check(typeof csv === 'string' && !/[\0�]/u.test(csv), 'Проверьте кодировку CSV.')
  check(csv.length <= 2_000_000, 'Разделите выгрузку на файлы до 2 МБ.', 413)
  let rows
  try {
    rows = parse(csv, { bom: true, delimiter: ';', skip_empty_lines: true, trim: true,
      max_record_size: 90000, to: 502 })
  } catch (error) {
    check(error.code !== 'CSV_MAX_RECORD_SIZE', 'Слишком длинная запись CSV.')
    check(false, 'Проверьте кавычки и число полей CSV около строки ' + (error.lines || 1) + '.')
  }
  const [header, ...data] = rows
  check(data.length > 0 && data.length <= 500, 'Нужно от 1 до 500 записей с заголовком.')
  const products = header.some(key => key.startsWith('CV_PRICE_') || key === 'CP_QUANTITY')
  const prices = header.filter(key => /^CV_PRICE_\d+$/.test(key))
  const currency = prices[0]?.replace('PRICE', 'CURRENCY')
  const required = products ? ['IE_XML_ID', 'IE_NAME', 'CP_QUANTITY', ...prices, currency]
    : ['IE_CODE', 'IE_NAME', 'IE_DETAIL_TEXT']
  check(!products || prices.length === 1, 'Оставьте одну колонку цены CV_PRICE_1 или другого типа.')
  check(new Set(header).size === header.length && required.every(key => header.includes(key)),
    'Проверьте заголовки. Нужны ' + required.join(', ') + '.')
  const allowed = new Set([...required, 'IE_ACTIVE', 'IE_DETAIL_TEXT', 'IE_DETAIL_TEXT_TYPE',
    ...(products ? ['IC_GROUP0'] : ['IE_XML_ID'])])
  check(header.every(key => allowed.has(key)), 'Уберите лишние поля или сверьтесь с образцом CSV.')
  const seen = new Set()
  const items = data.map((fields, i) => {
    const row = Object.fromEntries(header.map((key, j) => [key, fields[j].trim()]))
    const verify = (ok, message) => check(ok, 'Запись ' + (i + 1) + '. ' + message)
    const key = products ? row.IE_XML_ID : row.IE_CODE
    verify(key && key.length <= 128 && !/[\x00-\x1f]/.test(key) && !seen.has(key), 'Пустой, длинный или повторный код.')
    seen.add(key)
    verify(!header.includes('IE_ACTIVE') || row.IE_ACTIVE === 'Y', 'Отберите только активные элементы.')
    verify(!row.IE_DETAIL_TEXT_TYPE || row.IE_DETAIL_TEXT_TYPE.toLowerCase() === 'text', 'Подготовьте обычный текст без HTML.')
    const name = row.IE_NAME
    const description = row.IE_DETAIL_TEXT || ''
    verify(name && name.length <= 120, 'Проверьте название до 120 символов.')
    if (!products) return { key, name, description }
    verify(['RUB','RUR','643','руб','руб.'].includes(row[currency]), 'Нужна цена в рублях.')
    const amount = row[prices[0]].replace(',', '.')
    verify(/^\d+(?:\.\d{1,2}0*)?$/.test(amount), 'Проверьте цену с точностью до копейки.')
    const price = Math.round(Number(amount) * 100)
    const stock = Number(row.CP_QUANTITY.replace(',', '.'))
    verify(price >= 1 && price <= 1e9, 'Цена от 0,01 до 10 млн рублей.')
    verify(/^\d+([.,]0+)?$/.test(row.CP_QUANTITY) && stock <= 1e6, 'Остаток от 0 до 1 000 000 целых единиц.')
    const category = row.IC_GROUP0 || ''
    verify(description.length <= 4000 && category.length <= 80, 'Описание до 4000 символов, раздел до 80.')
    return { key, name, description, price, stock, category }
  })
  return { products, items }
}

export function loadCsv(db, data, { check, editCatalog }) {
  const { products, items } = records(data.csv, check)
  const existing = db.prepare(products ? 'SELECT 1 FROM cml_products WHERE code=?' : 'SELECT 1 FROM pages WHERE slug=?')
  const link = db.prepare('INSERT INTO cml_products(code,name,description,category,product,lastStock,lastPrice) VALUES(?,?,?,?,?,?,?)')
  const addDraft = products ? null : draftWriter(db)
  for (const [i, item] of items.entries()) {
    const { key, name, description, category, stock, price } = item
    item.skip = Boolean(existing.get(key))
    if (item.skip) continue
    if (products) {
      const result = editCatalog(db, 'products', 0, item)
      link.run(key, name, description, category, result.lastInsertRowid, stock, price)
    } else {
      addDraft(name, key, description,
        (ok, message, status) => check(ok, 'Запись ' + (i + 1) + '. ' + message, status))
    }
  }
  return { products, items }
}

export function migrate(db, data, { check, transaction, editCatalog }) {
  check(['preview','apply'].includes(data.action), 'Выберите проверку или перенос.')
  return transaction(db, () => {
    // Exercise the same CMS validation, stock triggers and uniqueness constraints in both modes.
    db.exec('SAVEPOINT migration')
    const { products, items } = loadCsv(db, data, { check, editCatalog })
    const digest = createHash('sha256').update(JSON.stringify(items)).digest('hex')
    if (data.action === 'preview') db.exec('ROLLBACK TO migration')
    else check(data.digest === digest, 'Файл или каталог изменился. Проверьте CSV ещё раз.', 409)
    db.exec('RELEASE migration')
    return { products, digest, items }
  })
}
