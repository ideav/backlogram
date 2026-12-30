import { ensure, filename, jpeg } from './cml-zip.mjs'

export function decodeXml(bytes, partial = false) {
  const header = bytes.subarray(0, 512).toString('latin1')
  const encoding = /^(?:\xef\xbb\xbf)?<\?xml\s[^?]*encoding\s*=\s*["']([^"']+)["']/i.exec(header)?.[1]?.toLowerCase() ?? 'utf-8'
  ensure(['utf-8', 'utf8', 'windows-1251', 'cp1251'].includes(encoding), 'Ожидается UTF-8 или Windows-1251.')
  return new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: partial })
}

// Keep XML names out of object keys. Reject DTDs, unbounded depth and ambiguous scalar fields.
export function parseXml(SaxesParser, text) {
  const parser = new SaxesParser({ xmlns: true })
  const stack = []
  let root
  let nodes = 0
  parser.on('doctype', () => ensure(false))
  parser.on('opentag', tag => {
    ensure(++nodes <= 100000 && stack.length < 40)
    const node = { key: tag.local, text: '', children: [], status: tag.attributes.Статус?.value,
      count: tag.attributes.КоличествоНаСкладе?.value, warehouse: tag.attributes.ИдСклада?.value }
    if (stack.length) stack.at(-1).children.push(node)
    else {
      root = node
      root.version = tag.attributes.ВерсияСхемы?.value
    }
    stack.push(node)
  })
  function addText(text) {
    if (stack.length) stack.at(-1).text += text
  }
  parser.on('text', addText)
  parser.on('cdata', addText)
  parser.on('closetag', () => stack.pop())
  parser.write(text).close()
  ensure(root?.key === 'КоммерческаяИнформация')
  return root
}

const list = (node, key) => node?.children.filter(n => n.key === key) ?? []
function one(node, key) {
  const matches = list(node, key)
  ensure(matches.length <= 1)
  return matches[0]
}
function field(node, key, max = 128, required = true) {
  const element = one(node, key)
  const value = element?.text.trim() ?? ''
  ensure(!element?.children.length && value.length <= max && (value || !required), 'Проверьте поле «' + key + '».')
  return value
}

function number(value, scale, max) {
  ensure(/^\d{1,10}(?:[.,]\d{1,8})?$/.test(value))
  const [whole, fraction = ''] = value.split(/[.,]/)
  ensure(!/[1-9]/.test(fraction.slice(scale)), 'Недопустимая точность цены или остатка.')
  const amount = Number(whole + fraction.padEnd(scale, '0').slice(0, scale))
  ensure(amount <= max)
  return amount
}

