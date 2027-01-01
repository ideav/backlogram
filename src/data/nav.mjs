/**
 * Навигация сайта — один источник для React-шапки и для статического HTML.
 *
 * Потребители:
 *   - src/components/Header.tsx        — живое меню (десктоп + бургер);
 *   - scripts/lib/static-nav.mjs       — блок ссылок в сыром HTML каждой страницы;
 *   - tests/issue-627-seo-audit.test.mjs — инварианты (нет страниц-сирот).
 *
 * Зачем: шапка рисуется React'ом, и в сыром HTML (то, что видит краулер без JS)
 * ссылок меню не было ни на одной из 51 страницы карты сайта — `uslugi.html` и
 * `kvintety-ili-tablicy.html` жили только в `sitemap.xml` (аудит 02.10.2026,
 * issue #627, п. 3). Чтобы меню попадало в HTML при сборке, его ссылки должны
 * быть данными, а не разметкой внутри компонента.
 */

/**
 * #1157: «Заменить Excel» ведёт на отдельный сайт excel-to-app.ru — в одну и ту же
 * вкладку с именем excel2app (повторный клик не плодит вкладки).
 */
export const EXCEL_APP_URL = 'https://excel-to-app.ru/'
export const EXCEL_APP_TARGET = 'excel2app'

/**
 * Атрибуты ссылки наружу: своя вкладка (`target`) или новая. rel без
 * noreferrer — Метрике excel-to-app.ru нужен реферер ideav.ru.
 */
export function externalLinkAttrs(link) {
  if (!link.external) return {}
  return link.target
    ? { target: link.target, rel: 'noopener' }
    : { target: '_blank', rel: 'noopener noreferrer' }
}

/** Ссылки верхнего уровня (видимы сразу, без раскрытия). */
export const headerNavLinks = [
  // #823: сайт делится на три основных раздела по аудитории — они и стоят
  // первыми в шапке вместо якорей главной (#827: процесс, примеры и цены
  // теперь живут в самих разделах).
  // Короткое «Автоматизация» — на 1024 px шапка тесная (#559, п. 5).
  { name: 'Заменить Excel', href: EXCEL_APP_URL, external: true, target: EXCEL_APP_TARGET },
  { name: 'Автоматизация', href: '/avtomatizaciya-biznesa.html' },
  { name: 'Разработчикам', href: '/razrabotchikam.html' },
  // #578: пункт ведёт на каталог услуг с ценами, а не на якорь главной —
  // Яндексу нужна отдельная страница услуг, чтобы считать сайт «сайтом услуг».
  { name: 'Услуги и цены', href: '/uslugi.html' },
  // `wideOnly`: на 1024–1279 px шапке не хватает места после трёх разделов
  // #823 — эти пункты видны с 1280 px, а уже́ — в подвале и в бургер-меню.
  { name: 'Больше CRM', href: '/sravnenie-s-bitrix-amocrm.html', wideOnly: true },
  { name: 'Блог', href: 'https://ideav.ru/blog/', external: true },
]

/** «Ещё...» — раскрывающийся список: сюда складываем новое и интересное. */
export const headerMoreLinks = [
  { name: 'Информационная система', href: '/informatsionnaya-sistema.html' },
  { name: 'Платформы с ИИ-агентами', href: '/agent-platforms.html' },
  { name: 'Решения вместо Excel', href: '/resheniya.html' },
  { name: 'Конструктор вместо Excel', href: '/konstruktor-prilozhenij.html' },
  // #1157: загрузка Excel — на excel-to-app.ru (форма на главной).
  { name: 'Excel → приложение', href: EXCEL_APP_URL, external: true, target: EXCEL_APP_TARGET },
  { name: 'Сопоставление каталогов', href: '/catalog-matching.html' },
  {
    name: 'Предпосылки no-code конструктора',
    href: 'https://ideav.ru/blog/posts/predposylki-no-code-konstruktora-integram/',
    external: true,
  },
  // Свежий пункт держим последним и помечаем «New»: список «Ещё» читают
  // сверху вниз, и новое заметнее в конце, чем в середине (issue #605).
  { name: 'Квинтеты или таблицы', href: '/kvintety-ili-tablicy.html' },
  // #642: хаб кластера «автоматизация бизнеса с ИИ».
  { name: 'Автоматизация бизнеса с ИИ', href: '/avtomatizaciya-biznesa-s-ii.html' },
  // #765: страница для будущих адептов — свежий пункт, «New» переехал сюда.
  { name: 'Путь адепта', href: '/put-adepta.html', badge: 'New' },
]

