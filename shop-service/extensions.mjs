// The registry contains reviewed, bundled client extensions. No executable uploads.
export const registry = [
  { id:'favorites', name:'Избранное', description:'Сохранение понравившихся товаров на устройстве покупателя.' },
  { id:'compare', name:'Сравнение', description:'Сопоставление цены, характеристик и остатка до четырёх товаров.' },
  { id:'filter', name:'Фильтр витрины', description:'Ограничение максимальной цены и показ товаров в наличии.' },
  { id:'recent', name:'Недавно просмотренные', description:'Быстрый переход к последним пяти карточкам.' },
]

export function extensions(db, { body, check }) {
  db.exec('CREATE TABLE IF NOT EXISTS extensions(id TEXT PRIMARY KEY) STRICT')
  const active = () => db.prepare('SELECT id FROM extensions').all().map(row=>row.id)
  async function api(req) {
    if (req.method === 'GET') return registry
    check(req.method === 'PUT','Метод недоступен.',405)
    const { id, enable } = await body(req)
    check(typeof enable === 'boolean' && registry.some(ext => ext.id === id),'Выберите расширение.')
    db.prepare(enable ? 'INSERT OR IGNORE INTO extensions VALUES (?)' : 'DELETE FROM extensions WHERE id=?').run(id)
    return active()
  }
  return { active, api }
}
