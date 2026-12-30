import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { loadCsv } from './migration.mjs'

async function preparePhotos(rows, check) {
  const result = new Map()
  let bytes = 0
  for (const row of rows) {
    const code = row?.code
    check(typeof code === 'string' && code.trim() && !result.has(code) &&
      Array.isArray(row.images) && row.images.length >= 1 && row.images.length <= 6,
    'Нужен уникальный код товара и от 1 до 6 фото.')
    const pictures = []
    for (const value of row.images) {
      check(typeof value === 'string', 'Нужно изображение в base64.')
      const raw = Buffer.from(value, 'base64')
      check(raw.toString('base64') === value && raw.length <= 8_000_000, 'Проверьте фото до 8 МБ.')
      let jpeg
      try {
        const image = sharp(raw, { limitInputPixels: 32_000_000, failOn: 'warning' })
        const info = await image.metadata()
        if (!['jpeg','png','webp'].includes(info.format) || info.pages > 1) throw new Error()
        jpeg = await image.rotate().flatten({ background: 'white' })
          .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer()
      } catch {
        check(false, 'Проверьте фото товара ' + code + '. Нужен JPEG, PNG или WebP до 32 Мп.')
      }
      bytes += jpeg.length
      check(jpeg.length <= 1048576 && bytes <= 16_000_000, 'Уменьшите фотографии или разделите пакет.')
      pictures.push(jpeg)
    }
    result.set(code, pictures)
  }
  return result
}

function attach(db, images, { check, ops }) {
  const product = db.prepare('SELECT p.id,p.photo FROM cml_products c JOIN products p ON c.product=p.id WHERE c.code=? AND p.active=1')
  const gallery = db.prepare('SELECT jpeg FROM photos WHERE product=? ORDER BY id')
  const update = db.prepare('UPDATE products SET photo=?,version=version+1 WHERE id=?')
  let added = 0, skipped = 0
  for (const [code, pictures] of images) {
    const row = product.get(code)
    check(row, 'Сначала перенесите товар с кодом ' + code + '.')
    const existing = [row.photo, ...gallery.all(row.id).map(p => p.jpeg)]
    if (row.photo || existing.length > 1) {
      check(existing.length === pictures.length && pictures.every((pic, i) => existing[i] && pic.equals(existing[i])),
        'У товара ' + code + ' уже есть другие фотографии. Сверьте карточку.', 409)
      skipped += pictures.length
      continue
    }
    update.run(pictures[0], row.id)
    ops.details(row.id, { images: pictures.slice(1).map(pic => pic.toString('base64')) })
    added += pictures.length
  }
  return 'Фото — ' + added + ', совпало — ' + skipped
}

export async function transfer(db, { bundle, action, digest }, helpers) {
  const { check, transaction, history, theme } = helpers
  check(['preview','apply'].includes(action) && bundle?.format === 'integram-shop-1', 'Проверьте версию пакета.')
  const fields = ['catalog','pages','photos','buyers','orders','templates']
  check(Object.keys(bundle).every(k => k === 'format' || fields.includes(k)), 'Неизвестный раздел пакета.')
  for (const field of fields.slice(2)) {
    if (field in bundle) check(Array.isArray(bundle[field]) && bundle[field].length <= 500, 'До 500 записей на раздел.')
  }
  // Decode before acquiring the database lock. No URLs or local paths are accepted.
  const pictures = await preparePhotos(bundle.photos ?? [], check)
  const templates = await theme.prepare(bundle.templates ?? [])
  const hash = createHash('sha256').update(JSON.stringify(bundle))
  return transaction(db, () => {
    db.exec('SAVEPOINT transfer')
    const report = []
    for (const field of ['catalog','pages']) {
      if (!(field in bundle)) continue
      const { items, products } = loadCsv(db, { csv: bundle[field] }, helpers)
      check(products === (field === 'catalog'), 'Перепутаны разделы каталога и страниц.')
      const skipped = items.filter(item => item.skip).length
      hash.update(JSON.stringify(items.map(i => i.skip)))
      report.push((products ? 'Товары' : 'Черновики') + ' — ' + (items.length - skipped) + ', пропусков — ' + skipped)
    }
    if (pictures.size) report.push(attach(db, pictures, helpers))
    if (bundle.buyers?.length || bundle.orders?.length)
      report.push(...history.importData({ buyers: bundle.buyers ?? [], orders: bundle.orders ?? [] }))
    if (templates.length) report.push(...theme.importData(templates))
    check(report.length, 'Пустой пакет.')
    const fingerprint = hash.update(JSON.stringify(report)).digest('hex')
    if (action === 'preview') db.exec('ROLLBACK TO transfer')
    else check(fingerprint === digest, 'Пакет или база изменились. Проверьте пакет ещё раз.', 409)
    db.exec('RELEASE transfer')
    return { digest: fingerprint, report }
  })
}
