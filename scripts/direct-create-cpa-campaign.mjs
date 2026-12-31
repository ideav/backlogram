#!/usr/bin/env node
/**
 * Создаёт в Яндекс.Директе пару кампаний «Excel → приложение» со стратегией
 * оплаты за конверсии — поисковую и сетевую. Всё создаётся ОСТАНОВЛЕННЫМ:
 * объявления остаются черновиками (на модерацию не отправляются), кампании
 * приостанавливаются сразу после создания. Включает человек руками.
 *
 * Схема кампании и обоснование цифр — docs/marketing/excel-cpa-campaign.md.
 * Лендинг, цели и защита целевой цели — site-excel/README.md.
 *
 * Без --apply скрипт ничего не отправляет, а печатает запросы: так видно, что
 * именно уйдёт в боевой кабинет.
 *
 *   node scripts/direct-create-cpa-campaign.mjs            # сухой прогон
 *   node scripts/direct-create-cpa-campaign.mjs --apply    # создать
 *
 * Профиль (CAMPAIGN_PROFILE) выбирает посадочную и всё, что от неё зависит:
 * тексты, быстрые ссылки, фразы, минус-слова, имена кампаний.
 *   excel      главная, цель signup_click (по умолчанию)
 *   praktikum  /praktikum/, цель praktikum_click (issue #668)
 *   praktikum-roles  та же посадочная, гипотезы по ролям: на каждую группу
 *              фраз свои 4 кампании и свои объявления (issue #670)
 *   adept      /adept/, цель adept_click (issue #674)
 *   partner    /partner/, цель partner_click (issue #674)
 *   praktikum-junk, adept-junk, partner-junk  те же посадочные и цели,
 *              мусорные ключи без минус-слов, охват на всех (issue #688)
 *   put-adepta ideav.ru/put-adepta.html, фразы адептов, оплата за клики —
 *              проверка гипотезы «реальные проекты с цифрами привлекают
 *              адептов лучше, чем /adept/»
 *   tpl        страницы «нужна табличка» (issue #790): своя посадочная у
 *              каждой группы, максимум кликов, только поиск по будням днём
 *   erp        ideav.ru/erp-sistema.html (issue #817), цель erp_lead, максимум
 *              кликов, поиск и сети по будням днём
 *   cluster    шесть посадочных по кластерам запросов (issue #837): склад,
 *              калькуляция, расходы, «Excel не справляется», журналы, ИИ —
 *              по кампании на страницу, поиск по будням днём, максимум кликов
 *   focus      ideav.ru/reshenie.html?f=<фокус> (issue #933): десять фокусов —
 *              десять кампаний, H1 из {keyword}, оплата за focus_click
 *
 * Окружение:
 *   DIRECT_TOKEN     OAuth-токен Директа (обязателен для --apply)
 *   SITE_URL         адрес лендинга, например https://example.ru
 *   METRIKA_ID       счётчик Метрики нового домена
 *   CAMPAIGN_PROFILE excel | praktikum | praktikum-roles | adept | partner | put-adepta
 *                    (по умолчанию excel)
 *   GOAL_ID          id целевой цели профиля в этом счётчике (у профилей
 *                    с оплатой за клики необязателен)
 *   CPA_RUB          цена конверсии днём, ₽ (по умолчанию — у профиля, иначе 500)
 *   NIGHT_CPA_RUB    цена конверсии ночью, ₽ (по умолчанию — у профиля, иначе CPA_RUB / 10)
 *   WEEKLY_RUB       недельный лимит расхода, ₽ (по умолчанию 10000)
 *   GOAL_VALUE_RUB   ценность цели для Директа, ₽ (по умолчанию — у профиля)
 *   STRATEGY         conversions — оплата за конверсии вместо стратегии профиля
 *   VARIANT          пометка копии: « · CPA» в имени, «-cpa» в utm_campaign
 *   CAMPAIGN_ONLY    создать только кампании, в slug которых есть эта строка,
 *                    например network — досоздать сети, если Директ оборвал прогон
 */

import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

import { call as apiCall } from './lib/direct-api.mjs'
import { CORE_FILE, loadNegatives } from './excel-cpa-import-core.mjs'

const MICRO = 1_000_000
const REGION_RUSSIA = 225

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const KEYWORDS_FILE = path.resolve(__dirname, '../docs/marketing/excel-cpa-campaign.keywords.json')
const PRAKTIKUM_KEYWORDS_FILE = path.resolve(__dirname, '../docs/marketing/praktikum-cpa.keywords.json')
const ROLES_KEYWORDS_FILE = path.resolve(__dirname, '../docs/marketing/praktikum-roles.keywords.json')
const ROLES_ADS_FILE = path.resolve(__dirname, '../docs/marketing/praktikum-roles.ads.json')
const marketing = name => path.resolve(__dirname, '../docs/marketing', name)

const apply = process.argv.includes('--apply')

/**
 * Посадочные, под которые умеет собирать кампании скрипт. Общее у всех —
 * стратегия, смены день/ночь и раздельные поиск и сети; различается всё,
 * что видит человек и по чему Директ ищет аудиторию.
 */
