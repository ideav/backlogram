import { catalog } from './catalog.mjs'
import { isDeepStrictEqual } from 'node:util'
import { randomUUID } from 'node:crypto'

export const registry = [
  { id:'favorites', name:'Избранное', description:'Сохранение понравившихся товаров на устройстве покупателя.' },
  { id:'compare', name:'Сравнение', description:'Сопоставление цены, характеристик и остатка до четырёх товаров.' },
  { id:'filter', name:'Фильтр витрины', description:'Ограничение максимальной цены и показ товаров в наличии.' },
  { id:'recent', name:'Недавно просмотренные', description:'Быстрый переход к последним пяти карточкам.' },
]

const bundled = [
  {id:'shop.stock', author:'Интеграм', version:1, name:'Последние экземпляры',
    description:'Отмечает товары с небольшим положительным остатком.', kind:'stock', label:'Осталось мало', limit:3},
  {id:'shop.sale', author:'Интеграм', version:1, name:'Выгода в рублях',
    description:'Показывает экономию при снижении цены от указанного процента.', kind:'saving', label:'Экономия', limit:5},
  {id:'shop.deals', author:'Интеграм', version:1, name:'Подборка со скидкой',
    description:'Добавляет покупателю фильтр каталога по размеру скидки.', kind:'discountFilter', label:'Скидки от', limit:10},
]

const keys = (value, fields) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).every(key => fields.includes(key))
const plain = (value, max) => typeof value === 'string' && value.trim().length > 0 &&
  value.length <= max && !/[<>\p{Cc}\p{Cf}]/u.test(value)
const validSettings = (kind, {label, limit}) => plain(label, 48) &&
  Number.isInteger(limit) && limit >= 1 && limit <= (kind === 'stock' ? 1000000 : 100)

function validate(pkg, check) {
  check(keys(pkg,['id','author','version','name','description','kind','label','limit']) &&
    typeof pkg.id === 'string' && /^[a-z][a-z0-9-]{0,29}\.[a-z][a-z0-9-]{0,29}$/.test(pkg.id) &&
    !pkg.id.startsWith('shop.') && Number.isSafeInteger(pkg.version) && pkg.version > 0 &&
    plain(pkg.author,80) && plain(pkg.name,80) && plain(pkg.description,400) &&
    ['stock','saving','discountFilter'].includes(pkg.kind) && validSettings(pkg.kind,pkg),
  'Проверьте поля, тип и параметры пакета. Пространство shop зарезервировано.')
}

