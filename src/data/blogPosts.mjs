// Сгенерировано скриптом scripts/generate-blog-posts.mjs — руками не править.
// Источник: blog-v2/src/content/posts/*.md. Обновить: npm run blog-posts.
//
// Свежие статьи блога для слайдера на главной (issue #512). Блог — отдельная
// Astro-сборка на ideav.ru/blog, поэтому список «запекается» в данные на этапе
// сборки: файл импортируют и React (src/components/BlogSlider.tsx), и Node-скрипт
// пререндера главной (scripts/prerender-landing.mjs). Типы — src/data/blogPosts.d.ts.
//
// Статьи с датой позже дня сборки лежат здесь заранее, а показывает их
// visibleBlogPosts() — с наступлением их дня по Москве (issue #726).

export const BLOG_URL = 'https://ideav.ru/blog'

/** День сборки: список собран «на него» (tests/issue-512-blog-slider.test.mjs). */
export const BLOG_POSTS_AS_OF = '2026-12-30'

export const SLIDER_LIMIT = 9

export const BLOG_POSTS = [
  {
    slug: 'kak-sokratit-rashody-na-bitrix24',
    url: 'https://ideav.ru/blog/posts/kak-sokratit-rashody-na-bitrix24/',
    title: 'Как сократить расходы на Битрикс24 и собрать CRM под свои процессы',
    description: 'Как проверить подписки и доработки перед продлением Битрикс24, сравнить расходы за год и испытать нужный сценарий в демо Интеграма.',
    date: '2026-12-30',
    dateLabel: '30 декабря 2026',
    category: 'Обучение',
    image: 'https://ideav.ru/blog/uploads/og/bitrix24-rashody-cover.jpg',
  },
  {
    slug: 'vtoraya-ocenka-razrabotki',
    url: 'https://ideav.ru/blog/posts/vtoraya-ocenka-razrabotki/',
    title: 'Как получить вторую оценку стоимости разработки',
    description: 'Что отправить двум подрядчикам, как сравнить сметы на одном заказе и проверить, какую часть дорогого проекта можно запустить первой.',
    date: '2026-12-29',
    dateLabel: '29 декабря 2026',
    category: 'Обучение',
    image: 'https://ideav.ru/blog/uploads/og/vtoraya-ocenka-razrabotki.jpg',
  },
  {
    slug: 'pereplata-v-zakupkah',
    url: 'https://ideav.ru/blog/posts/pereplata-v-zakupkah/',
    title: 'Как найти переплату в закупках по прайсам поставщиков',
    description: 'Сравниваем цену одной и той же партии с учётом упаковки, доставки и минимального заказа. Пример для закупки тысячи крепёжных деталей.',
    date: '2026-12-28',
    dateLabel: '28 декабря 2026',
    category: 'Обучение',
    image: 'https://ideav.ru/blog/uploads/og/pereplata-v-zakupkah.jpg',
  },
  {
    slug: 'kak-zametit-ubytok-po-zakazu',
    url: 'https://ideav.ru/blog/posts/kak-zametit-ubytok-po-zakazu/',
    title: 'Как заметить убыточный заказ до отгрузки',
    description: 'Как свести расходы по заказу, учесть принятые обязательства и заранее увидеть, сколько можно потратить на завершение работы.',
    date: '2026-12-27',
    dateLabel: '27 декабря 2026',
    category: 'Обучение',
    image: 'https://ideav.ru/blog/uploads/og/kak-zametit-ubytok-po-zakazu.jpg',
  },
  {
    slug: 'skidka-na-proizvodstvennyj-zakaz',
    url: 'https://ideav.ru/blog/posts/skidka-na-proizvodstvennyj-zakaz/',
    title: 'Как рассчитать максимальную скидку на заказ в цехе',
    description: 'Расчёт нижней границы цены партии с учётом отходов, переналадки и загрузки станка. Почему иногда выгоднее предложить другой срок.',
    date: '2026-12-26',
    dateLabel: '26 декабря 2026',
    category: 'Обучение',
    image: 'https://ideav.ru/blog/uploads/og/skidka-na-proizvodstvennyj-zakaz.jpg',
  },
  {
    slug: 'zachem-uchit-klerka-vaybkodingu',
    url: 'https://ideav.ru/blog/posts/zachem-uchit-klerka-vaybkodingu/',
    title: 'Нужен ли офисному сотруднику курс вайбкодинга за 75 000 рублей?',
    description: 'Что сможет сделать сотрудник после курса, если на работе у него нет доступа к нейросетям? И как автоматизировать рутину, если он не собирается писать код?',
    date: '2026-12-25',
    dateLabel: '25 декабря 2026',
    category: 'Обучение',
    image: 'https://ideav.ru/blog/uploads/og/zachem-uchit-klerka-vaybkodingu.jpg',
  },
  {
    slug: 'bolshe-zayavok-bez-najma',
    url: 'https://ideav.ru/blog/posts/bolshe-zayavok-bez-najma/',
    title: 'Как обработать больше заявок без расширения отдела продаж',
    description: 'Сколько заявок успеет разобрать отдел, если автоматизировать подбор товаров и подготовку предложений. Расчёт с учётом сложных строк.',
    date: '2026-12-24',
    dateLabel: '24 декабря 2026',
    category: 'Обучение',
    image: 'https://ideav.ru/blog/uploads/og/bolshe-zayavok-bez-najma.jpg',
  },
  {
    slug: 'tehplan-kvartiry',
    url: 'https://ideav.ru/blog/posts/tehplan-kvartiry/',
    title: 'Техплан квартиры после перепланировки: от задания инженера до ZIP',
    description: 'Как совместить этаж из выписки ЕГРН с новой планировкой квартиры, проверить размеры и собрать XML, JPG и PDF в один архив. Показываем на учебном примере.',
    date: '2026-12-23',
    dateLabel: '23 декабря 2026',
    category: 'Кейсы',
    image: 'https://ideav.ru/blog/uploads/techplan/plan14.png',
  },
  {
    slug: 'pochemu-rastet-summa-zayavok',
    url: 'https://ideav.ru/blog/posts/pochemu-rastet-summa-zayavok/',
    title: 'Откуда в годовом отчёте взялись лишние полмиллиона',
    description: 'Было заявок на миллион. Добавили в отчёт колонку «Заключено договоров» — заявок стало на полтора. Разбираем на трёх строках, куда смотреть и как поправить расчёт в Интеграме.',
    date: '2026-12-22',
    dateLabel: '22 декабря 2026',
    category: 'Обучение',
    image: 'https://ideav.ru/blog/uploads/og/lishnie-polmilliona.jpg',
  },
]

/** Сегодня по Москве, YYYY-MM-DD — как moscowDay() в blog-v2/src/lib/published.mjs. */
function moscowDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** Статьи, вышедшие к дню `today`, — то, что видит посетитель. */
export function visibleBlogPosts(today = moscowDay()) {
  return BLOG_POSTS.filter((post) => post.date <= today).slice(0, SLIDER_LIMIT)
}