export const PROFILES = {
  excel: {
    title: 'Excel-CPA',
    slug: 'excel-cpa',
    path: '/',
    goalName: 'signup_click',
    // Ценность цели — не чек разбора, а ожидаемая выручка с одной записи:
    // 20 000 ₽ при гипотезе «продаётся каждая пятая». Гипотеза не проверена,
    // см. раздел «Чего в этой схеме нет» в описании кампании.
    goalValueRub: 4000,
    keywordFiles: [KEYWORDS_FILE, CORE_FILE],
    allowedNegatives: [],
    // Цифры в текстах — ровно те, что на лендинге (site-excel/src/Pricing.tsx,
    // Landing.tsx): расхождение с посадочной модерация Директа отбивает.
    ads: [
      {
        Title: 'Excel остаётся Excel’ем',
        Title2: 'Сделаем из него приложение',
        Text: 'Пришлите таблицу — через 45 минут покажем приложение на ваших данных. Бесплатно.',
      },
      {
        Title: 'Учёт из Excel — в приложение',
        Title2: 'Демо бесплатно, 45 минут',
        Text: 'Формы, права доступа и отчёты вместо файла в почте. Облако от 1 950 ₽/мес.',
      },
      {
        Title: 'Из таблиц — в систему учёта',
        Title2: 'Покажем на ваших файлах',
        Text: 'Кейсы: корма, рулоны, продажи. Разбор процесса с ТЗ — 20 000 ₽. Сервер в России.',
      },
    ],
    sitelinks: [
      { Title: 'Сколько стоит', Description: 'Демонстрация бесплатно, облако от 1 950 ₽ в месяц', anchor: 'ceny' },
      { Title: 'Кейсы клиентов', Description: 'Было в Excel — стало приложением: корма, рулоны, продажи', anchor: 'keysy' },
      { Title: 'Как это работает', Description: 'Как агент читает структуру ваших таблиц', anchor: 'kak' },
      { Title: 'Сравнение с Power Apps', Description: 'Чем Интеграм отличается от Power Apps и Quickbase', anchor: 'sravnenie' },
    ],
    callouts: ['Демонстрация бесплатно', 'Сервер в России', 'Реестр российского ПО', 'Облако от 1 950 ₽/мес'],
  },
  praktikum: {
    title: 'Практикум-CPA',
    slug: 'praktikum-cpa',
    path: '/praktikum/',
    goalName: 'praktikum_click',
    // Цена практикума: та же ценность, что у цели praktikum_lead.
    goalValueRub: 4900,
    // Решение владельца 07.10.2026 (#666): 200 ₽ днём, 10 ₽ ночью.
    cpaRub: 200,
    nightCpaRub: 10,
    keywordFiles: [PRAKTIKUM_KEYWORDS_FILE],
    // Практикум — это и есть обучение: человек, который ищет курс или урок
    // по нейросетям, здесь целевой. Остальная «учёба» (школа, ЕГЭ, студент,
    // диплом) по-прежнему минусуется.
    allowedNegatives: ['курс', 'обучение', 'практикум', 'вебинар', 'урок', 'тренинг', 'семинар'],
    // Цифры — с /praktikum/ (site-excel/src/content.ts, PRAKTIKUM).
    ads: [
      {
        Title: 'Свой первый ИИ-проект за час',
        Title2: 'На вашем файле Excel',
        Text: 'ИИ-агент собирает приложение из вашей таблицы, за час разбираем его вместе.',
      },
      {
        Title: 'Практикум по ИИ: 1 час онлайн',
        Title2: '4 900 ₽, на ваших данных',
        Text: 'Программировать и писать промпты не нужно. Уходите со ссылкой на приложение.',
      },
      {
        Title: 'Нейросеть и ваш Excel',
        Title2: 'Практикум для новичков',
        Text: 'Формы, роли и отчёты из вашей таблицы. Час с ведущим — 4 900 ₽, онлайн.',
      },
    ],
    sitelinks: [
      { Title: 'Что нужно уметь', Description: 'Хватит Excel на уровне пользователя и видеосвязи', anchor: 'porog' },
      { Title: 'Программа часа', Description: 'От цели до ссылки на приложение — по минутам', anchor: 'programma' },
      { Title: 'Как подготовиться', Description: 'Рабочий файл, одна фраза о цели и пара расчётов', anchor: 'podgotovka' },
      { Title: 'Записаться', Description: 'Час онлайн на вашем файле — 4 900 ₽', anchor: 'zapis' },
    ],
    callouts: ['1 час онлайн', 'На вашем файле', 'Без программирования', 'Ссылка на приложение'],
  },
  // Рекрутинг (issue #674): адепты и партнёры — две раздельные четвёрки
  // кампаний, по 4 группы фраз × 12 объявлений, как у практикума (#670).
  // Денег с заявки сразу нет — ни у адепта, ни у партнёра, — поэтому ценность
  // цели условная: гипотеза для обучения стратегии, менять решает владелец.
  adept: {
    title: 'Адепты-CPA',
    slug: 'adept-cpa',
    path: '/adept/',
    goalName: 'adept_click',
    goalValueRub: 1000,
    keywordFiles: [marketing('adept-cpa.keywords.json')],
    adsFile: marketing('adept-cpa.ads.json'),
    ads: [],
    // Адепт ищет подработку, профессию и обучение — общие минус-слова главной
    // эти запросы бы погасили. Вакансии, резюме, школа и студенты минусуются
    // по-прежнему: адепт — не найм и не учёба ради диплома.
    allowedNegatives: ['подработка', 'фриланс', 'фрилансер', 'профессия', 'преподаватель', 'обучение', 'курс', 'вебинар', 'заработок', 'заработать'],
    sitelinks: [
      { Title: 'Кого ищем', Description: 'Объясняете просто и уверенно работаете с таблицами', anchor: 'kogo-ishchem' },
      { Title: 'Что получает адепт', Description: 'Обучение и платформа бесплатно, заказчики от партнёров', anchor: 'chto-poluchite' },
      { Title: 'Кто кому платит', Description: 'Платформа, адепт, заказчик и партнёр — правило денег', anchor: 'model' },
      { Title: 'Оставить заявку', Description: 'Пара строк о себе — в телеграм или на почту', anchor: 'zayavka' },
    ],
    callouts: ['Обучение бесплатно', 'Платформа бесплатно', 'Оплата вам напрямую', 'Заказчики от партнёров'],
  },
  partner: {
    title: 'Партнёры-CPA',
    slug: 'partner-cpa',
    path: '/partner/',
    goalName: 'partner_click',
    goalValueRub: 1000,
    keywordFiles: [marketing('partner-cpa.keywords.json')],
    adsFile: marketing('partner-cpa.ads.json'),
    ads: [],
    // Целевые запросы включают процент за клиента и заработок на рекомендациях.
    allowedNegatives: ['процент', 'заработок', 'заработать'],
    sitelinks: [
      { Title: 'Кому подходит', Description: 'Консультантам, бухгалтерам, интеграторам и агентствам', anchor: 'komu-podhodit' },
      { Title: 'Как это работает', Description: 'Вы знакомите заказчика, адепт делает проект', anchor: 'kak-ustroeno' },
      { Title: 'Кто кому платит', Description: 'Процент тому, кто привёл заказчика, — всегда', anchor: 'model' },
      { Title: 'Стать партнёром', Description: 'Напишите — договоримся о проценте от 15 до 40%', anchor: 'zayavka' },
    ],
    callouts: ['15–40% с выручки', 'Проект делает адепт', 'Программировать не нужно', 'Процент платит платформа'],
  },
}

/**
 * Гипотезы по ролям (issue #670): та же посадочная и цель, но фразы разбиты по
 * роли, чью работу на практикуме делает ИИ, и у каждой роли свои кампании —
 * так результат каждой гипотезы виден отдельно. Кампании профиля praktikum
 * (#668) не трогаются.
 */
PROFILES['praktikum-roles'] = {
  ...PROFILES.praktikum,
  title: 'Практикум-роль',
  slug: 'praktikum-role',
  keywordFiles: [ROLES_KEYWORDS_FILE],
  // У каждой группы 12 своих объявлений; profile.ads — запасные.
  adsFile: ROLES_ADS_FILE,
  campaignPerGroup: true,
}

/**
 * Мусорные ключи (issue #688): те же посадочные и цели, что у практикума,
 * адептов и партнёров, но фразы — абстрактные слова («кружка», «гитара»,
 * «степлер»), а минус-слов нет совсем: кто ищет работу или реферат, тоже может
 * интересоваться ИИ. Отдельные кампании, чтобы случайные показы без конверсий
 * не мешали обучению стратегии основных. Фразы трёх профилей не пересекаются —
 * docs/marketing/junk-cpa-campaign.md, scripts/junk-build-keywords.mjs.
 */
for (const [name, title] of [['praktikum', 'Практикум-мусор'], ['adept', 'Адепты-мусор'], ['partner', 'Партнёры-мусор']]) {
  PROFILES[`${name}-junk`] = {
    ...PROFILES[name],
    title,
    slug: `${name}-junk`,
    keywordFiles: [marketing(`${name}-junk.keywords.json`)],
    adsFile: marketing(`${name}-junk.ads.json`),
    noNegatives: true,
    // Решение владельца 08.10.2026 (#688): 100 ₽ днём, 10 ₽ ночью — у всех трёх.
    cpaRub: 100,
    nightCpaRub: 10,
  }
}

/**
 * Путь адепта: та же аудитория, что у /adept/ (фразы и минус-слова — оттуда),
 * но посадочная — ideav.ru/put-adepta.html с двумя настоящими проектами,
 * часами и бюджетами. Гипотеза: такая страница приводит адептов лучше, чем
 * обещания /adept/. Сравнивать с кампаниями «Адепты-CPA» (715167867…976).
 *
 * Стратегия — максимум кликов, как у всего кабинета с 09.10.2026
 * (direct-switch-to-clicks.mjs): оплата за конверсии без истории цели не
 * входит в аукцион. Целевая цель страницы — `lead` с source=adept (отправка
 * формы «Оставить заявку»), она в счётчике ideav.ru, а не excel-to-app.ru.
 */
