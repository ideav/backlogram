// Public content only. Never derive the merchant's domain from a request header.
function escape(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

export function storefront(db, name, path, template) {
  const [, section, key] = path.split('/')
  let title = name
  let content
  if (section === 'page') {
    const page = db.prepare('SELECT title, text FROM pages WHERE slug=?').get(key)
    if (!page) return null
    title = page.title
    content = `<p>${escape(page.text).replaceAll('\n', '<br>')}</p>`
  } else if (section === 'product') {
    const product = db.prepare('SELECT name, description, price, stock FROM products WHERE id=? AND active=1').get(key)
    if (!product) return null
    title = product.name
    content = `<p>${escape(product.description)}</p><p>${(product.price / 100).toFixed(2)} ₽ · ${product.stock ? 'В наличии' : 'Нет в наличии'}</p>`
  } else {
    const pages = db.prepare('SELECT slug, title FROM pages ORDER BY id').all()
    const products = db.prepare('SELECT id, name FROM products WHERE active=1 ORDER BY id').all()
    content = pages.map(p => `<p><a href="/page/${p.slug}">${escape(p.title)}</a></p>`).join('') +
      products.map(p => `<p><a href="/product/${p.id}">${escape(p.name)}</a></p>`).join('')
  }
  return template.replace('<title>Магазин</title>', () => `<title>${escape(title === name ? name : title + ' — ' + name)}</title>`)
    .replace('Загружаем магазин…', () => `<h1>${escape(title)}</h1>${content}<a href="/">Каталог</a>`)
}
