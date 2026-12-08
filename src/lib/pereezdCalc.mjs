// Калькулятор «Переезд с Битрикс24» (crm#5944). Чистая арифметика без eval:
// общая для React-страницы, пререндера и теста. Цены Б24 — по bitrix24.ru/prices и
// bitrix24.ru/prices/cloud_subscription.php на 08.12.2026.

/** Скидка за оплату на год — и у Битрикс24 (обычная годовая), и у линейки «Переезд». */
export const YEAR_DISCOUNT = 0.2
/** Платный коннектор мессенджера в Б24 за один номер/канал, ₽/мес (оценка рынка, vc.ru/Wazzup, 2026). */
export const CONNECTOR_PRICE = 2000
/** Модуль «Мессенджеры» в Интеграме — один на все каналы, ₽/мес. */
export const MESSENGER_MODULE_PRICE = 990

/**
 * Тарифы Б24 и соответствующие тарифы «Переезд». market — подписка «BitrixGPT + Маркетплейс»
 * для тарифа по прайсу вендора, ₽/мес без акций (cloud_subscription.php, 08.12.2026).
 */
export const PLANS = [
  { id: 'basic', b24: 'Базовый', users: 5, b24Price: 2490, market: 1000, move: 'Старт', movePrice: 1650 },
  { id: 'standard', b24: 'Стандартный', users: 50, b24Price: 6990, market: 3000, move: 'Команда', movePrice: 4650 },
  { id: 'pro', b24: 'Профессиональный', users: 100, b24Price: 13990, market: 6000, move: 'Бизнес', movePrice: 9350 },
  { id: 'ent250', b24: 'Энтерпрайз 250', users: 250, b24Price: 33990, market: 13600, move: 'Корпорация', movePrice: 22650 },
  { id: 'ent500', b24: 'Энтерпрайз 500', users: 500, b24Price: 59990, market: 24000, move: 'Корпорация 500', movePrice: 39990 },
  { id: 'ent1000', b24: 'Энтерпрайз 1000', users: 1000, b24Price: 99990, market: 40000, move: 'Корпорация 1000', movePrice: 66990 },
]

export const planById = (id) => PLANS.find((p) => p.id === id) ?? PLANS[0]