PROFILES['put-adepta'] = {
  ...PROFILES.adept,
  title: 'Путь адепта',
  slug: 'put-adepta',
  path: '/put-adepta.html',
  goalName: 'lead',
  adsFile: marketing('put-adepta.ads.json'),
  strategy: 'clicks',
  weeklyRub: 300,
  clickCeilingRub: { search: 25, network: 10 },
  // Цифры и обещания — ровно со страницы (src/data/adeptPath.mjs).
  sitelinks: [
    { Title: 'Пять шагов', Description: 'От первого приложения до своих заказчиков', anchor: 'steps' },
    { Title: 'Два проекта с цифрами', Description: 'ПакЛайн и СПЗ: часы, бюджеты и что получил заказчик', anchor: 'cases' },
    { Title: 'Оставить заявку', Description: 'Имя, Telegram и пара строк об опыте', anchor: 'zayavka' },
    { Title: 'Сообщество адептов', Description: 'Заказы, консультации и бесплатное время ИИ-агентов', anchor: 'soobshchestvo' },
  ],
  callouts: ['Ставку назначаете сами', 'Код пишет ИИ-агент', 'Заказчиков даёт команда', 'Партнёрам 15–40%'],
}

/**
 * «Шаблоны» (issue #790): люди, которые ищут готовую таблицу — табель,
 * приход-расход, журнал выдачи. У каждой группы своя посадочная страница
 * (path в template-seekers.keywords.json) и своя метка utm_campaign=tpl-<slug>.
 * Стратегия — максимум кликов (план §5): 1 000 ₽ в неделю на группу, потолок
 * 15 ₽. Только поиск и только будни 8:00–20:00: ночью клик вчетверо дороже,
 * а заявок ноль (отчёт 25.08–23.10). Минус-слова — свой список
 * template-seekers.negatives.json: общий excel-cpa-negatives.json в нём
 * нельзя, там минусуются «шаблон» и «скачать» — слова этой аудитории.
 */
PROFILES.tpl = {
  title: 'Шаблоны',
  slug: 'tpl',
  path: '/',
  goalName: 'lead',
  strategy: 'clicks',
  weeklyRub: 1000,
  clickCeilingRub: { search: 25, network: 15 },
  campaignPerGroup: true,
  places: ['search'],
  shifts: ['day'],
  days: [1, 2, 3, 4, 5],
  dayHours: { from: 8, to: 20 },
  keywordFiles: [marketing('template-seekers.keywords.json')],
  adsFile: marketing('template-seekers.ads.json'),
  negativesFile: marketing('template-seekers.negatives.json'),
  ads: [],
  sitelinks: [
    { Title: 'Что внутри шаблона', Description: 'Коды, праздники и итоги — считаются сами', anchor: 'shablon' },
    { Title: 'Онлайн-версия', Description: 'Тот же учёт, но с телефона и без пересылки файла', anchor: 'onlayn' },
    { Title: 'Своя копия', Description: 'Скопируем демо-базу под вас, бесплатно', anchor: 'kopiya' },
    { Title: 'Вопросы и ответы', Description: 'Бесплатно ли, где хранятся данные, что дальше', anchor: 'faq' },
  ],
  callouts: ['Скачивание без формы', 'Онлайн с телефона', 'Без регистрации', 'Сервер в России'],
}

/**
 * «ERP-кастомизация» (issue #817): ideav.ru/erp-sistema.html, своя цель
 * erp_lead. Три группы фраз — общий спрос, «под себя», замена 1С/SAP.
 * Вход на поиск дорогой (прогноз 29.10.2026: гарантия 100–600 ₽, у «erp
 * система» — 400+ ₽), поэтому максимум кликов с потолком — показываемся,
 * где клик дешевле потолка, — и сети рядом. B2B: только будни 8:00–20:00,
 * ночной смены нет. Минус-слова свои: в общем списке есть «программа».
 */
PROFILES.erp = {
  title: 'ERP-кастомизация',
  slug: 'erp',
  path: '/erp-sistema.html',
  goalName: 'erp_lead',
  strategy: 'clicks',
  weeklyRub: 2000,
  clickCeilingRub: { search: 100, network: 15 },
  shifts: ['day'],
  days: [1, 2, 3, 4, 5],
  dayHours: { from: 8, to: 20 },
  keywordFiles: [marketing('erp.keywords.json')],
  adsFile: marketing('erp.ads.json'),
  negativesFile: marketing('erp.negatives.json'),
  ads: [],
  // Якоря — секции src/pages/ErpSistema.tsx, они же есть в снапшоте без JS.
  sitelinks: [
    { Title: 'Как это работает', Description: 'Лучшие практики, подгонка под вас и своё сверху', anchor: 'formula' },
    { Title: 'Контуры ERP', Description: 'Продажи, склад, производство, финансы, отчёты', anchor: 'kontury' },
    { Title: 'Этапы и цены', Description: 'Разбор с ТЗ — 20 000 ₽, пилот за 2 недели', anchor: 'etapy' },
    { Title: 'Обсудить вашу ERP', Description: 'Расскажите о процессах — предложим первый контур', anchor: 'zayavka' },
  ],
  callouts: ['Пилот за 2 недели', 'Облако или свой сервер', 'Изменения без релизов', 'Обмен с 1С'],
}

/**
 * «Excel→приложение» по кластерам (issue #837): шесть посадочных под группы
 * запросов, на которых рекламные посетители задерживались или оставляли
 * заявки (Метрика, 08.10–02.11.2026). У каждой страницы своя кампания и своя
 * метка utm_campaign=cl-<slug>, как у «Шаблонов»: поиск, будни 8:00–20:00,
 * максимум кликов. Минус-слова свои — cluster.negatives.json.
 * Быстрые ссылки: у посадочных один якорь (#kontakty), поэтому три ссылки
 * ведут на разделы главной (path), четвёртая — к заявке на самой посадочной.
 */
PROFILES.cluster = {
  title: 'Excel→приложение',
  slug: 'cl',
  path: '/',
  goalName: 'lead',
  strategy: 'clicks',
  weeklyRub: 1500,
  clickCeilingRub: { search: 40, network: 15 },
  campaignPerGroup: true,
  places: ['search'],
  shifts: ['day'],
  days: [1, 2, 3, 4, 5],
  dayHours: { from: 8, to: 20 },
  keywordFiles: [marketing('cluster.keywords.json')],
  adsFile: marketing('cluster.ads.json'),
  negativesFile: marketing('cluster.negatives.json'),
  ads: [],
  sitelinks: [
    { Title: 'Цены', Description: 'Демо бесплатно, разбор 20 000 ₽, пилот от 93 750 ₽', anchor: 'ceny', path: '/' },
    { Title: 'Кейсы', Description: 'Какие приложения уже сделали из таблиц', anchor: 'keysy', path: '/' },
    { Title: 'Как это происходит', Description: 'Присылаете таблицу — через 45 минут демо', anchor: 'kak-proishodit', path: '/' },
    { Title: 'Оставить заявку', Description: 'Пришлите таблицу — покажем приложение на ней', anchor: 'kontakty' },
  ],
  callouts: ['Демо бесплатно', 'Пилот за 2 недели', 'Данные в России', 'На ваших данных'],
}

/**
 * «Фокусы» (backlogram#933): один шаблон ideav.ru/reshenie.html?f=<id> с H1
 * из {keyword} (PR #931, python2node#1233), десять фокусов — десять кампаний,
 * как у cluster. Стратегия — та, на которой кабинет крутится с 02.11.2026:
 * оплата за конверсии по цели focus_click счётчика ideav.ru (GOAL_ID 681041000):
 * клик «Записаться на разбор», который появляется только после первой кнопки и
 * засчитывается с проверкой на человека (src/lib/humanGoal.ts, PR #935).
 * 225 ₽ — как у работающих «· CPA»-копий. Поиск, будни 8:00–20:00.
 * Якоря посадочной — #case и #lead (src/pages/FocusLanding.tsx); «Все задачи»
 * ведёт на список фокусов (та же страница без ?f=), «Конфигуратор» — на
 * FOCUS_CTA_URL.
 */
