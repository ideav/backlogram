// #1308: один корпус и одни запросы для BM25 и MiniLM; exact проверяется top-1.
export const SITE_SEARCH_QUERIES = [
  { q: 'База знаний', urls: ['/knowledge-base.html'], exact: true },
  { q: 'Шаблонизатор', urls: ['/templater.html'], exact: true },
  { q: 'Услуги и цены', urls: ['/uslugi.html'], exact: true },
  { q: 'как найти дешёвого поставщика с учётом доставки', urls: ['/blog/posts/pereplata-v-zakupkah/', '/planirovanie-zakupok.html'] },
  { q: 'переехать с Битрикса в собственную систему', urls: ['/pereezd-s-bitrix24.html', '/sravnenie-s-bitrix-amocrm.html'] },
  { q: 'менеджеры должны видеть только своих покупателей', urls: ['/help/access.html#access-own-records', '/help/access.html#access-mask-value', '/help/access.html#access-mask-chain'] },
  { q: 'исчез справочник сотрудников', urls: ['/help/structure.html#structure-table-gone'] },
  { q: 'кто исправил данные вчера', urls: ['/help/data.html#data-journal-changes', '/help/access.html#access-audit-journal'] },
  { q: 'сделать копию заказа со всеми строками', urls: ['/help/data.html#data-record-copy'] },
  { q: 'пересчитать сумму при изменении количества', urls: ['/help/automation.html#automation-recalc-on-change'] },
  { q: 'упорядочить записи по алфавиту', urls: ['/help/data.html#data-sort', '/help/queries.html#queries-sort'] },
  { q: 'выгрузить таблицу в эксель', urls: ['/help/data.html#data-export-excel'] },
  { q: 'одинаковые записи повторяются, как убрать', urls: ['/help/data.html#data-dedupe', '/help/automation.html#automation-proc-remove-duplicates', '/help/queries.html#queries-data-quality-checks'] },
  { q: 'строить приложения и находить заказчиков', urls: ['/kurs/', '/kurs/adept.html', '/kurs/partner.html'] },
  { q: 'ключ для скрипта интеграции', urls: ['/help/access.html#access-api-token'] },
  { q: 'показать базу без регистрации', urls: ['/help/access.html#access-guest', '/help/access.html#access-secret-demo'] },
]