export function extensions(db, { body, check, transaction, env=process.env }) {
  db.exec(`CREATE TABLE IF NOT EXISTS extensions(id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE IF NOT EXISTS extension_packages(
      id TEXT PRIMARY KEY, releases TEXT NOT NULL, installation TEXT, revision TEXT NOT NULL
    ) STRICT`)
  const sync = catalog(env)
  const active = () => db.prepare('SELECT id FROM extensions').all().map(row=>row.id)
  function packages() {
    const groups = bundled.map(pkg => ({id:pkg.id, releases:[pkg], revision:'bundled'}))
    for (const row of db.prepare('SELECT * FROM extension_packages ORDER BY id').all()) {
      const group = {id:row.id, releases:JSON.parse(row.releases),
        installation:JSON.parse(row.installation), revision:row.revision}
      const index = groups.findIndex(item=>item.id===row.id)
      if (index < 0) groups.push(group)
      else {
        const shipped = groups[index].releases[0]
        if (shipped.version > group.releases.at(-1).version) group.releases.push(shipped)
        groups[index] = group
      }
    }
    return groups
  }
  function widgets() {
    const result = []
    for (const row of db.prepare('SELECT installation FROM extension_packages WHERE installation IS NOT NULL ORDER BY id').all()) {
      const state = JSON.parse(row.installation)
      if (state.enabled) result.push({kind:state.kind,...state.settings})
    }
    return result
  }
  function mutate(data) {
    const {action, revision, settings, version} = data
    const upload = action === 'import'
    if (upload) validate(data.package,check)
    const id = upload ? data.package.id : data.id
    const groups = packages()
    const item = groups.find(group=>group.id === id)
    const releases = item?.releases ?? []
    const latest = releases.at(-1)
    let state = item?.installation
    if (upload) {
      const pkg = data.package
      check(item || groups.length < 100,'В каталоге уже 100 пакетов.')
      check(!latest || (latest.author === pkg.author && latest.kind === pkg.kind &&
        pkg.version > latest.version),'Нужна новая версия того же автора и типа.',409)
      check(releases.length < 50,'В каталоге уже 50 версий пакета.')
      releases.push(pkg)
    } else {
      check(item,'Пакет не найден.',404)
      check(revision === item.revision,'Каталог изменился. Откройте раздел заново.',409)
      if (action === 'install' || action === 'update') {
        const pkg = releases.find(entry=>entry.version === version)
        check(pkg && (action === 'install' ? !state : state && version > state.version),
          'Версия недоступна для установки.',409)
        // Retain explicit overrides only, so new defaults can take effect.
        const overrides = state?.overrides ?? {}
        state = {version, kind:pkg.kind, enabled:state?.enabled ?? true,
          settings:{label:pkg.label,limit:pkg.limit,...overrides}, overrides,
          previous:state ? {...state,previous:null} : null}
      } else if (action === 'forget') {
        check(!state && !id.startsWith('shop.'),'Сначала удалите установленный внешний модуль.')
        db.prepare('DELETE FROM extension_packages WHERE id=?').run(id)
        return
      } else {
        check(state,'Сначала установите пакет.',409)
        if (action === 'configure') {
          check(keys(settings,['label','limit']) && validSettings(state.kind,settings),'Проверьте подпись и порог.')
          const defaults = releases.find(pkg=>pkg.version===state.version)
          state.overrides = Object.fromEntries(Object.entries(settings).filter(([key,value])=>value!==defaults[key]))
          state.settings = settings
        } else if (action === 'enable' || action === 'disable') state.enabled = action === 'enable'
        else if (action === 'rollback') {
          check(state.previous,'Нет предыдущей версии.',409)
          state = {...state.previous, enabled:state.enabled}
        } else if (action === 'uninstall') state = null
        else check(false,'Неизвестное действие.')
      }
    }
    db.prepare(`INSERT INTO extension_packages VALUES(?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET releases=excluded.releases,
      installation=excluded.installation, revision=excluded.revision`)
      .run(id, JSON.stringify(releases), state ? JSON.stringify(state) : null, randomUUID())
  }
  async function api(req) {
    if (req.method === 'GET') return [...registry, ...packages()]
    check(req.method === 'PUT','Метод недоступен.',405)
    const data = await body(req)
    if (data.action === 'sync') {
      check(sync,'Общий каталог не настроен.',409)
      let releases
      try { releases = await sync() }
      catch { check(false,'Проверьте доступность, срок действия и подпись каталога.',502) }
      return transaction(db, () => {
        let added = 0
        const known = new Map(packages().flatMap(group => group.releases.map(pkg => [pkg.id+':'+pkg.version,pkg])))
        const latest = new Map(packages().map(group=>[group.id,group.releases.at(-1)]))
        for (const pkg of releases) validate(pkg,check)
        for (const pkg of releases.sort((a,b)=>a.version-b.version)) {
          const key = pkg.id+':'+pkg.version
          if (known.has(key)) {
            check(isDeepStrictEqual(known.get(key),pkg),'Версия в магазине отличается от опубликованной.',409)
            continue
          }
          const current = latest.get(pkg.id)
          if (current && pkg.version < current.version) {
            check(current.author === pkg.author && current.kind === pkg.kind,'Изменился автор или тип пакета.',409)
            continue
          }
          mutate({action:'import',package:pkg})
          latest.set(pkg.id,pkg)
          known.set(key,pkg)
          added++
        }
        return {added}
      })
    }
    check(!sync || data.action !== 'import','При подключённом каталоге загрузка из файла отключена.',409)
    if (data.action) return transaction(db, () => {
      mutate(data)
      return {widgets:widgets()}
    })
    const {id, enable} = data
    check(typeof enable === 'boolean' && registry.some(ext => ext.id === id),'Выберите расширение.')
    db.prepare(enable ? 'INSERT OR IGNORE INTO extensions VALUES (?)' : 'DELETE FROM extensions WHERE id=?').run(id)
    return active()
  }
  return { active, widgets, api, managed:!!sync }
}