PROFILES.focus = {
  title: 'Фокус',
  slug: 'focus',
  path: '/reshenie.html',
  goalName: 'focus_click',
  strategy: 'conversions',
  cpaRub: 225,
  weeklyRub: 1500,
  goalValueRub: 0,
  clickCeilingRub: { search: 60, network: 15 },
  campaignPerGroup: true,
  places: ['search'],
  shifts: ['day'],
  days: [1, 2, 3, 4, 5],
  dayHours: { from: 8, to: 20 },
  keywordFiles: [marketing('focus.keywords.json')],
  adsFile: marketing('focus.ads.json'),
  negativesFile: marketing('focus.negatives.json'),
  ads: [],
  sitelinks: [
    { Title: 'Пример внедрения', Description: 'Обезличенный кейс: с чего начали и что подключили', anchor: 'case' },
    { Title: 'Обсудить пилот', Description: 'Расскажите о задаче — разберём процесс за час', anchor: 'lead' },
    { Title: 'Все задачи', Description: 'Склад, заказы, договоры, бюджет, персонал и другие', path: '/reshenie.html' },
    { Title: 'Конфигуратор', Description: 'Отрасль, решения и смета пилота', path: '/ai-transform/' },
  ],
  callouts: ['Пилот за неделю', 'На ваших данных', 'Интеграция с 1С', 'Внедрение по шагам'],
}

/**
 * «Решения» (backlogram#1017): по кампании на карточку каталога ideav.ru/solutions/<slug>
 * и одна на сам каталог. В кампании две группы (поле `campaign` у группы в
 * solutions.keywords.json): запросы про систему — 3 объявления, запросы про задачу —
 * ещё 2, итого 5 (больше трёх в группе Директ не держит). Платим за sol_lead —
 * заявку с портала, отправленную человеком (crm#5698, защита в download/solutions/app.js).
 * Картинка объявления — фото карточки (docs/marketing/solutions-images/<кампания>.jpg).
 */
PROFILES.solutions = {
  title: 'Решения',
  slug: 'sol',
  path: '/solutions/catalog',
  goalName: 'sol_lead',
  strategy: 'conversions',
  cpaRub: 150,
  weeklyRub: 1500,
  goalValueRub: 0,
  clickCeilingRub: { search: 60, network: 15 },
  campaignPerGroup: true,
  places: ['search'],
  shifts: ['day'],
  days: [1, 2, 3, 4, 5],
  dayHours: { from: 8, to: 20 },
  keywordFiles: [marketing('solutions.keywords.json')],
  adsFile: marketing('solutions.ads.json'),
  negativesFile: marketing('solutions.negatives.json'),
  imagesDir: marketing('solutions-images'),
  ads: [],
  sitelinks: [
    { Title: 'Оставить заявку', Description: 'Покажем демо и подстроим решение под вашу задачу', anchor: '/apply' },
    { Title: 'Каталог решений', Description: 'WFM, BI, MDM, Service Desk, MES и другие системы', path: '/solutions/catalog' },
    { Title: 'ИИ-трансформация', Description: 'Как ИИ подстраивает систему под процессы компании', path: '/ai-transform/' },
  ],
  callouts: ['Под вас за 1 день', 'Работает поверх 1С', 'Демо по заявке', 'Ваши правила и данные'],
}

/**
 * «Лендинг» (рекламные лендинги bl#1062 и bl#1068, шаблон AdLanding): по кампании
 * на каждую из девяти страниц, одна группа с длинным хвостом фраз — такие запросы
 * дешевле общих. Платим за ad_lp_cta — нажатие кнопки заявки или отправку формы
 * человеком (src/lib/humanGoal.ts; бот уходит в ad_lp_cta_blocked). Только поиск,
 * ежедневно 7:00–23:00 мск (решение владельца 05.12.2026). Без imagesDir: картинка объявлению на поиске не нужна.
 */
PROFILES.ad = {
  title: 'Лендинг',
  slug: 'lp',
  path: '/avtomatizaciya-po-vashim-pravilam.html',
  goalName: 'ad_lp_cta',
  strategy: 'conversions',
  cpaRub: 150,
  weeklyRub: 1000,
  goalValueRub: 0,
  clickCeilingRub: { search: 40, network: 10 },
  campaignPerGroup: true,
  places: ['search'],
  shifts: ['day'],
  days: [1, 2, 3, 4, 5, 6, 7],
  dayHours: { from: 7, to: 23 },
  keywordFiles: [marketing('ad-landings.keywords.json')],
  adsFile: marketing('ad-landings.ads.json'),
  negativesFile: marketing('ad-landings.negatives.json'),
  ads: [],
  sitelinks: [
    { Title: 'Оставить заявку', Description: 'Расскажите о задаче — покажем демо на ваших данных', anchor: 'lead' },
    { Title: 'Кейсы внедрений', Description: 'Обезличенные проекты: с чего начали и что подключили', path: '/avtomatizaciya-biznesa.html', anchor: 'cases' },
    { Title: 'Каталог решений', Description: 'WFM, BI, MDM, Service Desk, MES и другие системы', path: '/solutions/catalog' },
  ],
  callouts: ['Демо за 45 минут', 'На ваших данных', 'Интеграция с 1С', 'Можно на своих серверах'],
}

/**
 * «Мини-курс лендинг»: рекламные лендинги бесплатного мини-курса excel-to-app.ru/kurs/lp-*.html
 * (ideav/courses, приёмы zerocoder.ru). Кабинет excel-to-app (бонус привязан к домену),
 * счётчик школы 114076360, оплата за course_signup 722942595 — первый вход ученика на портал
 * ideav.ru/courses (crm#5933), без входа через Яндекс или почту с капчей её не получить.
 * Без utm_term: так ссылки старой кампании мини-курса и новых совпадают по меткам.
 */
PROFILES['mini-lp'] = {
  title: 'Мини-курс лендинг',
  slug: 'kurs-lp',
  path: '/kurs/',
  goalName: 'course_signup',
  strategy: 'conversions',
  cpaRub: 150,
  weeklyRub: 1000,
  goalValueRub: 0,
  clickCeilingRub: { search: 30, network: 10 },
  campaignPerGroup: true,
  noUtmTerm: true,
  places: ['search'],
  shifts: ['day'],
  days: [1, 2, 3, 4, 5, 6, 7],
  dayHours: { from: 7, to: 23 },
  keywordFiles: [marketing('mini-lp.keywords.json')],
  adsFile: marketing('mini-lp.ads.json'),
  negativesFile: marketing('mini-lp.negatives.json'),
  ads: [],
  sitelinks: [
    { Title: 'Записаться бесплатно', Description: 'Доступ к урокам придёт на почту, карта не нужна', anchor: 'pay-mini' },
    { Title: 'О мини-курсе', Description: 'Первое web-приложение из Excel за вечер: 7 уроков', path: '/kurs/' },
  ],
  callouts: ['Бесплатно', '7 коротких уроков', '2–3 часа', 'Без программирования'],
}

/**
 * «Интеграторы Б24» (bl#1127): реклама для партнёров и интеграторов — сегменты
 * b24 (удержать уходящего клиента), freelance (внедрение под заказ), amo (вторая
 * CRM в линейку), start (сравнить партнёрские программы). Посадка
 * /integratoram-bitrix24.html (PR #1229), оплата за b24_partner_lead — заявку
 * партнёра с этой страницы; b24_partner_interest диагностическая, в оплату не
 * входит. UTM с макросами {campaign_id}/{gbid}/{ad_id} и utm_term={keyword} на
 * поиске / {source} в сетях (ТЗ #1127). Группы с полем places уходят только на
 * свою площадку: тематика РСЯ собрана отдельно от поиска. Кампании создаются
 * остановленными, объявления — черновиками; запуск и ставки — владелец.
 */
