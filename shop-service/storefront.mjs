import { escape, renderContent } from './cms.mjs'
import { currentTheme } from './theme.mjs'

// Public content only. Never derive the merchant's domain from a request header.
export function storefront(db, name, path, template, params) {
  const [, section, key] = path.split('/')
  let content
  if (section === 'product') {
    const product = db.prepare('SELECT name, description, price, stock FROM products WHERE id=? AND active=1').get(key)
    if (!product) return null
    content = {
      title: product.name + ' — ' + name, description: product.description.slice(0, 160),
      html: `<h1>${escape(product.name)}</h1><p>${escape(product.description)}</p><p>${(product.price / 100).toFixed(2)} ₽ · ${product.stock ? 'В наличии' : 'Нет в наличии'}</p>`,
    }
  } else {
    const home = path === '/' || path === '/index.html'
    content = renderContent(db, home ? '/' : path, params)
    if (!content) return null
    if (home) {
      const products = db.prepare('SELECT id, name FROM products WHERE active=1 ORDER BY id').all()
      content.html += products.map(p => `<p><a href="/product/${p.id}">${escape(p.name)}</a></p>`).join('')
    }
  }
  const meta = [
    `<title>${escape(content.title)}</title>`,
    content.description && `<meta name="description" content="${escape(content.description)}">`,
    content.keywords && `<meta name="keywords" content="${escape(content.keywords)}">`,
    content.noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${escape(path)}">`,
  ].filter(Boolean).join('')
  const theme = currentTheme(db)
  if (theme) {
    template = template
      .replace('<html lang="ru">', `<html lang="ru" data-theme-revision="${theme.revision}">`)
      .replace('</head>', `<link data-shop-theme rel="stylesheet" href="/theme.css?v=${theme.revision}"></head>`)
    if (theme.logo) template = template.replace('class="brand">', `class="brand"><img data-shop-theme alt="" src="/theme-logo?v=${theme.revision}">`)
    if (theme.header) template = template.replace('<header>', () => `<header><p class="wrap" data-shop-theme>${escape(theme.header)}</p>`)
    if (theme.footer) template = template.replace('<footer class="wrap bar">', () => `<footer class="wrap bar"><p data-shop-theme>${escape(theme.footer)}</p>`)
  }
  return template.replace('<main class="wrap" tabindex="-1">Загружаем магазин…', () => '<main class="wrap" tabindex="-1">' + content.html + '<a href="/">Каталог</a>')
    .replace('<title>Магазин</title>', () => meta)
}