/** Неотрицательное число из поля ввода (запятая как точка; мусор → 0). */
export function num(raw) {
  const x = Number(String(raw ?? '').replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(x) && x > 0 ? x : 0
}

/**
 * Сколько мессенджеров подключено: выбор, а не ввод. Максимум 7 — все каналы, что дают
 * коннекторы Маркетплейса Б24: WhatsApp, Telegram, MAX, Авито, ВКонтакте, Viber, Instagram.
 */
export const MESSENGER_CHOICES = [0, 1, 2, 3, 5, 7]
export const MESSENGER_CHANNELS = 'WhatsApp, Telegram, MAX, Авито, ВКонтакте, Viber, Instagram'

/**
 * Что Б24 продаёт подпиской, а в Интеграме входит в тариф: строки с нулём в колонке Интеграма.
 * Отдельно вендор продаёт только «BitrixGPT + Маркетплейс»; в неё входят ИИ, вайбкод и приложения.
 */
export const FREE_IN_INTEGRAM = [
  { id: 'ai', label: 'ИИ по вашим данным — вместо BitrixGPT' },
  { id: 'apps', label: 'Свои приложения — вместо Маркетплейса и вайбкода' },
]

/** Значения по умолчанию: подписка есть, мессенджеров нет. Клиент ничего не вводит, только выбирает. */
export function defaultInput(planId = 'standard') {
  return { plan: planById(planId).id, yearly: false, market: true, messengers: 0 }
}

/** Число мессенджеров из выбора; чужое значение → ближайшее меньшее допустимое. */
export function messengersOf(raw) {
  const n = Math.floor(num(raw))
  return [...MESSENGER_CHOICES].reverse().find((c) => c <= n) ?? 0
}

/**
 * Расчёт в ₽/мес. input: { plan, yearly, market, messengers }.
 *  - market — есть ли подписка «BitrixGPT + Маркетплейс»; цена — по тарифу из прайса вендора.
 *    Коннекторы мессенджеров работают только с ней, поэтому при messengers > 0 она считается всегда;
 *  - messengers — число каналов, каждый — платный коннектор по CONNECTOR_PRICE.
 * В Интеграме ИИ и свои приложения входят в тариф, мессенджеры — один модуль на все каналы.
 * Скидка за год — только на тариф. Возвращает обе колонки построчно, итоги, экономию и кратность.
 */
export function computePereezd(input) {
  const plan = planById(input.plan)
  const k = input.yearly ? 1 - YEAR_DISCOUNT : 1
  const messengers = messengersOf(input.messengers)
  const market = input.market === true || input.market === 'true' || messengers > 0

  const b24Rows = [
    { id: 'tariff', label: `Тариф «${plan.b24}»`, value: Math.round(plan.b24Price * k) },
    { id: 'market', label: 'Подписка «BitrixGPT + Маркетплейс»', value: market ? plan.market : 0 },
    { id: 'connectors', label: messengers > 0 ? `Коннекторы мессенджеров: ${messengers}` : 'Коннекторы мессенджеров', value: messengers * CONNECTOR_PRICE },
  ]
  const igRows = [
    { id: 'tariff', label: `Тариф «${plan.move}»`, value: Math.round(plan.movePrice * k) },
    ...FREE_IN_INTEGRAM.map((x) => ({ ...x, value: 0 })),
    { id: 'connectors', label: messengers > 0 ? 'Модуль «Мессенджеры» (все каналы)' : 'Модуль «Мессенджеры»', value: messengers > 0 ? MESSENGER_MODULE_PRICE : 0 },
  ]
  const sum = (rows) => rows.reduce((a, r) => a + r.value, 0)
  const b24Total = sum(b24Rows)
  const igTotal = sum(igRows)
  const saveMonth = b24Total - igTotal
  return {
    plan, market, messengers, b24Rows, igRows, b24Total, igTotal,
    saveMonth, saveYear: saveMonth * 12, save3y: saveMonth * 36,
    times: igTotal > 0 ? b24Total / igTotal : null,
    // голый тариф к тарифу — без Маркета и коннекторов
    tariffOnlyTimes: plan.movePrice > 0 ? plan.b24Price / plan.movePrice : null,
  }
}

/** «4 020 000 ₽», разряды неразрывным пробелом. */
export function formatRub(x) {
  const r = Math.round(x)
  return (r < 0 ? '−' : '') + Math.abs(r).toLocaleString('ru-RU').replace(/[\s\u00a0\u202f]/g, '\u00a0') + '\u00a0₽'
}

/** «в 2,1 раза дешевле» / «дороже» — честная подпись по кратности. */
export function timesLabel(times) {
  if (times == null) return ''
  if (times <= 1.05) return 'по этим данным экономии нет'
  const t = times.toLocaleString('ru-RU', { maximumFractionDigits: 1 })
  return `в ${t} раза дешевле`
}

/** Короткое резюме для комментария заявки. */
export function summaryText(input, r) {
  return [
    'Расчёт со страницы «Переезд с Битрикс24»:',
    `тариф Б24: ${r.plan.b24} (${r.plan.users} польз.), оплата ${input.yearly ? 'за год' : 'помесячно'};`,
    `подписка «BitrixGPT + Маркетплейс»: ${r.market ? 'есть' : 'нет'}; мессенджеров: ${r.messengers}.`,
    `Сейчас: ${formatRub(r.b24Total)}/мес. В Интеграме («${r.plan.move}»): ${formatRub(r.igTotal)}/мес.`,
    `Экономия: ${formatRub(r.saveMonth)}/мес, ${formatRub(r.saveYear)}/год, ${formatRub(r.save3y)} за 3 года.`,
  ].join('\n')
}