PROFILES['b24-partners'] = {
  title: 'Интеграторы Б24',
  slug: 'b24p',
  path: '/integratoram-bitrix24.html',
  goalName: 'b24_partner_lead',
  strategy: 'conversions',
  cpaRub: 500,
  weeklyRub: 3000,
  goalValueRub: 0,
  utmMacros: true,
  places: ['search', 'network'],
  shifts: ['day'],
  days: [1, 2, 3, 4, 5, 6, 7],
  dayHours: { from: 7, to: 23 },
  keywordFiles: [marketing('b24-partners.keywords.json')],
  adsFile: marketing('b24-partners.ads.json'),
  negativesFile: marketing('b24-partners.negatives.json'),
  imagesDir: marketing('b24-partners-images'),
  ads: [],
  sitelinks: [
    { Title: 'Расчёт партнёра', Description: 'Комиссия с оплат клиента и с лицензии — пример расчёта', anchor: 'economics' },
    { Title: 'Пример ТЗ', Description: 'Типовое ТЗ внедрения — то, что просят клиенты', anchor: 'case' },
    { Title: 'Вопросы и ответы', Description: 'Что переносится, что настраивается, как с поддержкой', anchor: 'faq' },
    { Title: 'Оставить заявку', Description: 'Обсудим пилот с вашим клиентом', anchor: 'zayavka' },
  ],
  callouts: ['Демо копии Битрикс24', 'Свой ценник внедрения', 'Поддержку даёт IDEAV', 'Сервер в России'],
}

/**
 * Копии кампаний профиля с другой стратегией (02.11.2026): STRATEGY=conversions
 * ставит оплату за конверсии (GOAL_ID, CPA_RUB) профилю с кликами, VARIANT
 * помечает копию — « · <VARIANT>» в имени кампании и «-<variant>» в
 * utm_campaign, чтобы в Метрике копия не смешивалась с оригиналом.
 */
export const VARIANT = (process.env.VARIANT ?? '').trim()
const baseProfile = PROFILES[process.env.CAMPAIGN_PROFILE ?? 'excel']
export const PROFILE = baseProfile && process.env.STRATEGY ? { ...baseProfile, strategy: process.env.STRATEGY } : baseProfile

const cfg = {
  token: process.env.DIRECT_TOKEN ?? '',
  siteUrl: (process.env.SITE_URL ?? '').replace(/\/+$/, ''),
  counterId: Number(process.env.METRIKA_ID ?? 0),
  goalId: Number(process.env.GOAL_ID ?? 0),
  cpaRub: Number(process.env.CPA_RUB ?? PROFILE?.cpaRub ?? 500),
  nightCpaRub: Number(process.env.NIGHT_CPA_RUB ?? (process.env.CPA_RUB ? Number(process.env.CPA_RUB) / 10 : PROFILE?.nightCpaRub ?? 50)),
  weeklyRub: Number(process.env.WEEKLY_RUB ?? PROFILE?.weeklyRub ?? 10000),
  goalValueRub: Number(process.env.GOAL_VALUE_RUB ?? PROFILE?.goalValueRub ?? 0),
}

/** Чего не хватает в окружении, чтобы запуск имел смысл. */
export function configProblems(config = cfg, willApply = apply) {
  const problems = []
  if (!PROFILE) problems.push(`CAMPAIGN_PROFILE: нет профиля «${process.env.CAMPAIGN_PROFILE}», есть ${Object.keys(PROFILES).join(', ')}`)
  if (!config.siteUrl.startsWith('https://')) problems.push('SITE_URL: нужен адрес лендинга с https')
  if (!config.counterId) problems.push('METRIKA_ID: нужен счётчик нового домена')
  if (!config.goalId && PROFILE?.strategy !== 'clicks') problems.push(`GOAL_ID: нужен id цели ${PROFILE?.goalName ?? 'профиля'}`)
  if (willApply && !config.token) problems.push('DIRECT_TOKEN: без токена создавать нечем')
  return problems
}

/**
 * Группы фраз профиля. У главной — ручные группы (hot, pain) и коммерческий срез
 * SEO-ядра. Если у профиля есть adsFile, группа получает свои объявления (`ads`).
 */
export function groupsFor(profile = PROFILE) {
  const groups = profile.keywordFiles.flatMap(file => JSON.parse(readFileSync(file, 'utf8')).groups)
  if (!profile.adsFile) return groups
  const adsByGroup = JSON.parse(readFileSync(profile.adsFile, 'utf8')).groups
  // «*» — общий набор для групп, у которых своего нет (мусорные ключи, #688).
  return groups.map(group => {
    const ads = adsByGroup[group.slug] ?? adsByGroup['*']
    return ads ? { ...group, ads } : group
  })
}

/** Ограничения Директа на длину полей текстового объявления. */
export const AD_LIMITS = { Title: 56, Title2: 30, Text: 81 }

/**
 * Title и Title2 вместе тоже ограничены: длиннее — Директ молча выбрасывает
 * Title2 (только предупреждение), и объявление уходит с одним заголовком.
 */
export const AD_TITLES_TOTAL = 56

/** Ссылка объявления с UTM; {ad_id}/{keyword} подставляет сам Директ.
 *  У группы с своей посадочной (issue #790) — свой путь и своя метка. */
export function href(campaignSlug, siteUrl = cfg.siteUrl, profile = PROFILE, group = undefined) {
  // utmMacros (ТЗ #1127): поиск b24_partner_search_{campaign_id}, сети
  // b24_partner_rsya_{campaign_id}; utm_content {gbid}_{ad_id}; utm_term —
  // {keyword} на поиске, {source} (площадка) в сетях. Площадка видна по слагу
  // кампании «<slug>-<place>-<shift>» — так ссылки собираются и у объявлений,
  // и у быстрых ссылок без смены сигнатуры.
  const network = campaignSlug.includes('-network-')
  const utm = profile.utmMacros
    ? [
        'utm_source=yandex',
        'utm_medium=cpc',
        `utm_campaign=b24_partner_${network ? 'rsya' : 'search'}_{campaign_id}`,
        'utm_content={gbid}_{ad_id}',
        `utm_term=${network ? '{source}' : '{keyword}'}`,
      ].join('&')
    : [
        'utm_source=yandex',
        'utm_medium=cpc',
        `utm_campaign=${group?.utm ?? campaignSlug}${VARIANT ? `-${VARIANT.toLowerCase()}` : ''}`,
        'utm_content={ad_id}',
        // В ссылках мини-курса utm_term не ставим (профиль mini-lp, флаг noUtmTerm).
        ...(profile.noUtmTerm ? [] : ['utm_term={keyword}']),
      ].join('&')
  // Путь с параметрами (#933: /reshenie.html?f=sklad) — UTM дописываются через &.
  const target = group?.path ?? profile.path
  return `${siteUrl}${target}${target.includes('?') ? '&' : '?'}${utm}`
}

/**
 * Больше трёх объявлений в группе Директ не держит: текстовые он теперь создаёт
 * комбинаторными, а их в группе максимум 3 (ошибка 7001, проверено 07.10.2026).
 */
export const ADS_PER_GROUP = 3

/**
 * Три объявления на группу. Тексты рассчитаны на человека, который искал совсем
 * другое и видит объявление боковым зрением, — отсюда короткие заголовки и
 * длина в пределах AD_LIMITS (за превышение Директ отбивает объявление).
 *
 * Если у группы свой набор объявлений длиннее трёх, каждая кампания берёт из
 * него свою тройку по номеру (campaignIndex — порядок campaignsFor): так
 * 12 объявлений группы расходятся по четырём кампаниям без повторов.
 */
export function adsFor(campaignSlug, siteUrl = cfg.siteUrl, profile = PROFILE, group = undefined, campaignIndex = 0) {
  const pool = group?.ads ?? profile.ads
  // Ротация по кампаниям — только когда объявлений больше трёх: у короткого
  // пула (bl#1127: два варианта на группу) сдвиг оставил бы сети один вариант.
  const start = pool.length > ADS_PER_GROUP ? (campaignIndex * ADS_PER_GROUP) % pool.length : 0
  return pool.slice(start, start + ADS_PER_GROUP).map(ad => ({ ...ad, Href: href(campaignSlug, siteUrl, profile, group) }))
}

/** Ограничения Директа на быстрые ссылки и уточнения. */
export const SITELINK_LIMITS = { Title: 30, Description: 60, TitlesTotal: 66 }
export const CALLOUT_LIMIT = 25