/**
 * Ссылки подвала по группам — один источник для src/components/Footer.tsx и для
 * статического блока. `icon: 'external'` — та самая иконка «ссылка наружу»,
 * которая стоит в подвале у двух пунктов; у остальных внешних её нет
 * исторически, и ставить её всем — не задача этого issue.
 */
export const footerNavGroups = [
  {
    title: 'Продукт',
    links: [
      // #823: три основных раздела сайта.
      { name: 'Заменить Excel', href: EXCEL_APP_URL, external: true, target: EXCEL_APP_TARGET },
      { name: 'Автоматизация бизнеса', href: '/avtomatizaciya-biznesa.html' },
      { name: 'Разработчикам', href: '/razrabotchikam.html' },
      // #1157: блок «Технология» ушёл с главной — ведём в раздел.
      { name: 'Технология', href: '/avtomatizaciya-biznesa.html#integration' },
      // #827: схема работы и примеры переехали в раздел «Автоматизация бизнеса»,
      // цены — в разделы и на /uslugi.html.
      // #1157: поисковые ключи прежней главной (#518) — пунктами подвала, на каждой
      // странице и в статическом блоке ссылок (scripts/lib/static-nav.mjs).
      { name: 'Информационные системы без кода', href: '/informatsionnaya-sistema.html' },
      { name: 'Автоматизация бизнес-процессов', href: '/avtomatizaciya-biznesa.html#problem' },
      { name: 'Управление бизнес-процессами', href: '/avtomatizaciya-biznesa.html#cases' },
      { name: 'Описание и анализ бизнес-процессов', href: '/avtomatizaciya-biznesa.html#project-types' },
      { name: 'Автоматизация рутинных задач', href: '/avtomatizaciya-biznesa-s-ii.html' },
      // #578: каталог услуг с ценами — сигнал «сайта услуг» для Яндекса.
      { name: 'Услуги и цены', href: '/uslugi.html' },
    ],
  },
  {
    title: 'Ресурсы',
    // #820: группа разрослась до 19 пунктов. Метрика за 01.08–30.10.2026:
    // наружу из подвала кликают RUTUBE (12) и Документацию (6+), внутрь — База
    // знаний, сравнение и решения (с главной); справочник API (запросы,
    // триггеры, процедуры, шаблонизатор) открывают почти только из самого
    // справочника, на правила и политику переходов не было. На виду — то, что
    // кликают, остальное свёрнуто под «Ещё…» (`more: true`). Свёрнутые ссылки
    // остаются в DOM — для краулера и статического блока ничего не теряется.
    links: [
      // backlogram#946: своя помощь вместо старой help.integram.io.
      { name: 'Помощь', href: '/help.html' },
      // backlogram#1032: словарь терминов — все слова сайта и каталога решений.
      { name: 'Словарь терминов', href: '/slovar-terminov.html', more: true },
      { name: 'База знаний', href: '/knowledge-base.html' },
      { name: 'Решения вместо Excel', href: '/resheniya.html' },
      { name: 'Интеграм vs Битрикс24 / AmoCRM', href: '/sravnenie-s-bitrix-amocrm.html' },
      { name: 'API для разработчиков', href: '/api.html' },
      { name: 'Портал курсов', href: 'https://ideav.ru/courses', external: true, more: true },
      { name: 'Блог', href: 'https://ideav.ru/blog/', external: true, icon: 'external' },
      // Самая кликаемая внешняя ссылка подвала (#820) — ставится только здесь.
      { name: 'RUTUBE', href: 'https://rutube.ru/channel/41204904/videos/', external: true },
      { name: 'Конструктор вместо Excel', href: '/konstruktor-prilozhenij.html', more: true },
      // backlogram#802: запросы — движок отчётов: адрес, форматы, параметры.
      { name: 'Запросы', href: '/queries.html', more: true },
      // python2node#866: триггеры кнопок — продолжение справочника API.
      { name: 'Триггеры кнопок', href: '/triggers.html', more: true },
      // ideav/crm#5260: запрос как хранимая процедура.
      { name: 'Хранимые процедуры', href: '/stored-procedures.html', more: true },
      // backlogram#798: шаблонизатор рабочих мест.
      { name: 'Шаблонизатор', href: '/templater.html', more: true },
      // ideav/crm#5364: каталог шаблонов баз.
      { name: 'Шаблоны решений', href: '/shablony-reshenij.html', more: true },
      // #843: партнёрская программа (переехала с integram.io).
      { name: 'Партнёрам', href: '/partners.html', more: true },
      { name: 'Токены', href: '/tokens.html', more: true },
      // #642: хаб кластера «автоматизация бизнеса с ИИ».
      { name: 'Автоматизация бизнеса с ИИ', href: '/avtomatizaciya-biznesa-s-ii.html', more: true },
      // #605: опросник по архитектуре хранения — приложение к меморандуму.
      { name: 'Квинтеты или таблицы', href: '/kvintety-ili-tablicy.html', more: true },
      // #765: путь адепта — как присоединиться к сообществу и зарабатывать.
      { name: 'Путь адепта', href: '/put-adepta.html', more: true },
      // #817: раздел для рекламы — в шапку не выводим, только неприметно в подвал.
      { name: 'ERP под ваш бизнес', href: '/erp-sistema.html', more: true },
    ],
  },
]

