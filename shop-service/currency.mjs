// SHOP_RATES contains rubles per unit. Parse the decimal representation of
// each JSON number once, including scientific notation. Never compound rates.
function convert(minor, rate) {
  const [decimal, power = '0'] = String(rate).split('e')
  const [whole, fraction = ''] = decimal.split('.')
  const exponent = Number(power) - fraction.length
  const value = BigInt(minor) * BigInt(whole + fraction)
  if (exponent >= 0) return Number(value * 10n ** BigInt(exponent))
  const divisor = 10n ** BigInt(-exponent)
  return Number((value + divisor / 2n) / divisor)
}

const valid = n => Number.isSafeInteger(n) && n >= 1 && n <= 1_000_000_000

export function createCurrency(db, { rates, check, transaction }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS source_prices (
      product INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
      code TEXT NOT NULL, minor INTEGER NOT NULL CHECK(minor>0), rate REAL NOT NULL CHECK(rate>0)
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS discard_inactive_price AFTER UPDATE OF active ON products
    WHEN NEW.active=0 BEGIN
      DELETE FROM source_prices WHERE product=NEW.id;
    END;
    -- CommerceML also updates lastPrice for stock-only messages with COALESCE.
    -- Drop the source only for an actual new import price, even if it happens
    -- to equal the converted RUB price already present in the catalog.
    CREATE TRIGGER IF NOT EXISTS discard_import_price AFTER UPDATE OF lastPrice ON cml_products
    WHEN NEW.lastPrice IS NOT NULL AND NEW.lastPrice IS NOT OLD.lastPrice BEGIN
      DELETE FROM source_prices WHERE product=NEW.product;
    END;
  `)

  const put = db.prepare('INSERT OR REPLACE INTO source_prices(product,code,minor,rate) VALUES (?,?,?,?)')
  const remove = db.prepare('DELETE FROM source_prices WHERE product=?')
  function save(id, source) {
    if (source) put.run(id, source.code, source.minor, source.rate)
    else remove.run(id)
  }

  transaction(db, () => {
    const rows = db.prepare('SELECT product,code,minor,rate FROM source_prices').all()
    const update = db.prepare('UPDATE products SET price=?,version=version+1 WHERE id=?')
    for (const row of rows) {
      const rate = rates[row.code]
      if (rate === row.rate) continue
      if (!rate) throw new Error('В SHOP_RATES отсутствует курс ' + row.code + ' для товара №' + row.product)
      const price = convert(row.minor, rate)
      if (!valid(price)) throw new Error('Проверьте SHOP_RATES и цену товара №' + row.product)
      update.run(price, row.product)
      save(row.product, { ...row, rate })
    }
  })

  function prepare(data) {
    const code = data.sourceCurrency ?? 'RUB'
    if (code === 'RUB') return null
    check(typeof code === 'string' && Object.hasOwn(rates, code), 'Выберите валюту из списка.')
    const rate = rates[code]
    check(Number(data.expectedRate) === rate, 'Курс изменился. Обновите каталог.', 409)
    const minor = data.price
    check(valid(minor), 'Проверьте исходную цену.')
    data.price = convert(minor, rate)
    check(valid(data.price), 'После пересчёта цена должна быть от 0,01 до 10 000 000 ₽.')
    return { code, minor, rate }
  }

  function catalog(products) {
    const lookup = db.prepare('SELECT code,minor FROM source_prices WHERE product=?')
    for (const product of products) {
      const row = lookup.get(product.id)
      if (row) Object.assign(product, { sourceCurrency: row.code, sourcePrice: row.minor })
    }
    return products
  }
  return { prepare, save, catalog }
}