/** Быстрые ссылки — на якоря разделов, которые есть на странице без клика. */
export function sitelinksFor(campaignSlug, siteUrl = cfg.siteUrl, profile = PROFILE, group = undefined) {
  // «Что внутри шаблона» у каждой группы своё (insideNote, #806): общее описание
  // табеля у журнала и карточки СИЗ было бы неправдой.
  // path (#837) — ссылка на раздел другой страницы домена, а не посадочной группы.
  return profile.sitelinks.map(({ anchor, path: linkPath, ...link }) => ({
    ...link,
    ...(anchor === 'shablon' && group?.insideNote ? { Description: group.insideNote } : {}),
    // Без anchor (#933) — ссылка на саму страницу, без якоря.
    Href: `${href(campaignSlug, siteUrl, profile, linkPath ? { ...group, path: linkPath } : group)}${anchor ? `#${anchor}` : ''}`,
  }))
}

export const CALLOUTS = PROFILE?.callouts ?? []

/**
 * Минус-слова на всю кампанию. Прошлый запуск (714501622, сентябрь) собрал
 * 33 клика и ноль заявок, и шли они в основном с автотаргетинга по «эксель
 * скачать»: человек ищет файл, а не систему учёта. Список по категориям —
 * docs/marketing/excel-cpa-negatives.json (там же — что и почему НЕ минусуется).
 */
export function negativesFor(profile = PROFILE) {
  if (profile.noNegatives) return []
  // Свой файл минус-слов (issue #790): формат тот же, что у
  // excel-cpa-negatives.json, но список другой — категории в файле.
  if (profile.negativesFile) {
    const data = JSON.parse(readFileSync(profile.negativesFile, 'utf8'))
    return Object.values(data.categories).flat()
  }
  return loadNegatives().filter(word => !profile.allowedNegatives.includes(word))
}

export const CAMPAIGN_NEGATIVES = PROFILE ? negativesFor(PROFILE) : []

/** Автотаргетинг поиска: только запросы, прямо совпадающие с тем, что мы продаём. */
export const EXACT_ONLY = ['EXACT', 'ALTERNATIVE', 'COMPETITOR', 'BROADER', 'ACCESSORY']
  .map(Category => ({ Category, Value: Category === 'EXACT' ? 'YES' : 'NO' }))

/** Автотаргетинг по всем категориям — для профилей, которым нужен весь охват (#688). */
export const ALL_CATEGORIES = EXACT_ONLY.map(({ Category }) => ({ Category, Value: 'YES' }))

/**
 * То же в новой структуре AutotargetingSettings (02.11.2026, #837):
 * AutotargetingCategories Директ объявил устаревшим, и в нём нет ни «узких»
 * запросов (Narrow), ни запросов с брендами конкурентов — старое поле их не
 * выключало. Передавать оба поля сразу нельзя (ошибка валидации). Режим BRIEF
 * («по описанию») API на запись не принимает — только интерфейс.
 */
export function autotargetingSettings(categories) {
  const on = new Set(categories.filter(c => c.Value === 'YES').map(c => c.Category))
  const yn = flag => (flag ? 'YES' : 'NO')
  return {
    Categories: {
      Exact: yn(on.has('EXACT')),
      Narrow: yn(on.size > 1),
      Alternative: yn(on.has('ALTERNATIVE')),
      Accessory: yn(on.has('ACCESSORY')),
      Broader: yn(on.has('BROADER')),
    },
    BrandOptions: { WithoutBrands: 'YES', WithAdvertiserBrand: 'YES', WithCompetitorsBrand: yn(on.has('COMPETITOR')) },
  }
}

/**
 * Смены по московскому времени (решение владельца 29.09.2026): днём с 8:00 до
 * 21:00 конверсия стоит CPA_RUB, ночью — вдесятеро дешевле. Поэтому каждая
 * площадка разведена на две кампании с непересекающимся расписанием: одна
 * кампания не умеет платить за конверсию по-разному в разные часы.
 */
export const DAY_HOURS = { from: 8, to: 21 }

/** Строки расписания Директа: «день недели,ставка на час 0,…,час 23»; 100 — показ, 0 — нет.
 *  Часы и дни — из профиля (issue #790: tpl работает по будням 8:00–20:00).
 *  Строки идут на все семь дней: день, которого нет в расписании, Директ показывает
 *  круглые сутки, поэтому нерабочие дни передаются явными нулями. */
export function scheduleFor(shift, profile = PROFILE) {
  const { from, to } = profile.dayHours ?? DAY_HOURS
  const days = profile.days ?? [1, 2, 3, 4, 5, 6, 7]
  const hours = Array.from({ length: 24 }, (_, h) => {
    const isDay = h >= from && h < to
    return (shift === 'day') === isDay ? 100 : 0
  })
  const off = Array(24).fill(0)
  return [1, 2, 3, 4, 5, 6, 7].map(day => [day, ...(days.includes(day) ? hours : off)].join(','))
}

/** Стратегия оплаты за конверсии для одной площадки (поиск или сети). */
export function payForConversion(shift = 'day') {
  return {
    BiddingStrategyType: 'PAY_FOR_CONVERSION',
    PayForConversion: {
      Cpa: Math.round((shift === 'night' ? cfg.nightCpaRub : cfg.cpaRub) * MICRO),
      GoalId: cfg.goalId,
      WeeklySpendLimit: Math.round(cfg.weeklyRub * MICRO),
    },
  }
}

/**
 * Максимум кликов (с 09.10.2026 так работает весь кабинет, см.
 * direct-switch-to-clicks.mjs): недельный лимит и потолок цены клика.
 */
export function maximumClicks(where, profile = PROFILE, weeklyRub) {
  // Лимит: окружение сильнее профиля, профиль сильнее глобального дефолта.
  // До issue #790 профильный weeklyRub игнорировался — лимит профилей
  // put-adepta и tpl брался из модульного PROFILE (excel).
  const limit = weeklyRub
    ?? (process.env.WEEKLY_RUB ? Number(process.env.WEEKLY_RUB) : undefined)
    ?? profile.weeklyRub
    ?? cfg.weeklyRub
  return {
    BiddingStrategyType: 'WB_MAXIMUM_CLICKS',
    WbMaximumClicks: {
      WeeklySpendLimit: Math.round(limit * MICRO),
      BidCeiling: Math.round(profile.clickCeilingRub[where] * MICRO),
    },
  }
}

/** Стратегия площадки: у профиля с strategy: 'clicks' — клики, иначе конверсии. */
export function biddingFor(where, shift, profile = PROFILE) {
  return profile.strategy === 'clicks' ? maximumClicks(where, profile) : payForConversion(shift)
}

export function campaignPayload(name, slug, where, shift = 'day', profile = PROFILE) {
  const negatives = negativesFor(profile)
  return {
    Name: name,
    StartDate: new Date().toISOString().slice(0, 10),
    ...(negatives.length ? { NegativeKeywords: { Items: negatives } } : {}),
    TimeZone: 'Europe/Moscow',
    TimeTargeting: {
      Schedule: { Items: scheduleFor(shift, profile) },
      ConsiderWorkingWeekends: 'YES',
    },
    TextCampaign: {
      BiddingStrategy: {
        Search: where === 'search' ? biddingFor(where, shift, profile) : { BiddingStrategyType: 'SERVING_OFF' },
        Network: where === 'network' ? biddingFor(where, shift, profile) : { BiddingStrategyType: 'SERVING_OFF' },
      },
      CounterIds: { Items: [cfg.counterId] },
      // Ценность 0 Директ отбивает («от 0.3 до 300000000», #933); при оплате
      // за конверсии цель и так задана в стратегии — без ценности поле не шлём.
      ...(cfg.goalId && cfg.goalValueRub > 0 ? {
        PriorityGoals: {
          Items: [{ GoalId: cfg.goalId, Value: Math.round(cfg.goalValueRub * MICRO) }],
        },
      } : {}),
      Settings: [{ Option: 'ADD_METRICA_TAG', Value: 'YES' }],
    },
    _slug: slug,
    // На поиске автотаргетинг и привёл «эксель скачать» — там он сужен до
    // целевых запросов (EXACT_ONLY). В сетях — включён: см. «Сети отдельной кампанией».
    _autotargeting: where === 'network',
  }
}

