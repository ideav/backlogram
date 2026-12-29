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
export const BLOG_POSTS_AS_OF = '2026-12-25'

export const SLIDER_LIMIT = 9

export const BLOG_POSTS = [
  {
    slug: 'zachem-uchit-klerka-vaybkodingu',
    url: 'https://ideav.ru/blog/posts/zachem-uchit-klerka-vaybkodingu/',
    title: 'Зачем учить клерка вайбкодингу за 75 000 рублей?',
    description: 'Что сможет сделать сотрудник после курса, если на работе у него нет доступа к нейросетям? И как автоматизировать рутину, если он не собирается писать код?',
    date: '2026-12-25',
    dateLabel: '25 декабря 2026',
    category: 'Обучение',
    image: 'https://ideav.ru/blog/uploads/og/zachem-uchit-klerka-vaybkodingu.jpg',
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
  {
    slug: 'prilozhenie-mechty-obrazec-iz-kataloga-i-galochki',
    url: 'https://ideav.ru/blog/posts/prilozhenie-mechty-obrazec-iz-kataloga-i-galochki/',
    title: 'Приложение мечты: образец из каталога и галочки в анкете',
    description: 'Выбираете образец в каталоге Интеграма, отмечаете галочками, что взять и что изменить, подтверждаете почту — через 45 минут у вас своё приложение.',
    date: '2026-12-18',
    dateLabel: '18 декабря 2026',
    category: 'Обучение',
    image: 'https://ideav.ru/blog/uploads/app-mechty-cover.png',
  },
  {
    slug: 'ii-agent-sobral-finansovogo-pomoshchnika-za-2-chasa',
    url: 'https://ideav.ru/blog/posts/ii-agent-sobral-finansovogo-pomoshchnika-za-2-chasa/',
    title: 'ИИ-агент собрал финансового помощника за 2 часа: сайт, Telegram-бот и PDF-план',
    description: 'Голосовой тикет на десять строк — и через два часа живой сервис для тех, кто запутался в кредитах: дерево вопросов, расчёт по правилам ЦБ, план в PDF, Telegram-бот. Показываем промпт, хронологию и отдаём материалы для скачивания.',
    date: '2026-12-12',
    dateLabel: '12 декабря 2026',
    category: 'Проекты',
    image: 'https://ideav.ru/blog/uploads/finansovyj-pomoshchnik-cover.png',
  },
  {
    slug: 'startapy-prihodyat-umirat',
    url: 'https://ideav.ru/blog/posts/startapy-prihodyat-umirat/',
    title: 'Стартапы приходят к нам умирать (и это лучшее, что с ними случается)',
    description: 'Делаем рабочие веб-приложения по чужим идеям за 10–20 минут. Годами смотрим, что бывает с идеями дальше: почему стартапы умирают и какие проекты выживают.',
    date: '2026-12-05',
    dateLabel: '5 декабря 2026',
    category: 'Правила предпринимателя в IT',
    image: 'https://ideav.ru/blog/uploads/startapy-prihodyat-umirat-cover.png',
  },
  {
    slug: 'uchet-sklada-v-google-tablicah',
    url: 'https://ideav.ru/blog/posts/uchet-sklada-v-google-tablicah/',
    title: 'Учёт склада в Google Таблицах: шаблон, ограничения и переход',
    description: 'Как собрать складской учёт в Google Таблицах из трёх листов и формулы СУММЕСЛИМН, где такой учёт начинает врать и как перенести его в базу с проведением документов.',
    date: '2026-11-25',
    dateLabel: '25 ноября 2026',
    category: 'Обучение',
    image: 'https://ideav.ru/blog/uploads/uchet-sklada-google-cover.png',
  },
  {
    slug: 'nejroset-sobiraet-bazu-dannyh-po-opisaniyu',
    url: 'https://ideav.ru/blog/posts/nejroset-sobiraet-bazu-dannyh-po-opisaniyu/',
    title: 'Нейросеть собирает базу данных по описанию: Lovable, Base44 и вариант на русском',
    description: 'Как Lovable и Base44 собирают базу данных по описанию, что остаётся за кадром для российской компании и чем отличается ИИ-агент Интеграма, который строит базу из ваших таблиц.',
    date: '2026-11-21',
    dateLabel: '21 ноября 2026',
    category: 'Технологии',
    image: 'https://ideav.ru/blog/uploads/nejroset-baza-po-opisaniyu-cover.png',
  },
  {
    slug: 'crm-v-excel-kogda-pora-perehodit',
    url: 'https://ideav.ru/blog/posts/crm-v-excel-kogda-pora-perehodit/',
    title: 'CRM в Excel: когда хватит, а когда пора переходить',
    description: 'CRM в Excel для b2b-услуг, стройки и салона: когда таблицы хватает, 8 признаков, что пора уходить, и чем отличается коробочная CRM от своей базы из той же таблицы.',
    date: '2026-11-17',
    dateLabel: '17 ноября 2026',
    category: 'Обучение',
    image: 'https://ideav.ru/blog/uploads/crm-v-excel-cover.png',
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
