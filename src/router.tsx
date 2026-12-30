import { lazy } from 'react'
import { createBrowserRouter } from 'react-router-dom'
import Home from './pages/Home'
// #1157: шаблон рекламных лендингов — он же главная (Home), поэтому в основном бандле.
import AdLanding from './pages/AdLanding'
import { USE_CASES } from './data/usecases'
import { LOSS_LANDINGS } from './data/lossLandings'
import { AD_LANDINGS } from './data/adLandings'
import { AI_PAGES } from './data/aiPages'
import { SITE_SECTIONS } from './data/siteSections'
import App from './App'

// Главная и layout грузятся сразу (самый частый вход). Остальные страницы —
// по требованию (code-splitting), чтобы начальный бандл не тянул код всех
// разделов и первый экран открывался быстрее (issue #451).
const PereezdBitrix24 = lazy(() => import('./pages/PereezdBitrix24'))
const NotFound = lazy(() => import('./pages/NotFound'))
const Success = lazy(() => import('./pages/Success'))
const Fail = lazy(() => import('./pages/Fail'))
const ExcelToApp = lazy(() => import('./pages/ExcelToApp'))
const AgentPlatforms = lazy(() => import('./pages/AgentPlatforms'))
const CatalogMatching = lazy(() => import('./pages/CatalogMatching'))
const ExcelConstructor = lazy(() => import('./pages/ExcelConstructor'))
const InformationSystem = lazy(() => import('./pages/InformationSystem'))
const BitrixAmoComparison = lazy(() => import('./pages/BitrixAmoComparison'))
const Tokens = lazy(() => import('./pages/Tokens'))
// #605: опросник «квинтеты / обычные таблицы / комбинация» из меморандума.
const KvintetyIliTablicy = lazy(() => import('./pages/KvintetyIliTablicy'))
// #745: квиз «оценка проекта за 2 минуты» с заготовки ideav.ru/victor/.
const Quiz = lazy(() => import('./pages/Quiz'))
// #765: «Путь адепта Интеграм» — два проекта, пять шагов и заявка в разработчики.
const AdeptPath = lazy(() => import('./pages/AdeptPath'))
const ErpSistema = lazy(() => import('./pages/ErpSistema'))
const Partners = lazy(() => import('./pages/Partners'))
// ideav/crm#5247: описание API ядра с примерами curl.
const ApiDocs = lazy(() => import('./pages/ApiDocs'))
// python2node#866: триггеры кнопок — событие записи запускает действие.
const TriggerDocs = lazy(() => import('./pages/TriggerDocs'))
// ideav/crm#5260: запрос как хранимая процедура — защищённые изменения данных.
const ProcDocs = lazy(() => import('./pages/ProcDocs'))
// backlogram#802: запросы — движок отчётов: адрес, форматы, параметры.
const QueryDocs = lazy(() => import('./pages/QueryDocs'))
const HelpCenter = lazy(() => import('./pages/HelpCenter'))
const Glossary = lazy(() => import('./pages/Glossary'))
const HelpSection = lazy(() => import('./pages/HelpSection'))
// backlogram#798: шаблонизатор — HTML рабочих мест и вставка данных.
const TemplaterDocs = lazy(() => import('./pages/TemplaterDocs'))
const DbTemplates = lazy(() => import('./pages/DbTemplates'))
// #553: персональная страница с контактами (требование поддержки Хабра к профилю).
const AlexeySemenov = lazy(() => import('./pages/AlexeySemenov'))
const AdImages = lazy(() => import('./pages/AdImages'))
const KnowledgeBase = lazy(() => import('./pages/KnowledgeBase'))
const KnowledgeBaseArticle = lazy(() => import('./pages/KnowledgeBaseArticle'))
const UseCaseLanding = lazy(() => import('./pages/UseCaseLanding'))
const UseCaseHub = lazy(() => import('./pages/UseCaseHub'))
const LossLanding = lazy(() => import('./pages/LossLanding'))
const Shop = lazy(() => import('./pages/Shop'))
const StartupMvp = lazy(() => import('./pages/StartupMvp'))
const FocusLanding = lazy(() => import('./pages/FocusLanding'))
const Privacy = lazy(() => import('./pages/Privacy'))
const Terms = lazy(() => import('./pages/Terms'))
// ideav/courses#3: оферты партнёра и адепта, описание взаимодействия.
const PartnerDoc = lazy(() => import('./pages/PartnerDoc'))
// #578: каталог услуг с ценами — коммерческие сигналы для рейтинга в Яндексе.
const Services = lazy(() => import('./pages/Services'))
// #642: кластер «автоматизация бизнеса с ИИ» — шесть страниц из src/data/aiPages.mjs.
const AiLanding = lazy(() => import('./pages/AiLanding'))
// #823: три основных раздела сайта — из src/data/siteSections.mjs.
const SiteSection = lazy(() => import('./pages/SiteSection'))