/**
 * Четыре кампании профиля: поиск и сети × день и ночь. С campaignPerGroup —
 * по четыре на каждую группу фраз: в имени кампании роль из имени группы
 * (до двоеточия), в `_group` — slug группы, в `_index` — номер внутри четвёрки.
 */
/** Кампания группы: своё поле `campaign` (несколько групп в одной кампании, #1017) или slug. */
export const campaignKey = group => group.campaign ?? group.slug

export function campaignsFor(profile = PROFILE) {
  const where = { search: 'поиск', network: 'сети' }
  const shift = { day: 'день', night: 'ночь' }
  // Профиль может собрать не все четыре: tpl — только поиск и день (issue #790).
  const places = profile.places ?? Object.keys(where)
  const shifts = profile.shifts ?? Object.keys(shift)
  const four = (title, slug, extra = {}) => places.flatMap(w => shifts.map(sh =>
    ({ ...campaignPayload(`${title} ${where[w]} ${shift[sh]}${VARIANT ? ` · ${VARIANT}` : ''}`, `${slug}-${w}-${sh}`, w, sh, profile), ...extra })))
    .map((campaign, _index) => ({ ...campaign, _index }))
  if (!profile.campaignPerGroup) return four(profile.title, profile.slug)
  // keepNegatives (#806): общий минус «личный» резал «личная карточка сиз» —
  // группа перечисляет слова общего списка, которые ей не применять.
  // Поле `campaign` (#1017) собирает несколько групп в одну кампанию: имя, посадочная
  // и минус-слова — от первой группы, `_group` — ключ кампании (см. campaignKey).
  const firstOfCampaign = groupsFor(profile).filter((g, i, all) => all.findIndex(x => campaignKey(x) === campaignKey(g)) === i)
  return firstOfCampaign.flatMap(group =>
    four(`${profile.title} ${group.name.split(':')[0].toLowerCase()}`, `${profile.slug}-${campaignKey(group)}`, { _group: campaignKey(group) })
      .map(campaign => {
        const keep = group.keepNegatives ?? []
        const items = campaign.NegativeKeywords?.Items.filter(word => !keep.includes(word))
        if (!keep.length || !items) return campaign
        const { NegativeKeywords, ...rest } = campaign
        return items.length ? { ...rest, NegativeKeywords: { Items: items } } : rest
      }))
}

async function call(service, method, params) {
  const body = JSON.stringify({ method, params })
  if (!apply) {
    console.log(`\n— ${service}.${method}\n${body}`)
    // В сухом прогоне возвращаем правдоподобные идентификаторы, чтобы было
    // видно всю цепочку запросов, а не только первый.
    return { dryRun: true }
  }
  // «Сервис временно недоступен» (#933, #1017) Директ отдаёт пачками посреди создания
  // кампании; без повтора остаётся недособранная кампания. Запрос при этом иногда
  // всё же применён: 24.11.2026 повтор adgroups.add дал две пустые группы-дубля.
  // После --apply сверять кабинет (группы без фраз и объявлений — удалить).
  for (let attempt = 1; ; attempt++) {
    try {
      return await apiCall(service, method, params, cfg.token)
    } catch (error) {
      if (attempt >= 5 || !/временно недоступен/i.test(error.message)) throw error
      console.log(`  ${service}.${method}: Директ временно недоступен, повтор ${attempt} через ${attempt * 15} с`)
      await new Promise(resolve => setTimeout(resolve, attempt * 15000))
    }
  }
}

/** Из ответа Директа достаёт id, попутно показывая предупреждения. */
function idsOf(result, key) {
  const items = result?.[key] ?? []
  for (const item of items) {
    for (const warning of item.Warnings ?? []) console.warn('  предупреждение:', warning.Message)
    for (const error of item.Errors ?? []) console.error('  ошибка:', error.Message, error.Details ?? '')
  }
  return items.map(item => item.Id).filter(Boolean)
}

/**
 * Уточнения общие для аккаунта: те, что уже есть в кабинете, берём по тексту,
 * недостающие заводим. 18.10.2026 adextensions.add ответил «Нет прав» при
 * живом EDIT_CAMPAIGNS — тогда кампании создаются без уточнений, их можно
 * добавить в интерфейсе.
 */
/**
 * Картинка объявлений группы (#1017): `<imagesDir>/<group.image ?? кампания>.jpg`.
 * Без imagesDir у профиля или без файла — объявление уходит без картинки.
 */
export function imageFileFor(group, profile = PROFILE) {
  if (!profile.imagesDir || !group) return null
  const file = path.join(profile.imagesDir, `${group.image ?? campaignKey(group)}.jpg`)
  return existsSync(file) ? file : null
}

/**
 * Картинка конкретного объявления (bl#1127): поле `image` у объявления сильнее
 * картинки группы — так в одной группе РСЯ вариант A несёт один сюжет, вариант B
 * другой. Файл ищется в imagesDir профиля; отсутствующий файл — объявление
 * без картинки (картинка не блокирует создание).
 */
export function imageFileForAd(ad, group, profile = PROFILE) {
  if (ad?.image && profile?.imagesDir) {
    const file = path.join(profile.imagesDir, ad.image)
    return existsSync(file) ? file : null
  }
  return imageFileFor(group, profile)
}

/** Имя картинки в библиотеке Директа: файл и 8 знаков md5 — перерисованная картинка получит новое имя. */
export function imageNameFor(file) {
  return `${path.basename(file)}#${createHash('md5').update(readFileSync(file)).digest('hex').slice(0, 8)}`
}

/** Хеши картинок в библиотеке кабинета: что уже есть — берём, чего нет — грузим (adimages.add). */
async function imageHashesFor(files) {
  const hashByName = {}
  if (!files.length) return hashByName
  const names = Object.fromEntries(files.map(f => [imageNameFor(f), f]))
  if (!apply) {
    for (const name of Object.keys(names)) hashByName[name] = `<hash ${name}>`
    return hashByName
  }
  const existing = (await apiCall('adimages', 'get', { SelectionCriteria: {}, FieldNames: ['AdImageHash', 'Name'] }, cfg.token))?.AdImages ?? []
  for (const img of existing) if (names[img.Name]) hashByName[img.Name] = img.AdImageHash
  for (const [name, file] of Object.entries(names)) {
    if (hashByName[name]) continue
    const res = await call('adimages', 'add', { AdImages: [{ ImageData: readFileSync(file).toString('base64'), Name: name }] })
    const r = res?.AddResults?.[0]
    if (!r?.AdImageHash) throw new Error(`картинка ${name} не загружена: ${JSON.stringify(r?.Errors ?? res)}`)
    hashByName[name] = r.AdImageHash
    console.log(`картинка ${name} → ${r.AdImageHash}`)
  }
  return hashByName
}

async function calloutIdsFor(texts) {
  if (!apply) {
    await call('adextensions', 'add', { AdExtensions: texts.map(CalloutText => ({ Callout: { CalloutText } })) })
    return ['<id уточнений>']
  }
  const found = await apiCall('adextensions', 'get', {
    SelectionCriteria: { Types: ['CALLOUT'], States: ['ON'] },
    FieldNames: ['Id'],
    CalloutFieldNames: ['CalloutText'],
  }, cfg.token)
  const byText = new Map((found?.AdExtensions ?? []).map(ext => [ext.Callout?.CalloutText, ext.Id]))
  const missing = texts.filter(text => !byText.has(text))
  if (missing.length) {
    try {
      const added = await call('adextensions', 'add', { AdExtensions: missing.map(CalloutText => ({ Callout: { CalloutText } })) })
      idsOf(added, 'AddResults')
      ;(added?.AddResults ?? []).forEach((item, i) => item.Id && byText.set(missing[i], item.Id))
    } catch (error) {
      console.warn(`уточнения не созданы (${error.message}) — кампании пойдут без них`)
    }
  }
  return texts.map(text => byText.get(text)).filter(Boolean)
}