export function initializeCatalog(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cml_groups(code TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS cml_types(code TEXT PRIMARY KEY, currency TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS cml_details(
      code TEXT PRIMARY KEY REFERENCES cml_products(code),
      parent TEXT REFERENCES cml_products(code), article TEXT, specs TEXT, images TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cml_dimensions(
      code TEXT PRIMARY KEY REFERENCES cml_products(code), values_json TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS cml_parent ON cml_details(parent);
    CREATE TABLE IF NOT EXISTS cml_images(path TEXT PRIMARY KEY, jpeg BLOB NOT NULL) STRICT;
  `)
}

const optional = (node, key, max) => one(node, key) ? field(node, key, max, false) : null
const deleted = row => ['Удален', 'Удалён'].includes(row.status) || ['true', '1'].includes(optional(row, 'ПометкаУдаления', 10))

function readPrice(db, offer, priceType) {
  const rates = list(one(offer, 'Цены'), 'Цена')
  if (!rates.length) return null
  const matches = priceType ? rates.filter(r => optional(r, 'ИдТипаЦены') === priceType) : rates
  if (!matches.length) return null
  ensure(matches.length === 1, 'Укажите один тип цены в SHOP_1C_PRICE_TYPE.')
  const rate = matches[0]
  const type = optional(rate, 'ИдТипаЦены')
  const currency = optional(rate, 'Валюта') || (type && db.prepare('SELECT currency FROM cml_types WHERE code=?').get(type)?.currency)
  ensure(['RUB', 'RUR', 'руб', 'руб.', '643'].includes(currency), 'Цена должна быть в рублях.')
  ensure(!one(rate, 'Коэффициент') || number(field(rate, 'Коэффициент'), 0, 1) === 1)
  const cents = number(field(rate, 'ЦенаЗаЕдиницу'), 2, 1_000_000_000)
  ensure(cents, 'Укажите положительную цену.')
  return cents
}

function readStock(offer, warehouse) {
  const counts = new Map()
  function add(node, parentQuantity) {
    const id = node.warehouse || optional(node, 'ИдСклада') || field(node, 'Ид')
    ensure(!counts.has(id))
    counts.set(id, number(parentQuantity ?? node.count ?? field(node, 'Количество'), 0, 1_000_000))
  }
  for (const store of list(offer, 'Склад')) add(store)
  for (const balance of list(one(offer, 'Остатки'), 'Остаток')) {
    const stores = list(balance, 'Склад')
    const amount = optional(balance, 'Количество')
    ensure(balance.count == null || (amount == null && !stores.length))
    if (amount != null && stores.length) {
      ensure(stores.length === 1 && !one(stores[0],'Количество') && stores[0].count == null)
      add(stores[0],amount)
    } else if (amount != null && !balance.warehouse && !one(balance,'ИдСклада') && !one(balance,'Ид')) {
      ensure(!warehouse && !counts.size && list(one(offer,'Остатки'),'Остаток').length === 1)
      counts.set('',number(amount,0,1_000_000))
    } else if (stores.length) for (const store of stores) add(store)
    else add(balance)
  }
  if (warehouse) {
    ensure(counts.size || !one(offer, 'Количество'), 'Для выбранного склада нужны остатки по складам.')
    return counts.get(warehouse) ?? null
  }
  if (one(offer, 'Количество')) return number(field(offer, 'Количество'), 0, 1_000_000)
  if (!counts.size) return null
  const total = [...counts.values()].reduce((a, b) => a + b, 0)
  ensure(total <= 1_000_000)
  return total
}

function characteristics(row) {
  const details = one(row, 'ХарактеристикиТовара')
  if (!details) return null
  const specs = list(details, 'ХарактеристикаТовара').map(pair =>
    field(pair, 'Наименование') + ': ' + field(pair, 'Значение', 500)).join('\n')
  ensure(specs.length <= 1000)
  return specs
}

function pictures(db, row, files, base, uploaded) {
  const images = list(row, 'Картинка')
  if (!images.length) return null
  ensure(images.length <= 6)
  const names = images.map(node => {
    const path = filename(node.text.trim())
    ensure(/\.jpe?g$/i.test(path) && !node.children.length)
    const name = files.has(base + path) || db.prepare('SELECT 1 FROM cml_images WHERE path=?').get(base + path) ? base + path : path
    const bytes = files.get(name)
    if (bytes && !uploaded.has(name)) {
      db.prepare('INSERT OR REPLACE INTO cml_images VALUES(?,?)').run(name, jpeg(bytes))
      uploaded.add(name)
    }
    else ensure(db.prepare('SELECT 1 FROM cml_images WHERE path=?').get(name), 'Сначала загрузите фотографии товара.')
    return name
  })
  ensure(new Set(names).size === names.length)
  return JSON.stringify(names)
}

export function catalog(db, root, files, base, settings) {
  const classifier = one(root, 'Классификатор')
  function groups(node) {
    for (const group of list(one(node, 'Группы'), 'Группа')) {
      db.prepare('INSERT OR REPLACE INTO cml_groups VALUES(?,?)').run(field(group, 'Ид'), field(group, 'Наименование', 80))
      groups(group)
    }
  }
  groups(classifier)
  const packet = one(root, 'ПакетПредложений')
  for (const source of [classifier, packet]) {
    for (const type of list(one(source, 'ТипыЦен'), 'ТипЦены')) {
      const currency = optional(type, 'Валюта')
      if (currency) db.prepare('INSERT OR REPLACE INTO cml_types VALUES(?,?)').run(field(type, 'Ид'), currency)
    }
  }
  const products = list(one(one(root, 'Каталог'), 'Товары'), 'Товар')
  const offers = list(one(packet, 'Предложения'), 'Предложение')
  ensure(products.length || offers.length || classifier || one(packet, 'ТипыЦен'), 'В файле нет товаров и предложений.')
  const lookup = db.prepare(`SELECT c.*, d.parent, d.article, d.specs, d.images
    FROM cml_products c LEFT JOIN cml_details d USING(code) WHERE c.code=?`)
  const save = db.prepare(`INSERT INTO cml_products(code, name, description, category) VALUES(?,?,?,?)
    ON CONFLICT(code) DO UPDATE SET name=excluded.name, description=excluded.description, category=excluded.category,
    removed=CASE WHEN removed=1 THEN 2 ELSE removed END`)
  const details = db.prepare(`INSERT INTO cml_details(code,parent,article,specs,images) VALUES(?,?,?,?,?)
    ON CONFLICT(code) DO UPDATE SET article=COALESCE(excluded.article,article),
      specs=COALESCE(excluded.specs,specs), images=COALESCE(excluded.images,images)`)
  const seen = new Set()
  const changed = new Set()
  function remove(code) {
    db.prepare('UPDATE products SET active=0, version=version+1 WHERE active=1 AND id=?').run(lookup.get(code)?.product ?? null)
    db.prepare('UPDATE cml_products SET removed=1 WHERE code=?').run(code)
  }
  const storeSize = db.prepare(`INSERT INTO cml_dimensions(code,values_json) VALUES(?,?)
    ON CONFLICT(code) DO UPDATE SET values_json=excluded.values_json`)
  function dimensions(code,row) {
    // A price-only update must preserve previously imported dimensions.
    if (root.version !== '3.1') return
    const names=['Ширина','Длина','Высота']
    // Legacy feeds can contain free-form sizes. A strict feed has already
    // passed XSD validation. Never replace a previous size with invalid data.
    const sizes=names.map(name=>list(row,name))
    if (sizes.some(nodes=>nodes.length!==1 || nodes[0].children.length)) return
    const measures=sizes.map(([node])=>node.text.trim().replace(',','.'))
    if (!measures.every(value=>value.length<=64 && /^\+?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value))) return
    const groups=list(row,'КодГруппыТоваров')
    if (groups.length>1 || groups[0]?.children.length) return
    const group=groups[0]?.text.trim() ?? ''
    if (group.length<=512) storeSize.run(code,JSON.stringify([group,...measures]))
  }
  const children = db.prepare('SELECT code FROM cml_details WHERE parent=?')
  for (const row of products) {
    const code = field(row, 'Ид')
    ensure(!seen.has(code))
    seen.add(code)
    const variants = children.all(code)
    if (deleted(row)) {
      remove(code)
      for (const variant of variants) remove(variant.code)
      continue
    }
    const group = list(one(row, 'Группы'), 'Ид')[0]?.text.trim()
    const old = lookup.get(code)
    const category = (group && db.prepare('SELECT name FROM cml_groups WHERE code=?').get(group)?.name) ?? old?.category ?? ''
    const name = field(row, 'Наименование', 120)
    const description = optional(row, 'Описание', 4000) ?? old?.description ?? ''
    save.run(code, name, description, category)
    dimensions(code,row)
    details.run(code, null, optional(row, 'Артикул'), characteristics(row), pictures(db, row, files, base, settings.uploaded))
    changed.add(code)
    for (const variant of variants) {
      db.prepare('UPDATE cml_products SET description=?,category=? WHERE code=?').run(description, category, variant.code)
      changed.add(variant.code)
    }
  }

  seen.clear()
  for (const row of offers) {
    const code = field(row, 'Ид')
    ensure(!seen.has(code))
    seen.add(code)
    if (deleted(row)) {
      remove(code)
      continue
    }
    let item = lookup.get(code)
    const existing = item?.product && item.removed === 0
    const parentCode = optional(row, 'ИдТовара') || item?.parent || (code.includes('#') && code.split('#')[0])
    const parent = parentCode && parentCode !== code ? lookup.get(parentCode) : null
    if (item && !item.parent && parent) ensure(false, 'Ид варианта занят самостоятельным товаром.')
    const specs = characteristics(row)
    if (!item || item.parent) {
      ensure(parent && !parent.parent && parent.removed !== 1 && (!item || item.parent === parent.code),
        'Сначала загрузите каталог с теми же идентификаторами товаров.')
      const suffix = specs?.replaceAll('\n', ', ') || code.slice(parent.code.length + 1) || code
      const name = optional(row, 'Наименование', 120) || (!specs && item?.name) || (parent.name + ' · ' + suffix).slice(0, 120)
      save.run(code, name, parent.description, parent.category)
      item = lookup.get(code)
    }
    ensure(item.removed !== 1, 'Сначала восстановите карточку товара.')
    dimensions(code,row)
    details.run(code, parent?.code ?? null, optional(row, 'Артикул'), specs, pictures(db, row, files, base, settings.uploaded))
    const price = readPrice(db, row, settings.priceType)
    const stock = readStock(row, settings.warehouse)
    ensure(price || stock !== null || one(row, 'Цены') || one(row, 'Остатки') || list(row, 'Склад').length ||
      one(row, 'Наименование') || specs || list(row, 'Картинка').length, 'Пустое предложение.')
    const hasMetadata = row.children.some(n => ['Артикул','ХарактеристикиТовара','Картинка','Наименование'].includes(n.key))
    // Metadata may arrive before prices. Keep a restored card hidden until
    // this shop receives a matching price or balance, including zero stock.
    if (price === null && stock === null) {
      if (!item.removed && hasMetadata) {
        changed.add(code)
      }
      continue
    }
    if (item.product) {
      // A replay must preserve local sales, cancellations and manual adjustments.
      const nextStock = stock === item.lastStock ? null : stock
      const nextPrice = price === item.lastPrice ? null : price
      if (nextStock !== null || nextPrice !== null || item.removed === 2) {
        db.prepare(`UPDATE products SET price=COALESCE(?, price), stock=COALESCE(?, stock),
          version=version+1, active=CASE WHEN ? THEN 1 ELSE active END WHERE id=?`)
          .run(nextPrice, nextStock, Number(item.removed === 2), item.product)
      }
    } else if (price) {
      const result = db.prepare('INSERT INTO products(name, description, category, price, stock) VALUES (?,?,?,?,?)')
        .run(item.name, item.description, item.category, price, stock ?? item.lastStock ?? 0)
      db.prepare('UPDATE cml_products SET product=? WHERE code=?').run(result.lastInsertRowid, code)
    }
    db.prepare(`UPDATE cml_products SET removed=0, lastStock=COALESCE(?,lastStock),
      lastPrice=COALESCE(?,lastPrice) WHERE code=?`).run(stock, price, code)
    if (!existing || hasMetadata) {
      changed.add(code)
    }
  }

  for (const code of changed) {
    const item = lookup.get(code)
    const id = item.product
    if (!id || item.removed === 1) continue
    const parent = item.parent && lookup.get(item.parent)
    const { name, description, category } = item
    db.prepare(`UPDATE products SET name=?, description=?, category=?, version=version+1
      WHERE id=? AND (name<>? OR description<>? OR category<>?)`)
      .run(name, description, category, id, name, description, category)
    const article = item.article ?? parent?.article
    const specs = [article && 'Артикул: ' + article, parent?.specs, item.specs].filter(Boolean).join('\n')
    if (parent || item.specs !== null || item.article !== null) {
      const model = item.parent || ''
      ensure(specs.length <= 1000 && model.length <= 80)
      const result = db.prepare(`INSERT INTO attributes(product,model,specs) VALUES(?,?,?) ON CONFLICT(product) DO UPDATE
        SET model=excluded.model,specs=excluded.specs WHERE model<>excluded.model OR specs<>excluded.specs`).run(id, model, specs)
      if (result.changes) db.prepare('UPDATE products SET version=version+1 WHERE id=?').run(id)
    }
    const images = item.images ?? parent?.images
    if (!images) continue
    const [cover, ...others] = JSON.parse(images).map(path => {
      const { jpeg } = db.prepare('SELECT jpeg FROM cml_images WHERE path=?').get(path)
      settings.bytesLeft -= jpeg.length
      ensure(settings.bytesLeft >= 0, 'Разделите обновление фотографий на несколько пакетов.')
      return jpeg
    })
    const updated = db.prepare('UPDATE products SET photo=? WHERE id=? AND photo IS NOT ?').run(cover,id,cover)
    const existing = db.prepare('SELECT jpeg FROM photos WHERE product=? ORDER BY id').all(id)
    const replace = existing.length !== others.length || others.some((jpeg, i) => Buffer.compare(jpeg, existing[i].jpeg))
    if (replace) {
      db.prepare('DELETE FROM photos WHERE product=?').run(id)
      for (const jpeg of others) db.prepare('INSERT INTO photos(product,jpeg) VALUES(?,?)').run(id, jpeg)
    }
    if (updated.changes || replace) db.prepare('UPDATE products SET version=version+1 WHERE id=?').run(id)
  }
}

export function statuses(db, root, updateOrder) {
  const documents = [...list(root, 'Документ'), ...list(root, 'Контейнер').flatMap(c => list(c, 'Документ'))]
  ensure(documents.length)
  for (const doc of documents) {
    const operation = optional(doc, 'ХозОперация')
    ensure(!operation || operation === 'Заказ товара', 'Ожидается заказ товара.')
    const id = optional(doc, 'ИдСайта') || field(doc, 'Ид')
    ensure(/^[1-9]\d{0,14}$/.test(id))
    ensure(!db.prepare('SELECT 1 FROM migrated_orders WHERE sale=?').get(Number(id)),
      'Статусы перенесённых заказов ведите в магазине.')
    const props = new Map()
    for (const fieldNode of list(one(doc, 'ЗначенияРеквизитов'), 'ЗначениеРеквизита')) {
      const key = field(fieldNode, 'Наименование')
      ensure(!props.has(key))
      props.set(key, field(fieldNode, 'Значение', 500, false))
    }
    const patch = {}
    if (props.has('Статус заказа')) patch.status = props.get('Статус заказа')
    if (props.has('Заказ оплачен')) {
      ensure(['true', 'false'].includes(props.get('Заказ оплачен')))
      patch.paid = props.get('Заказ оплачен') === 'true'
    }
    if (props.get('Дата оплаты') || props.get('Номер оплаты')) patch.paid = true
    if (props.get('Дата отгрузки') || props.get('Номер отгрузки')) patch.status = 'completed'
    if (props.get('Отменен') === 'true' || deleted(doc)) patch.status = 'cancelled'
    ensure(Object.keys(patch).length, 'Не распознаны реквизиты заказа.')
    updateOrder(db, Number(id), patch)
  }
}
