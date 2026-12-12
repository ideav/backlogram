import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { movedAnchorTarget } from '../lib/movedAnchor'
import AdLanding, { HOME_LANDING_SLUG } from './AdLanding'

/**
 * #1157: главная — лендинг «Автоматизация по вашим правилам» (src/pages/AdLanding.tsx
 * в режиме home) с выбором «Excel / автоматизация» под hero.
 *
 * #827: главная — только общее (выбор раздела, коротко о платформе, клиенты,
 * форма, FAQ, блог). Содержательные блоки переехали на страницы разделов, а
 * их прежние якоря главной продолжают работать: ссылки `/#cases`, `/#pricing`
 * и т. п. живут в рекламе, статьях блога и чужих закладках, поэтому такой
 * якорь переадресуется на тот же блок в разделе.
 */
export const MOVED_ANCHORS: Record<string, string> = {
  'excel-promo': '/zamena-excel.html',
  problem: '/avtomatizaciya-biznesa.html#problem',
  'for-whom': '/avtomatizaciya-biznesa.html#cases',
  // crm#5954: #pilot и #team сняты — схема работы теперь в #problem.
  process: '/avtomatizaciya-biznesa.html#problem',
  analysts: '/zamena-excel.html#no-code',
  // crm#5954: #ai и #integration слиты в блок «Технологии, интеграции и безопасность».
  ai: '/avtomatizaciya-biznesa.html#integration',
  integration: '/avtomatizaciya-biznesa.html#integration',
  cases: '/avtomatizaciya-biznesa.html#cases',
  'project-types': '/avtomatizaciya-biznesa.html#project-types',
  solutions: '/zamena-excel.html#solutions',
  pricing: '/avtomatizaciya-biznesa.html#pricing',
  team: '/avtomatizaciya-biznesa.html#problem',
  try: '/razrabotchikam.html#start',
  'cloud-tariffs': '/zamena-excel.html#pricing',
  // #1157: блок «Коротко о платформе» ушёл с главной вместе с прежним макетом.
  technology: '/avtomatizaciya-biznesa.html#integration',
}

export default function Home() {
  const { hash, search } = useLocation()
  const navigate = useNavigate()

  React.useEffect(() => {
    const target = MOVED_ANCHORS[hash.slice(1)]
    if (target) navigate(movedAnchorTarget(target, search), { replace: true })
  }, [hash, search, navigate])

  return <AdLanding slug={HOME_LANDING_SLUG} home />
}