/**
 * Юридические ссылки — в нижней строке подвала рядом с реквизитами (#820):
 * из колонки «Ресурсы» они уехали, но остаются на каждой странице на виду.
 * Политика по 152-ФЗ должна быть общедоступна с любой страницы (issue #542);
 * соглашение живёт на ideav.ru, а не на чужом integram.io.
 */
export const footerLegalLinks = [
  { name: 'Правила использования', href: '/terms.html' },
  { name: 'Обработка персональных данных', href: '/privacy.html' },
  // ideav/courses#3: оферты партнёра и адепта — со страницы описания.
  { name: 'Партнёрам и адептам: условия', href: '/partner-adept.html' },
]

/**
 * Страницы карты сайта, на которые из меню и подвала ссылок нет: отраслевые
 * лендинги (их собирает хаб /resheniya.html), страница автора и каталог
 * сценариев движения ТМЦ. Нужны в статическом блоке, чтобы у краулера без JS
 * был путь к каждому URL из `sitemap.xml`, а не только к половине.
 */
export const staticExtraLinks = [
  // #1313: страницы карты сайта должны оставаться доступны без JavaScript.
  { name: 'Демо Битрикс24: как это работает', href: '/bitrix24-demo/kak-eto-rabotaet.html' },
  { name: 'Битрикс24: типовое ТЗ', href: '/bitrix24/tipovoe-tz.html' },
  { name: 'Битрикс24: ограничения', href: '/bitrix24/pochemu-nelzya.html' },
  { name: 'Квинтеты: тест', href: '/quiz.html' },
  { name: 'Курсы Интеграма', href: '/kurs/' },
  { name: 'Мини-курс', href: '/kurs/mini.html' },
  { name: 'Курс для адептов', href: '/kurs/adept.html' },
  { name: 'Курс для партнёров', href: '/kurs/partner.html' },
  { name: 'Агентская программа курсов', href: '/kurs/agents.html' },
  { name: 'Интеграторам Битрикс24', href: '/integratoram-bitrix24.html' },
  { name: 'Согласие на обработку данных', href: '/soglasie.html' },
  { name: 'Оферта для партнёров', href: '/partner-offer.html' },
  { name: 'Оферта для адептов', href: '/adept-offer.html' },
  { name: 'Разработка MVP', href: '/mvp.html' },
  { name: 'Интернет-магазин', href: '/internet-magazin.html' },
  { name: 'Миграция магазина', href: '/migraciya-magazina.html' },
  { name: 'Перенос интернет-магазина', href: '/internet-magazin/perenos.html' },
  { name: 'База заявок', href: '/baza-zayavok.html' },
  { name: 'Управление проектами', href: '/upravlenie-proektami.html' },
  { name: 'Планирование производства', href: '/planirovanie-proizvodstva.html' },
  { name: 'Складской учёт', href: '/skladskoy-uchet.html' },
  { name: 'Управление закупками', href: '/upravlenie-zakupkami.html' },
  { name: 'Финансовый учёт', href: '/finansovyy-uchet.html' },
  { name: 'Кадровый учёт', href: '/kadrovyy-uchet.html' },
  { name: 'CRM: учёт клиентов', href: '/crm-uchet-klientov.html' },
  { name: 'Переезд с Битрикс24', href: '/pereezd-s-bitrix24.html' },
  { name: 'Учёт договоров', href: '/uchet-dogovorov.html' },
  { name: 'Управленческий учёт', href: '/upravlencheskiy-uchet.html' },
  { name: 'Движение ТМЦ и ДС', href: '/dvizhenie-tmc-i-ds.html' },
  { name: 'Дашборд собственника поверх Битрикс24', href: '/dashbord-sobstvennika-bitrix24.html' },
  // python2node#1203: посадочные с калькулятором потерь.
  { name: 'Поиск по документам', href: '/poisk-po-dokumentam.html' },
  { name: 'Планирование закупок', href: '/planirovanie-zakupok.html' },
  { name: 'Платёжный календарь', href: '/platezhnyj-kalendar.html' },
  // backlogram#913: калькулятор потерь по ИНН.
  { name: 'Оценка потерь по ИНН', href: '/ocenka-po-inn.html' },
  { name: 'Алексей Семёнов', href: '/alexey-semenov.html' },
  // #642: страницы кластера «ИИ для бизнеса» (хаб — в меню «Ещё» и в подвале).
  { name: 'ИИ-агенты для бизнеса', href: '/ii-agenty-dlya-biznesa.html' },
  { name: 'Внедрение ИИ в бизнес', href: '/vnedrenie-ii-v-biznes.html' },
  { name: 'ИИ в 1С, Битрикс24 и amoCRM', href: '/ii-v-1c-bitrix24-amocrm.html' },
  { name: 'Локальный ИИ для бизнеса', href: '/lokalnyj-ii-dlya-biznesa.html' },
  { name: 'ИИ для интеграторов', href: '/ii-dlya-integratorov.html' },
  // #1149: тиражирование решения в базе клиента (ссылка — со страницы «Партнёрам»).
  { name: 'Как развернуть решение у клиента', href: '/partner-deploy.html' },
]

/** Все внутренние ссылки статического блока, без внешних и без дублей. */
export function staticNavLinks() {
  const all = [
    ...headerNavLinks,
    ...headerMoreLinks,
    ...footerNavGroups.flatMap((g) => g.links),
    ...footerLegalLinks,
    ...staticExtraLinks,
  ]
  const seen = new Set()
  const out = []
  for (const link of all) {
    if (link.external) continue
    const href = link.href
    if (seen.has(href)) continue
    seen.add(href)
    out.push({ name: link.name, href })
  }
  return out
}