async function main() {
  const problems = configProblems()
  if (problems.length) {
    console.error('Не хватает настроек:\n  ' + problems.join('\n  '))
    process.exit(1)
  }

  console.log(apply ? 'Создаю кампании в боевом кабинете (всё остановленным).' : 'Сухой прогон: ничего не отправляю.')
  console.log(`Лендинг: ${cfg.siteUrl}${PROFILE.path} | счётчик: ${cfg.counterId} | цель: ${cfg.goalId}`)
  console.log(PROFILE.strategy === 'clicks'
    ? `Максимум кликов: потолок ${PROFILE.clickCeilingRub.search} ₽ на поиске, ${PROFILE.clickCeilingRub.network} ₽ в сетях | недельный лимит: ${cfg.weeklyRub} ₽ на кампанию`
    : `Цена конверсии: днём ${cfg.cpaRub} ₽, ночью ${cfg.nightCpaRub} ₽ | недельный лимит: ${cfg.weeklyRub} ₽ на кампанию`)

  const calloutIds = await calloutIdsFor(CALLOUTS)

  // Дублей по имени Директ не ловит: повторный --apply завёл бы вторые копии
  // со всеми фразами. Занятые имена пропускаем (#933).
  const taken = new Set()
  if (apply) {
    const existing = await apiCall('campaigns', 'get', { SelectionCriteria: {}, FieldNames: ['Name', 'State'] }, cfg.token)
    for (const c of existing?.Campaigns ?? []) if (c.State !== 'ARCHIVED') taken.add(c.Name)
  }

  const groups = groupsFor()
  // Картинки собираем и по группам, и по объявлениям (bl#1127: поле image у объявления).
  const imageFiles = [...new Set(groups.flatMap(g =>
    [...(g.ads ?? []).map(ad => imageFileForAd(ad, g)), imageFileFor(g)].filter(Boolean)))]
  const imageHash = await imageHashesFor(imageFiles)
  for (const campaign of campaignsFor()) {
    const { _slug: slug, _autotargeting: autotargeting, _group: onlyGroup, _index: campaignIndex, ...payload } = campaign
    if (process.env.CAMPAIGN_ONLY && !slug.includes(process.env.CAMPAIGN_ONLY)) continue
    console.log(`\n=== ${payload.Name} ===`)
    if (taken.has(payload.Name)) {
      console.log('уже есть в кабинете — пропускаю')
      continue
    }

    const added = await call('campaigns', 'add', { Campaigns: [payload] })
    const [campaignId] = apply ? idsOf(added, 'AddResults') : [`<id ${slug}>`]
    if (!campaignId) throw new Error('кампания не создана — см. ошибку выше')
    console.log(`кампания: ${campaignId}`)

    // Набор быстрых ссылок свой на кампанию: в ссылках её UTM. У профилей
    // с кампанией на группу группа известна — в ссылках её посадочная.
    const group = onlyGroup ? groups.find(g => campaignKey(g) === onlyGroup) : undefined
    const setAdded = await call('sitelinks', 'add', { SitelinksSets: [{ Sitelinks: sitelinksFor(slug, cfg.siteUrl, PROFILE, group) }] })
    const [sitelinkSetId] = apply ? idsOf(setAdded, 'AddResults') : [`<id ссылок ${slug}>`]
    if (!sitelinkSetId) throw new Error('быстрые ссылки не созданы — см. ошибку выше')

    // Группа с полем places (#1127) идёт только на свою площадку: тематика РСЯ
    // собрана отдельно от поисковых фраз.
    const where = slug.includes('-network-') ? 'network' : 'search'
    for (const group of groups.filter(g => (!onlyGroup || campaignKey(g) === onlyGroup) && (!g.places?.length || g.places.includes(where)))) {
      const groupPayload = {
        Name: `${group.name}`,
        CampaignId: campaignId,
        RegionIds: [REGION_RUSSIA],
        ...(group.minusWords.length ? { NegativeKeywords: { Items: group.minusWords } } : {}),
      }
      const groupAdded = await call('adgroups', 'add', { AdGroups: [groupPayload] })
      const [groupId] = apply ? idsOf(groupAdded, 'AddResults') : [`<id ${slug}-${group.slug}>`]
      if (!groupId) throw new Error(`группа ${group.name} не создана — см. ошибку выше`)
      console.log(`  группа ${group.name}: ${groupId} (${group.keywords.length} фраз)`)

      const keywordsAdded = await call('keywords', 'add', {
        Keywords: group.keywords.map(Keyword => ({ Keyword, AdGroupId: groupId })),
      })
      // Отказы Директ кладёт внутрь ответа при HTTP 200 — без разбора их не видно.
      if (apply) idsOf(keywordsAdded, 'AddResults')

      const adsAdded = await call('ads', 'add', {
        Ads: adsFor(slug, cfg.siteUrl, PROFILE, group, campaignIndex).map(ad => {
          // `image` — внутреннее поле объявления (bl#1127), Директу его не шлём.
          const { image: _adImage, ...textAd } = ad
          const imageFile = imageFileForAd(ad, group)
          const image = imageFile ? { AdImageHash: imageHash[imageNameFor(imageFile)] } : {}
          return {
            AdGroupId: groupId,
            TextAd: { ...textAd, ...image, SitelinkSetId: sitelinkSetId, ...(calloutIds.length ? { AdExtensionIds: calloutIds } : {}) },
          }
        }),
      })
      if (apply) idsOf(adsAdded, 'AddResults')
    }

    // ---autotargeting Директ заводит в каждой группе сам и удалить не даёт
    // (5005). Дальше площадки ведут себя по-разному (проверено 29.09.2026):
    // на поиске его нельзя и остановить (8305), можно только сузить до
    // целевых запросов; в сетевой кампании Директ, наоборот, сам его
    // останавливает, а по схеме он там нужен — включаем.
    const found = await call('keywords', 'get', {
      SelectionCriteria: { CampaignIds: [campaignId] },
      FieldNames: ['Id', 'Keyword'],
    })
    const autoIds = (found?.Keywords ?? []).filter(k => k.Keyword.startsWith('---autotargeting')).map(k => k.Id)
    if (autoIds.length && autotargeting) {
      idsOf(await call('keywords', 'resume', { SelectionCriteria: { Ids: autoIds } }), 'ResumeResults')
    } else if (autoIds.length) {
      idsOf(await call('keywords', 'update', {
        Keywords: autoIds.map(Id => ({ Id, AutotargetingSettings: autotargetingSettings(PROFILE.noNegatives ? ALL_CATEGORIES : EXACT_ONLY) })),
      }), 'UpdateResults')
    }
    console.log(`  автотаргетинг: ${autotargeting ? 'включён' : PROFILE.noNegatives ? 'все категории' : 'только целевые запросы'} (${apply ? autoIds.length : '…'} групп)`)

    if (apply) {
      // Кампания создаётся активной — останавливаем сразу, до того как
      // объявления пройдут модерацию.
      await call('campaigns', 'suspend', { SelectionCriteria: { Ids: [campaignId] } })
      console.log('  кампания остановлена')
    }
  }

  console.log(
    apply
      ? '\nГотово. Кампании остановлены, объявления — черновики: проверьте в интерфейсе и отправьте на модерацию сами.'
      : `\nСухой прогон закончен. Повторите с --apply, когда цель ${PROFILE.goalName} проверена на живой странице.`,
  )
}

// Запускаемся только как скрипт: тесты импортируют отсюда чистые функции.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error('\n' + error.message)
    process.exit(1)
  })
}