export const router = createBrowserRouter([
  {
    path: '/',
    element: <App />,
    children: [
      {
        index: true,
        element: <Home />,
      },
      {
        path: 'success.html',
        element: <Success />,
      },
      {
        path: 'fail.html',
        element: <Fail />,
      },
      {
        path: 'excel-to-app.html',
        element: <ExcelToApp />,
      },
      {
        path: 'agent-platforms.html',
        element: <AgentPlatforms />,
      },
      {
        path: 'agent-platforms',
        element: <AgentPlatforms />,
      },
      {
        path: 'catalog-matching.html',
        element: <CatalogMatching />,
      },
      {
        path: 'catalog-matching',
        element: <CatalogMatching />,
      },
      {
        path: 'konstruktor-prilozhenij.html',
        element: <ExcelConstructor />,
      },
      {
        path: 'konstruktor-prilozhenij',
        element: <ExcelConstructor />,
      },
      {
        path: 'informatsionnaya-sistema.html',
        element: <InformationSystem />,
      },
      {
        path: 'informatsionnaya-sistema',
        element: <InformationSystem />,
      },
      {
        path: 'pereezd-s-bitrix24.html',
        element: <PereezdBitrix24 />,
      },
      {
        path: 'pereezd-s-bitrix24',
        element: <PereezdBitrix24 />,
      },
      {
        path: 'sravnenie-s-bitrix-amocrm.html',
        element: <BitrixAmoComparison />,
      },
      {
        path: 'sravnenie-s-bitrix-amocrm',
        element: <BitrixAmoComparison />,
      },
      {
        path: 'tokens.html',
        element: <Tokens />,
      },
      {
        path: 'kvintety-ili-tablicy.html',
        element: <KvintetyIliTablicy />,
      },
      {
        path: 'kvintety-ili-tablicy',
        element: <KvintetyIliTablicy />,
      },
      // #745: квиз «оценка проекта за 2 минуты», перенесён с ideav.ru/victor/.
      {
        path: 'quiz.html',
        element: <Quiz />,
      },
      {
        path: 'quiz',
        element: <Quiz />,
      },
      {
        path: 'put-adepta.html',
        element: <AdeptPath />,
      },
      {
        path: 'put-adepta',
        element: <AdeptPath />,
      },
      // #817: рекламный раздел «ERP со 100% кастомизацией», в меню не выводится.
      {
        path: 'erp-sistema.html',
        element: <ErpSistema />,
      },
      {
        path: 'erp-sistema',
        element: <ErpSistema />,
      },
      // #843: «Партнёрам» переехала с integram.io/partners.html.
      {
        path: 'integratoram-bitrix24.html',
        element: <Partners key="bitrix24" bitrix />,
      },
      {
        path: 'partners.html',
        element: <Partners />,
      },
      {
        path: 'partners',
        element: <Partners />,
      },
      {
        path: 'alexey-semenov.html',
        element: <AlexeySemenov />,
      },
      {
        path: 'ad-images.html',
        element: <AdImages />,
      },
      {
        path: 'knowledge-base.html',
        element: <KnowledgeBase />,
      },
      {
        path: 'knowledge-base',
        element: <KnowledgeBase />,
      },
      {
        path: 'knowledge-base/:slug',
        element: <KnowledgeBaseArticle />,
      },
      // Политика обработки персональных данных (issue #542). Ссылка из галочки
      // согласия под формами ведёт на /privacy.html; безрасширенный /privacy
      // 301-редиректится на него правилом в public/.htaccess — маршрут здесь
      // оставлен, чтобы переход внутри SPA работал в обоих написаниях.
      {
        path: 'privacy.html',
        element: <Privacy />,
      },
      {
        path: 'privacy',
        element: <Privacy />,
      },
      // issue #1173: согласие на обработку ПДн — отдельный документ (156-ФЗ),
      // на него ведут галочки форм. /soglasie 301-ится на .html в .htaccess.
      { path: 'soglasie.html', element: <Privacy doc="consent" /> },
      { path: 'soglasie', element: <Privacy doc="consent" /> },
      // ideav/courses#3: документы партнёрской программы (текст — src/data/partner-docs.mjs).
      { path: 'partner-offer.html', element: <PartnerDoc doc="partner-offer" /> },
      { path: 'adept-offer.html', element: <PartnerDoc doc="adept-offer" /> },
      { path: 'partner-adept.html', element: <PartnerDoc doc="partner-adept" /> },
      { path: 'partner-deploy.html', element: <PartnerDoc doc="partner-deploy" /> },
      // Соглашение об использовании сервиса. Раньше страница лежала статикой в
      // public/ (копия integram.io/terms.html в вёрстке старого сайта) — теперь
      // её собирает сам сайт; URL /terms.html сохранён, он в индексе.
      // ideav/crm#5247: описание API — раньше футер вёл на integram.io/api.html.
      {
        path: 'api.html',
        element: <ApiDocs />,
      },
      {
        path: 'api',
        element: <ApiDocs />,
      },
      // python2node#866: триггеры кнопок — продолжение справочника API.
      {
        path: 'triggers.html',
        element: <TriggerDocs />,
      },
      {
        path: 'triggers',
        element: <TriggerDocs />,
      },
      // ideav/crm#5260: запрос как хранимая процедура — продолжение справочника API.
      {
        path: 'stored-procedures.html',
        element: <ProcDocs />,
      },
      {
        path: 'stored-procedures',
        element: <ProcDocs />,
      },
      // backlogram#946 (эпик ideav/crm#5603): сайт помощи — консультант и все приёмы по шагам.
      {
        path: 'help.html',
        element: <HelpCenter />,
      },
      {
        path: 'help',
        element: <HelpCenter />,
      },
      // backlogram#1032: словарь терминов со всех страниц сайта и каталога решений.
      {
        path: 'slovar-terminov.html',
        element: <Glossary />,
      },
      {
        path: 'slovar-terminov',
        element: <Glossary />,
      },
      // backlogram#961: страницы разделов помощи /help/<id>.html.
      {
        path: 'help/:section',
        element: <HelpSection />,
      },
      // backlogram#802: запросы — движок отчётов: адрес, форматы, параметры.
      {
        path: 'queries.html',
        element: <QueryDocs />,
      },
      {
        path: 'queries',
        element: <QueryDocs />,
      },
      // backlogram#798: шаблонизатор — продолжение раздела «Файлы» справочника API.
      {
        path: 'templater.html',
        element: <TemplaterDocs />,
      },
      {
        path: 'templater',
        element: <TemplaterDocs />,
      },
      // ideav/crm#5364: каталог шаблонов баз (не /templates: путь занят папкой движка).
      {
        path: 'shablony-reshenij.html',
        element: <DbTemplates />,
      },
      {
        path: 'shablony-reshenij',
        element: <DbTemplates />,
      },
      {
        path: 'terms.html',
        element: <Terms />,
      },
      {
        path: 'terms',
        element: <Terms />,
      },
      // Каталог услуг с ценами (issue #578) — сигналы «сайта услуг» для Яндекса.
      {
        path: 'uslugi.html',
        element: <Services />,
      },
      {
        path: 'uslugi',
        element: <Services />,
      },
      // Хаб тематических решений (issue #431)
      {
        path: 'resheniya.html',
        element: <UseCaseHub />,
      },
      {
        path: 'resheniya',
        element: <UseCaseHub />,
      },
      // 11 тематических лендингов «замена Excel по задаче» — генерируются из
      // src/data/usecases.mjs (тот же источник, что у пререндера).
      ...USE_CASES.flatMap((u) => [
        { path: `${u.slug}.html`, element: <UseCaseLanding slug={u.slug} /> },
        { path: u.slug, element: <UseCaseLanding slug={u.slug} /> },
      ]),
      { path: 'internet-magazin.html', element: <Shop /> },
      { path: 'mvp.html', element: <StartupMvp /> },
      { path: 'mvp', element: <StartupMvp /> },
      // Один шаблон посадочной для Директа с подменой заголовка (python2node#1233).
      { path: 'reshenie.html', element: <FocusLanding /> },
      { path: 'reshenie', element: <FocusLanding /> },
      // Рекламные лендинги «Автоматизация по вашим правилам», варианты для A/B (backlogram#1062).
      ...AD_LANDINGS.flatMap((l) => [
        { path: `${l.slug}.html`, element: <AdLanding slug={l.slug} /> },
        { path: l.slug, element: <AdLanding slug={l.slug} /> },
      ]),
      // Посадочные с калькулятором потерь + служебная /cost-of-inaction (python2node#1203).
      ...LOSS_LANDINGS.flatMap((p) => [
        { path: `${p.slug}.html`, element: <LossLanding slug={p.slug} /> },
        { path: p.slug, element: <LossLanding slug={p.slug} /> },
      ]),
      // Три основных раздела сайта (issue #823): «заменить Excel»,
      // «автоматизация бизнеса», «разработчикам» — реклама ведёт сразу сюда.
      ...SITE_SECTIONS.flatMap((s) => [
        { path: `${s.slug}.html`, element: <SiteSection slug={s.slug} /> },
        { path: s.slug, element: <SiteSection slug={s.slug} /> },
      ]),
      // Кластер «автоматизация бизнеса с ИИ» (issue #642) — из src/data/aiPages.mjs,
      // того же источника, что у scripts/prerender-ai-pages.mjs.
      ...AI_PAGES.flatMap((p) => [
        { path: `${p.slug}.html`, element: <AiLanding slug={p.slug} /> },
        { path: p.slug, element: <AiLanding slug={p.slug} /> },
      ]),
      {
        path: '*',
        element: <NotFound />,
      },
    ],
  },
])
