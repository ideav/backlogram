import React from 'react'
import BlogLinks from '../components/BlogLinks'
import { motion } from 'framer-motion'
import { reachGoal } from '../lib/metrika'
import {
  FileSpreadsheet,
  UploadCloud,
  ArrowRight,
  CheckCircle2,
  Clock,
  Sparkles,
  ShieldCheck,
  Send,
  Trash2,
  Mail,
  MessageSquare,
  Archive,
  Wallet,
  Database,
  Users,
  BrainCircuit,
  Zap,
  Lock,
  Eye,
  TrendingUp,
  AlertTriangle,
  ClipboardList,
  Phone,
  PhoneCall,
} from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import Breadcrumbs from '../components/Breadcrumbs'

declare global {
  interface Window {
    smartCaptcha?: {
      getResponse: (widgetId: number) => string
      reset: (widgetId: number) => void
      render: (container: HTMLElement | string, params: {
        sitekey: string
        callback?: (token: string) => void
        'error-callback'?: () => void
        'expired-callback'?: () => void
      }) => number
      destroy: (widgetId: number) => void
    }
  }
}

type FormState = 'idle' | 'sending' | 'success' | 'error'

const CAPTCHA_CLIENT_KEY = (import.meta.env.VITE_SMARTCAPTCHA_CLIENT_KEY as string | undefined) ?? ''

const SUBMIT_ENDPOINT = '/excel-to-app.php'
const TELEGRAM_BOT_URL = 'https://t.me/Integrammbot'
// Разбор обсуждается с человеком, а не с ботом загрузки Excel (issue #591).
const RAZBOR_TELEGRAM_URL = 'https://t.me/qdmadept'
const RAZBOR_PHONE = '+7 (995) 506-01-67'
const RAZBOR_PHONE_HREF = '+79955060167'
const RAZBOR_NOTE_DEFAULT = 'Разбор ИИ-приложения'

const ACCEPTED_EXTENSIONS = ['.xls', '.xlsx', '.xlsm', '.csv', '.ods']
const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.join(',')
// Держим в тех же рамках, что INTAKE_UPLOAD_MAX_BYTES / INTAKE_ALLOWED_EXT
// в public/excel-to-app.php — иначе файл проходит проверку в браузере и
// отбивается сервером уже после загрузки.
const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_FILES = 10

const ANALYSIS_PRICE = '20 000 ₽'

const PAYMENT_HASH = '#12500'
const PAYMENT_CHECKOUT_URL = 'https://tochkaplace.com/ia/723252cf-4583-4967-83fe-e9630b207f9f'

function isPaymentEmailValid(email: string): boolean {
  return /^[^\s@]+@([^\s@]+\.)+[^\s@]+$/.test(email)
}

function hasIdbCookie(): boolean {
  return document.cookie.split(';').some(c => c.trimStart().startsWith('idb_'))
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
}

function hasAcceptedExtension(name: string): boolean {
  const lower = name.toLowerCase()
  return ACCEPTED_EXTENSIONS.some(ext => lower.endsWith(ext))
}

export default function ExcelToApp() {
  const { hash } = useLocation()
  const showPaymentOffer = hash === PAYMENT_HASH
  const paymentRef = React.useRef<HTMLElement>(null)

  React.useEffect(() => {
    if (!showPaymentOffer) return
    const el = paymentRef.current
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth' })
    el.focus({ preventScroll: true })
  }, [showPaymentOffer])

  const [formState, setFormState] = React.useState<FormState>('idle')
  const [errorMsg, setErrorMsg] = React.useState('')
  // Непустая строка — заявка принята, но ждёт подтверждения адреса (#624).
  const [pendingMsg, setPendingMsg] = React.useState('')
  const [files, setFiles] = React.useState<File[]>([])
  const [topic, setTopic] = React.useState('')
  const [contact, setContact] = React.useState('')
  const [consentChecked, setConsentChecked] = React.useState(false)
  const [captchaToken, setCaptchaToken] = React.useState('')
  const [isCaptchaRequested, setIsCaptchaRequested] = React.useState(false)
  const [isDragging, setIsDragging] = React.useState(false)
  const [idbCookieFound] = React.useState(() => hasIdbCookie())
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const captchaContainerRef = React.useRef<HTMLDivElement>(null)
  const captchaWidgetIdRef = React.useRef<number | null>(null)

  const [showPayForm, setShowPayForm] = React.useState(false)
  const [payEmail, setPayEmail] = React.useState('')
  const [payError, setPayError] = React.useState('')

  // Двухэтапный CTA разбора (issue #591): кнопка раскрывает выбор канала
  // (Telegram / позвонить / заказать звонок), форма звонка шлётся в тот же
  // Telegram-чат заявок через telegram-notify.php.
  const [razborOpen, setRazborOpen] = React.useState(false)
  const [showCallbackForm, setShowCallbackForm] = React.useState(false)
  const [cbName, setCbName] = React.useState('')
  const [cbPhone, setCbPhone] = React.useState('')
  const [cbNote, setCbNote] = React.useState(RAZBOR_NOTE_DEFAULT)
  const [cbConsent, setCbConsent] = React.useState(false)
  const [cbState, setCbState] = React.useState<FormState>('idle')
  const [cbError, setCbError] = React.useState('')
  const [cbCaptchaToken, setCbCaptchaToken] = React.useState('')
  const cbCaptchaContainerRef = React.useRef<HTMLDivElement>(null)
  const cbCaptchaWidgetIdRef = React.useRef<number | null>(null)

  // Отдельный виджет капчи для формы звонка: основной привязан к контейнеру
  // формы загрузки Excel и живёт своим жизненным циклом.
  React.useEffect(() => {
    if (!CAPTCHA_CLIENT_KEY || !showCallbackForm || idbCookieFound) return

    function initCbCaptcha() {
      if (!cbCaptchaContainerRef.current || !window.smartCaptcha || cbCaptchaWidgetIdRef.current !== null) return
      cbCaptchaWidgetIdRef.current = window.smartCaptcha.render(cbCaptchaContainerRef.current, {
        sitekey: CAPTCHA_CLIENT_KEY,
        callback: (token: string) => setCbCaptchaToken(token),
        'expired-callback': () => setCbCaptchaToken(''),
        'error-callback': () => setCbCaptchaToken(''),
      })
    }

    if (window.smartCaptcha) {
      initCbCaptcha()
      return
    }
    const script = document.createElement('script')
    script.src = 'https://smartcaptcha.yandexcloud.net/captcha.js'
    script.defer = true
    script.onload = initCbCaptcha
    document.head.appendChild(script)

    return () => {
      if (cbCaptchaWidgetIdRef.current !== null && window.smartCaptcha) {
        window.smartCaptcha.destroy(cbCaptchaWidgetIdRef.current)
        cbCaptchaWidgetIdRef.current = null
      }
    }
  }, [showCallbackForm])

  async function handleCallbackSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const phone = cbPhone.trim()
    if (!phone) {
      setCbError('Укажите телефон, по которому перезвонить.')
      setCbState('error')
      return
    }
    const captchaActive = Boolean(CAPTCHA_CLIENT_KEY) && !idbCookieFound
    if (captchaActive && !cbCaptchaToken) {
      setCbError('Пожалуйста, пройдите проверку капчи.')
      setCbState('error')
      return
    }
    setCbState('sending')
    setCbError('')
    try {
      const payload: Record<string, string> = {
        name: cbName.trim(),
        contact: phone,
        task: `Заказ звонка: ${cbNote.trim() || RAZBOR_NOTE_DEFAULT}`,
        source: 'excel-to-app-razbor',
      }
      if (captchaActive) payload.captcha_token = cbCaptchaToken
      const res = await fetch('/telegram-notify.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (json.ok) {
        setCbState('success')
        reachGoal('razbor_callback', { page: 'excel-to-app' })
      } else {
        setCbState('error')
        setCbError(json.error ?? 'Произошла ошибка. Попробуйте позже.')
        if (cbCaptchaWidgetIdRef.current !== null && window.smartCaptcha) {
          window.smartCaptcha.reset(cbCaptchaWidgetIdRef.current)
          setCbCaptchaToken('')
        }
      }
    } catch {
      setCbState('error')
      setCbError('Не удалось отправить запрос. Проверьте соединение.')
    }
  }

  const handlePay = () => {
    const email = payEmail.trim()
    if (!email) {
      setPayError('Введите email')
      return
    }
    if (!isPaymentEmailValid(email)) {
      setPayError('Введите корректный email (например, name@example.com)')
      return
    }
    setPayError('')
    window.location.href = PAYMENT_CHECKOUT_URL
  }

  React.useEffect(() => {
    if (!CAPTCHA_CLIENT_KEY || !isCaptchaRequested || idbCookieFound) return

    function initCaptcha() {
      if (!captchaContainerRef.current || !window.smartCaptcha) return
      captchaWidgetIdRef.current = window.smartCaptcha.render(captchaContainerRef.current, {
        sitekey: CAPTCHA_CLIENT_KEY,
        callback: (token: string) => setCaptchaToken(token),
        'expired-callback': () => setCaptchaToken(''),
        'error-callback': () => setCaptchaToken(''),
      })
    }

    if (window.smartCaptcha) {
      initCaptcha()
      return
    }

    const script = document.createElement('script')
    script.src = 'https://smartcaptcha.yandexcloud.net/captcha.js'
    script.defer = true
    script.onload = initCaptcha
    document.head.appendChild(script)

    return () => {
      if (captchaWidgetIdRef.current !== null && window.smartCaptcha) {
        window.smartCaptcha.destroy(captchaWidgetIdRef.current)
        captchaWidgetIdRef.current = null
      }
    }
  }, [isCaptchaRequested, idbCookieFound])

  function addFiles(incoming: FileList | File[]) {
    setIsCaptchaRequested(true)
    const list = Array.from(incoming)
    const accepted: File[] = []
    let rejected = false
    let tooBig = false
    for (const file of list) {
      if (!hasAcceptedExtension(file.name)) {
        rejected = true
        continue
      }
      if (file.size > MAX_FILE_BYTES) {
        tooBig = true
        continue
      }
      accepted.push(file)
    }

    setFiles(prev => {
      const seen = new Set(prev.map(f => `${f.name}:${f.size}`))
      const merged = [...prev]
      for (const file of accepted) {
        const key = `${file.name}:${file.size}`
        if (!seen.has(key)) {
          seen.add(key)
          merged.push(file)
        }
      }
      return merged.slice(0, MAX_FILES)
    })

    if (tooBig) {
      setErrorMsg(`Каждый файл должен быть не больше ${formatBytes(MAX_FILE_BYTES)}.`)
      setFormState('error')
    } else if (rejected) {
      setErrorMsg(`Поддерживаются только таблицы: ${ACCEPTED_EXTENSIONS.join(', ')}.`)
      setFormState('error')
    } else if (formState === 'error') {
      setFormState('idle')
      setErrorMsg('')
    }
  }

  function removeFile(index: number) {
    setFiles(prev => prev.filter((_, i) => i !== index))
  }

  function handleDrop(e: React.DragEvent<HTMLLabelElement>) {
    e.preventDefault()
    setIsDragging(false)
    if (e.dataTransfer?.files?.length) {
      addFiles(e.dataTransfer.files)
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()

    if (files.length === 0) {
      setErrorMsg('Прикрепите хотя бы один Excel-файл.')
      setFormState('error')
      return
    }
    if (!topic.trim()) {
      setErrorMsg('Опишите тематику будущего приложения.')
      setFormState('error')
      return
    }
    if (!contact.trim()) {
      setErrorMsg('Укажите контакт — email или Telegram, куда пришлем ссылку.')
      setFormState('error')
      return
    }

    const captchaActive = Boolean(CAPTCHA_CLIENT_KEY) && !idbCookieFound
    if (captchaActive && !captchaToken) {
      setErrorMsg('Пожалуйста, пройдите проверку капчи.')
      setFormState('error')
      return
    }

    setFormState('sending')
    setErrorMsg('')

    const payload = new FormData()
    payload.append('source', 'excel-to-app')
    payload.append('topic', topic.trim())
    payload.append('contact', contact.trim())
    payload.append('task', topic.trim())
    if (captchaActive) {
      payload.append('captcha_token', captchaToken)
    }
    for (const file of files) {
      payload.append('files[]', file, file.name)
    }

    try {
      const res = await fetch(SUBMIT_ENDPOINT, {
        method: 'POST',
        body: payload,
      })
      const json = await res.json().catch(() => ({ ok: false }))
      if (res.ok && json.ok) {
        // Заявка с email ждёт подтверждения адреса (#624): пока клиент не
        // перешёл по ссылке из письма, сборка не начата. Обещать «уже взялись
        // за ваши файлы» в этом случае нельзя — человек будет ждать зря.
        setPendingMsg(json.status === 'pending_confirmation' ? String(json.message ?? '') : '')
        setFormState('success')
        reachGoal('lead', { source: 'excel-to-app' })
        setFiles([])
        setTopic('')
        setContact('')
        setConsentChecked(false)
        setCaptchaToken('')
        setIsCaptchaRequested(false)
        if (captchaWidgetIdRef.current !== null && window.smartCaptcha) {
          window.smartCaptcha.reset(captchaWidgetIdRef.current)
        }
      } else {
        setFormState('error')
        setErrorMsg(json.error ?? 'Не удалось отправить заявку. Попробуйте позже.')
        if (captchaWidgetIdRef.current !== null && window.smartCaptcha) {
          window.smartCaptcha.reset(captchaWidgetIdRef.current)
          setCaptchaToken('')
        }
      }
    } catch {
      setFormState('error')
      setErrorMsg('Не удалось отправить запрос. Проверьте соединение.')
    }
  }

  const steps = [
    {
      icon: <UploadCloud size={22} />,
      title: 'Загружаете Excel',
      text: 'Сменные отчёты, заявки, склад, спецификации, акты. Как есть, без подготовки.',
    },
    {
      icon: <MessageSquare size={22} />,
      title: 'Описываете тематику',
      text: 'Пара слов о том, чем занимаетесь и что хотите автоматизировать. Контакт для ответа.',
    },
    {
      icon: <Sparkles size={22} />,
      title: 'Получаете приложение',
      text: 'Через ~45 минут пришлём ссылку на готовую базу Интеграм с вашими данными. Бесплатно.',
    },
    {
      icon: <ClipboardList size={22} />,
      title: 'Разбираем процесс',
      text: 'Дальше — по желанию: два интервью и техническое задание, по которому систему можно внедрять и развивать.',
    },
  ]

  const comparisonData = [
    {
      label: 'Скорость запуска',
      integram: '45 минут',
      saas: '1–2 недели настройки',
      custom: '3–4 месяца',
      winner: 'integram' as const,
    },
    {
      label: 'Бюджет на старте',
      integram: `Триал 14 дней бесплатно, разбор с ТЗ — ${ANALYSIS_PRICE}`,
      saas: 'от 50 000 ₽ + подписки',
      custom: 'от 1 500 000 ₽',
      winner: 'integram' as const,
    },
    {
      label: 'Адаптация под процессы',
      integram: '100%, логика из вашего Excel',
      saas: 'Работа по шаблону',
      custom: '100%, но дорого и долго',
      winner: 'integram' as const,
    },
    {
      label: 'Изменения без подрядчика',
      integram: 'Самостоятельно за 5 минут',
      saas: 'Через техподдержку',
      custom: 'Очередь в бэклог',
      winner: 'integram' as const,
    },
    {
      label: 'Сервер, вход, бэкапы, обновления',
      integram: 'Уже есть: пустая база под проект — за пару минут',
      saas: 'У вендора, но интеграции — внедренцу',
      custom: 'Развернуть проект: ≈ 55–110 ч ИТ до рабочего состояния',
      winner: 'integram' as const,
    },
    {
      label: 'Сопровождение в месяц',
      integram: 'от 1 950 ₽, правки — сами в чате',
      saas: '≈ 4 800–8 800 ₽ + внедренец на правки',
      custom: '≈ 16 000–40 000 ₽: разработчик и админ',
      winner: 'integram' as const,
    },
  ]

  const securityFeatures = [
    {
      icon: <Database size={24} />,
      title: 'Изолированная среда',
      desc: 'Каждый проект разворачивается в отдельной реляционной базе данных. Ваши Excel-файлы не смешиваются с данными других клиентов.',
    },
    {
      icon: <Lock size={24} />,
      title: '100% ваши права',
      desc: 'Данные и логика, сгенерированные из ваших таблиц, принадлежат только вам. Интеграм AI не использует их для обучения моделей.',
    },
    {
      icon: <Eye size={24} />,
      title: 'Гибкие роли доступа',
      desc: 'Вы управляете правами сотрудников: от режима «только чтение» до полного администрирования. Каждый видит только своё.',
    },
  ]

  const deliverables = [
    {
      icon: <Database size={28} />,
      title: 'Реляционная база данных',
      desc: 'Ваши прайс-листы, клиенты и заказы превратятся в связанные таблицы. Заказы ссылаются на Клиентов, Товары на Склад. Никакого ВПР и дублирования.',
    },
    {
      icon: <Users size={28} />,
      title: 'Рабочие места для сотрудников',
      desc: 'Прораб получит простую форму для расхода материалов на телефоне, а руководитель — дашборд. Интерфейс под каждую роль.',
    },
    {
      icon: <BrainCircuit size={28} />,
      title: 'Бизнес-логика 24/7',
      desc: 'Система сама считает дедлайны, формирует заявки на закупку и отправляет уведомления в Telegram. Логика, что была «в голове», теперь в облаке.',
    },
  ]

  // Сравнение языком бизнеса с зарубежными low-code платформами,
  // где приложение тоже собирает ИИ-агент. Подробности — на /agent-platforms.html.
  const agentCompare = [
    {
      label: 'Кто настраивает права доступа',
      integram: 'Агент — сам, по описанию',
      world: 'Человек вручную в интерфейсе',
    },
    {
      label: 'Интерфейс под ваш бренд',
      integram: 'Чистый HTML/CSS без ограничений',
      world: 'Готовые виджеты платформы',
    },
    {
      label: 'Где лежат данные',
      integram: 'Сервер в России — ideav.ru',
      world: 'Зарубежный хостинг',
    },
    {
      label: 'Привязка к вендору',
      integram: 'Нет — можно свой сервер',
      world: 'Высокая',
    },
  ]

  return (
    <div className="overflow-hidden">
      {/* Payment offer */}
      {showPaymentOffer && (
        <section
          id="12500"
          ref={paymentRef}
          tabIndex={-1}
          className="scroll-mt-24 outline-none pt-32 pb-12 lg:pt-44 lg:pb-16"
        >
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="rounded-2xl sm:rounded-3xl border border-blue-500/30 bg-gradient-to-b from-blue-50 to-white dark:from-blue-950/40 dark:to-slate-950 shadow-xl dark:shadow-2xl px-4 py-8 sm:p-10">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-blue-500/30 text-blue-500 dark:text-blue-400 text-sm font-medium mb-6">
                <Clock size={14} />
                Бесплатный триал 14 дней
              </div>

              <h2 className="text-3xl md:text-4xl lg:text-5xl font-bold tracking-tight mb-4">
                Заберите свою базу данных, <span className="text-blue-500 italic">созданную ИИ</span>
              </h2>

              <p className="text-lg text-slate-600 dark:text-slate-300 leading-relaxed mb-8">
                Первые 14 дней — бесплатный триал: мы создаём ваши дашборды, а ваш партнёр
                сопровождает вас и помогает освоиться. После триала базу можно забрать себе за
                единовременные{' '}
                <span className="font-bold text-slate-900 dark:text-white">18 500 ₽</span>.
              </p>

              <ul className="space-y-4 mb-8">
                <li className="flex items-start gap-3 text-slate-600 dark:text-slate-300">
                  <Archive size={20} className="text-blue-500 shrink-0 mt-0.5" />
                  <span>
                    Ваша база в любом случае не пропадёт: она будет заархивирована и может быть
                    восстановлена позже за{' '}
                    <span className="font-semibold text-slate-900 dark:text-white">28 500 ₽</span>.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-slate-600 dark:text-slate-300">
                  <Sparkles size={20} className="text-blue-500 shrink-0 mt-0.5" />
                  <span>
                    Дальше дорабатываете самостоятельно или с нашей помощью — стоимость владения{' '}
                    <span className="font-semibold text-slate-900 dark:text-white">1 950 ₽ в месяц</span>.
                  </span>
                </li>
              </ul>

              {!showPayForm ? (
                <button
                  type="button"
                  onClick={() => setShowPayForm(true)}
                  className="w-full sm:w-auto px-8 py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg shadow-blue-600/20 transition-all inline-flex items-center justify-center gap-2 group"
                >
                  <Wallet size={18} />
                  Оплатить 18 500 ₽ и забрать базу
                  <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
                </button>
              ) : (
                <div className="max-w-sm">
                  <label htmlFor="pay-email" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Email для оплаты
                  </label>
                  <div className="relative">
                    <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      id="pay-email"
                      type="email"
                      autoFocus
                      value={payEmail}
                      onChange={e => { setPayEmail(e.target.value); if (payError) setPayError('') }}
                      onKeyDown={e => { if (e.key === 'Enter') handlePay() }}
                      placeholder="your@email.com"
                      className={`w-full pl-9 pr-3 py-3 rounded-xl border bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 ${payError ? 'border-red-500' : 'border-slate-300 dark:border-slate-700'}`}
                    />
                  </div>
                  {payError && (
                    <p className="mt-2 text-sm text-red-600 dark:text-red-400">{payError}</p>
                  )}
                  <button
                    type="button"
                    onClick={handlePay}
                    className="mt-4 w-full sm:w-auto px-8 py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg shadow-blue-600/20 transition-all inline-flex items-center justify-center gap-2 group"
                  >
                    <Wallet size={18} />
                    Оплатить 18 500 ₽
                    <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
                  </button>
                </div>
              )}

              <p className="mt-4 text-sm text-slate-400 dark:text-slate-500">
                После оплаты пришлём доступ к вашей базе Интеграм.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Hero */}
      <section className="relative isolate overflow-hidden pt-32 pb-16 lg:pt-44 lg:pb-24">
        <div className="absolute inset-0 -z-10">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-full bg-[radial-gradient(circle_at_center,rgba(37,99,235,0.10)_0%,transparent_70%)]" />
          <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-blue-500/20 to-transparent" />
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <Breadcrumbs
            className="flex justify-center"
            items={[
              { name: 'Интеграм', to: '/' },
              { name: 'Из Excel — приложение', to: '/excel-to-app.html' },
            ]}
          />
          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.5 }}
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-blue-500/30 text-blue-500 dark:text-blue-400 text-sm font-medium mb-6"
          >
            <Clock size={14} />
            Готово примерно за 45 минут
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="text-4xl md:text-6xl lg:text-7xl font-bold tracking-tight mb-8"
          >
            Загрузите ваши Excel — <span className="text-blue-500 italic">получите приложение</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="max-w-3xl mx-auto text-lg md:text-xl text-slate-600 dark:text-slate-300 leading-relaxed mb-10"
          >
            Пришлите таблицы, по которым живёт ваш участок, склад или объект, и пару
            слов о задаче. Мы превратим их в работающее веб-приложение на платформе
            Интеграм — быстрее, чем вы найдёте фрилансера. На выходе — аналог Excel
            для командной работы: те же данные, но с формами, правами доступа
            и отчётами. Первые 14 дней — бесплатный триал.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.3 }}
            className="flex flex-col items-center gap-3"
          >
            <div className="flex flex-col sm:flex-row justify-center gap-3 sm:gap-4 w-full sm:w-auto">
              <a
                href="#excel-form"
                className="w-full sm:w-auto px-8 py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg shadow-blue-600/20 transition-all flex items-center justify-center gap-2 group"
              >
                Загрузить файлы
                <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
              </a>
              <a
                href={TELEGRAM_BOT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto px-8 py-4 bg-white dark:bg-slate-900 border border-blue-500/40 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 font-bold rounded-xl transition-all flex items-center justify-center gap-2"
              >
                <Send size={18} />
                Открыть в Telegram-боте
              </a>
            </div>
            <p className="text-sm text-slate-400 dark:text-slate-500">
              Через <span className="font-semibold text-slate-500 dark:text-slate-400">@Integrammbot</span> — быстрее, если у вас есть Telegram
            </p>
          </motion.div>
        </div>
      </section>

      {/* Comparison Table */}
      <section className="py-16 border-t border-slate-200 dark:border-slate-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-bold mb-4">
              Прекратите подстраивать бизнес под софт
            </h2>
            <p className="text-lg text-slate-600 dark:text-slate-300 max-w-2xl mx-auto">
              Создайте софт под свой бизнес. Сравните Интеграм AI с привычными подходами — цифры говорят сами за себя.
            </p>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden space-y-4">
            {comparisonData.map((row, i) => (
              <div
                key={i}
                className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
              >
                <div className="text-sm font-bold text-slate-900 dark:text-white mb-3">{row.label}</div>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Zap size={16} className="text-blue-500 shrink-0" />
                    <span className="text-sm font-medium text-blue-600 dark:text-blue-400">Интеграм AI:</span>
                    <span className="text-sm text-slate-700 dark:text-slate-300">{row.integram}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={16} className="text-amber-500 shrink-0" />
                    <span className="text-sm font-medium text-amber-600 dark:text-amber-400">SaaS:</span>
                    <span className="text-sm text-slate-500 dark:text-slate-400">{row.saas}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <TrendingUp size={16} className="text-red-500 shrink-0" />
                    <span className="text-sm font-medium text-red-600 dark:text-red-400">Разработка:</span>
                    <span className="text-sm text-slate-500 dark:text-slate-400">{row.custom}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800">
                  <th className="text-left py-4 px-6 text-sm font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">Критерий</th>
                  <th className="text-left py-4 px-6">
                    <div className="flex items-center gap-2">
                      <Zap size={16} className="text-blue-500" />
                      <span className="text-sm font-bold text-blue-600 dark:text-blue-400">Интеграм AI</span>
                    </div>
                  </th>
                  <th className="text-left py-4 px-6">
                    <div className="flex items-center gap-2">
                      <AlertTriangle size={16} className="text-amber-500" />
                      <span className="text-sm font-bold text-amber-600 dark:text-amber-400">Типовые SaaS</span>
                    </div>
                  </th>
                  <th className="text-left py-4 px-6">
                    <div className="flex items-center gap-2">
                      <TrendingUp size={16} className="text-red-500" />
                      <span className="text-sm font-bold text-red-600 dark:text-red-400">Кастомная разработка</span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {comparisonData.map((row, i) => (
                  <tr
                    key={i}
                    className="border-b border-slate-100 dark:border-slate-800/50 hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors"
                  >
                    <td className="py-4 px-6 text-sm font-medium text-slate-900 dark:text-white">{row.label}</td>
                    <td className="py-4 px-6">
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1 rounded-lg">
                        <CheckCircle2 size={14} />
                        {row.integram}
                      </span>
                    </td>
                    <td className="py-4 px-6 text-sm text-slate-500 dark:text-slate-400">{row.saas}</td>
                    <td className="py-4 px-6 text-sm text-slate-500 dark:text-slate-400">{row.custom}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="py-16 border-t border-slate-200 dark:border-slate-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-bold mb-4">Как это работает</h2>
            <p className="text-lg text-slate-600 dark:text-slate-300">Три простых шага до вашего рабочего приложения</p>
          </div>
          <div className="grid gap-6 md:grid-cols-3">
            {steps.map((step, i) => (
              <div
                key={i}
                className="relative p-8 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shadow-sm dark:shadow-none"
              >
                <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-5">
                  {step.icon}
                </div>
                <div className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2">
                  Шаг {i + 1}
                </div>
                <h3 className="text-xl font-bold mb-2">{step.title}</h3>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{step.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* What you get */}
      <section className="py-16 border-t border-slate-200 dark:border-slate-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-bold mb-4">
              Что конкретно вы получите через 45 минут?
            </h2>
            <p className="text-lg text-slate-600 dark:text-slate-300 max-w-2xl mx-auto">
              Не просто таблицу, а полноценную рабочую IT-инфраструктуру для вашего бизнеса
            </p>
          </div>
          <div className="grid gap-6 md:grid-cols-3">
            {deliverables.map((item, i) => (
              <div
                key={i}
                className="relative p-8 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shadow-sm dark:shadow-none group hover:border-blue-500/30 transition-colors"
              >
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-950/40 dark:to-blue-900/20 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
                  {item.icon}
                </div>
                <h3 className="text-xl font-bold mb-3">{item.title}</h3>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Security */}
      <section className="py-16 border-t border-slate-200 dark:border-slate-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-green-500/30 text-green-600 dark:text-green-400 text-sm font-medium mb-4">
              <ShieldCheck size={14} />
              Конфиденциальность и безопасность
            </div>
            <h2 className="text-3xl md:text-4xl font-bold mb-4">
              Ваши данные — ваша собственность
            </h2>
            <p className="text-lg text-slate-600 dark:text-slate-300 max-w-2xl mx-auto">
              Мы понимаем: ваши таблицы с финансами и клиентами — это сердце бизнеса. Мы это гарантируем.
            </p>
          </div>
          <div className="grid gap-6 md:grid-cols-3">
            {securityFeatures.map((item, i) => (
              <div
                key={i}
                className="relative p-8 rounded-3xl border border-green-200 dark:border-green-900/30 bg-white dark:bg-slate-950 shadow-sm dark:shadow-none"
              >
                <div className="w-12 h-12 rounded-2xl bg-green-50 dark:bg-green-950/40 text-green-600 dark:text-green-400 flex items-center justify-center mb-5">
                  {item.icon}
                </div>
                <h3 className="text-xl font-bold mb-3">{item.title}</h3>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Form */}
      <section id="excel-form" className="scroll-mt-24 py-20 border-t border-slate-200 dark:border-slate-900">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-slate-50 dark:bg-slate-900/50 px-4 py-6 sm:p-10 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl dark:shadow-2xl">
            {formState === 'success' ? (
              <div className="text-center py-8 space-y-6">
                <div className="flex justify-center">
                  <CheckCircle2 className="w-20 h-20 text-green-500" strokeWidth={1.5} />
                </div>
                <div className="space-y-3">
                  <h2 className="text-2xl md:text-3xl font-bold text-slate-900 dark:text-slate-50">
                    Заявка принята!
                  </h2>
                  {pendingMsg !== '' ? (
                    <>
                    {/* Без подтверждения сборка не начнётся (crm#5072): это главное, что
                        человек должен вынести с экрана, поэтому отдельной плашкой. */}
                    <div className="mx-auto max-w-xl rounded-xl border-2 border-amber-400 bg-amber-50 dark:bg-amber-950/40 px-5 py-4 text-left">
                      <p className="text-lg font-semibold text-slate-900 dark:text-slate-50">
                        Теперь подтвердите заявку в почте
                      </p>
                      <ol className="mt-2 list-decimal pl-5 space-y-1 text-slate-700 dark:text-slate-300">
                        <li>Откройте почту, которую указали в заявке.</li>
                        <li>Найдите письмо от ideav.ru о подтверждении заявки.</li>
                        <li>Нажмите в нём ссылку подтверждения.</li>
                      </ol>
                      <p className="mt-2 font-medium text-slate-900 dark:text-slate-50">
                        Пока заявка не подтверждена, сборка приложения не начнётся.
                      </p>
                    </div>
                    <p className="text-slate-500 dark:text-slate-400 text-lg leading-relaxed">
                      {pendingMsg} Сборку запускает ИИ-агент, поэтому мы начинаем её только после
                      перехода по ссылке — так на вашу заявку точно хватит времени. Письма нет в
                      течение пары минут? Проверьте папку «Спам» или напишите нам через{' '}
                      <a
                        href={TELEGRAM_BOT_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        @Integrammbot
                      </a>
                      .
                    </p>
                    </>
                  ) : (
                    <p className="text-slate-500 dark:text-slate-400 text-lg leading-relaxed">
                      Мы уже взялись за ваши файлы. Примерно через 45 минут пришлём ссылку на
                      готовую базу Интеграм на указанный контакт. Через{' '}
                      <a
                        href={TELEGRAM_BOT_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        @Integrammbot
                      </a>{' '}
                      ссылка приходит прямо в чат и не теряется в спаме — напишите нам туда,
                      если через час ничего не пришло.
                    </p>
                  )}
                  <div className="mt-4 p-4 rounded-xl bg-blue-50 dark:bg-blue-950/30 text-sm text-blue-700 dark:text-blue-300 text-left">
                    <strong>Что будет дальше:</strong> вы получите реляционную базу данных, рабочие
                    места для сотрудников и бизнес-логику, готовую к использованию — бесплатно и
                    без обязательств. Если захотите довести это до системы, которую можно внедрять,
                    следующий шаг — <a href="#razbor" className="underline font-semibold">разбор процесса с ТЗ</a>.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFormState('idle')}
                  className="inline-flex items-center gap-2 px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl transition-colors"
                >
                  Отправить ещё файлы
                </button>
              </div>
            ) : (
              <form className="space-y-6" onSubmit={handleSubmit}>
                <div>
                  <h2 className="text-2xl md:text-3xl font-bold mb-2">Загрузите свои таблицы</h2>
                  <p className="text-slate-500 dark:text-slate-400">
                    Excel, CSV или Google Sheets-экспорт — сменные отчёты, заявки, склад,
                    спецификации. Чем ближе файл к реальной работе участка, тем толковее
                    получится приложение.
                  </p>
                </div>

                {/* File upload / dropzone */}
                <div>
                  <label className="block text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 ml-1">
                    Excel-файлы
                  </label>
                  <label
                    onDragOver={e => {
                      e.preventDefault()
                      setIsDragging(true)
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    className={`flex flex-col items-center justify-center gap-3 px-4 py-10 text-center border-2 border-dashed rounded-2xl cursor-pointer transition-colors ${
                      isDragging
                        ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/30'
                        : 'border-slate-300 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-600 bg-white dark:bg-slate-950'
                    }`}
                  >
                    <UploadCloud size={32} className="text-blue-500" />
                    <div className="text-sm text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-blue-600 dark:text-blue-400">Выберите файлы</span>
                      {' '}или перетащите их сюда
                    </div>
                    <div className="text-xs text-slate-400 dark:text-slate-500">
                      {ACCEPTED_EXTENSIONS.join(', ')} · до {formatBytes(MAX_FILE_BYTES)} каждый · до {MAX_FILES} файлов
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      name="files"
                      multiple
                      accept={ACCEPT_ATTR}
                      className="sr-only"
                      onChange={e => {
                        if (e.target.files?.length) addFiles(e.target.files)
                        e.target.value = ''
                      }}
                    />
                  </label>

                  {files.length > 0 && (
                    <ul className="mt-3 space-y-2">
                      {files.map((file, i) => (
                        <li
                          key={`${file.name}:${file.size}:${i}`}
                          className="flex items-center gap-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                        >
                          <FileSpreadsheet size={18} className="text-green-600 dark:text-green-400 shrink-0" />
                          <span className="flex-1 truncate text-sm text-slate-700 dark:text-slate-200">{file.name}</span>
                          <span className="text-xs text-slate-400 dark:text-slate-500 shrink-0">{formatBytes(file.size)}</span>
                          <button
                            type="button"
                            onClick={() => removeFile(i)}
                            aria-label={`Убрать файл ${file.name}`}
                            className="text-slate-400 hover:text-red-500 transition-colors shrink-0"
                          >
                            <Trash2 size={16} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Topic */}
                <div>
                  <label htmlFor="excel-topic" className="block text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 ml-1">
                    Тематика
                  </label>
                  <textarea
                    id="excel-topic"
                    name="topic"
                    rows={3}
                    value={topic}
                    onInput={() => setIsCaptchaRequested(true)}
                    onChange={e => setTopic(e.target.value)}
                    className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-slate-800 dark:text-slate-100 focus:border-blue-500 outline-none transition-all resize-none"
                    placeholder="Например: учёт заказов в пекарне — клиенты, позиции, статусы доставки."
                  />
                </div>

                {/* Contact */}
                <div>
                  <label htmlFor="excel-contact" className="block text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 ml-1">
                    Контакт — email или Telegram
                  </label>
                  {/* required гасит submit-событие для пустого контакта, чтобы автоцель
                      Метрики «Отправка формы» не засчитала пустую заявку (issue #467).
                      Ради этого с <form> снят noValidate. */}
                  <input
                    id="excel-contact"
                    name="contact"
                    type="text"
                    required
                    value={contact}
                    onInvalid={e => { e.preventDefault(); setFormState('error'); setErrorMsg('Укажите контакт — email или Telegram, куда пришлем ссылку.') }}
                    onInput={() => setIsCaptchaRequested(true)}
                    onChange={e => setContact(e.target.value)}
                    className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-slate-800 dark:text-slate-100 focus:border-blue-500 outline-none transition-all"
                    placeholder="@username или mail@company.ru"
                  />
                </div>

                {formState === 'error' && (
                  <div className="text-red-500 dark:text-red-400 text-sm font-medium">{errorMsg}</div>
                )}

                {CAPTCHA_CLIENT_KEY && !idbCookieFound && isCaptchaRequested && (
                  <div ref={captchaContainerRef} />
                )}

                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={e => setConsentChecked(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 dark:border-slate-600 accent-blue-600 cursor-pointer"
                  />
                  <span className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Я даю{' '}<a href="/soglasie.html"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline hover:text-blue-500 transition-colors"
                    >согласие на обработку персональных данных</a>{' '}и ознакомлен(а) с{' '}<a href="/privacy.html"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline hover:text-blue-500 transition-colors"
                    >политикой</a>
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={formState === 'sending' || !consentChecked}
                  className="w-full py-3 sm:py-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl shadow-lg shadow-blue-600/20 transition-all flex items-center justify-center gap-2"
                >
                  {formState === 'sending' ? 'Отправка...' : 'Отправить и получить приложение'}
                  {formState !== 'sending' && <Send size={18} />}
                </button>

                <div className="flex items-center justify-center gap-2 text-xs text-slate-400 dark:text-slate-500">
                  <ShieldCheck size={14} />
                  Файлы используются только для сборки вашего приложения
                </div>
              </form>
            )}
          </div>

          <p className="mt-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Остались вопросы? Напишите нам:{' '}
            <a href="https://t.me/qdmadept" className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline">
              <MessageSquare size={14} /> @qdmadept
            </a>
            {' '}·{' '}
            <a href="mailto:welcome@ideav.ru" className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline">
              <Mail size={14} /> welcome@ideav.ru
            </a>
          </p>

          <p className="mt-4 text-center text-sm">
            <Link to="/" className="text-slate-400 dark:text-slate-500 hover:text-blue-500 transition-colors">
              ← На главную
            </Link>
          </p>
        </div>
      </section>

      <div className="max-w-2xl mx-auto px-4 pb-16">
        <p className="text-center text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          Приложение будет в виде схемы данных, основных рабочих мест и базовых
          действий, которые описаны в вашем ТЗ или могут быть из него однозначно
          поняты. Это бесплатно: посмотрите на свои данные в работе и решайте
          дальше сами.
        </p>
      </div>

      {/* Платный первый шаг: разбор процесса с ТЗ на выходе */}
      <section id="razbor" className="scroll-mt-24 py-20 border-t border-slate-200 dark:border-slate-900 bg-slate-50/60 dark:bg-slate-900/30">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-blue-500/30 text-blue-600 dark:text-blue-400 text-sm font-medium mb-4">
              <ClipboardList size={14} />
              Следующий шаг
            </div>
            <h2 className="text-3xl md:text-4xl font-bold mb-4">Что происходит на 46-й минуте</h2>
            <p className="text-lg text-slate-600 dark:text-slate-300 leading-relaxed">
              За 45 минут агент переносит в приложение то, что уже есть в ваших таблицах.
              Чего в них нет — того он не придумает: где кончается зона мастера и начинается
              зона снабженца, какие статусы у заказа, что видит директор, а что не должен.
              Это вытаскивается из разговора, а не из файла.
            </p>
          </div>

          <div className="rounded-2xl sm:rounded-3xl border border-blue-500/30 bg-white dark:bg-slate-950 shadow-xl dark:shadow-2xl px-4 py-8 sm:p-10">
            <h3 className="text-2xl font-bold mb-2">Разбор процесса</h3>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
              Два интервью с теми, кто работает в процессе. На выходе — техническое задание,
              по которому систему можно внедрять: своими силами, нашими или чьими угодно.
              Документ остаётся вашим в любом случае.
            </p>

            <ul className="space-y-3 mb-8">
              {[
                'Границы проекта: что входит в первый этап, а что сознательно оставлено на потом',
                'Модель данных — справочники, связи, вычисляемые показатели',
                'Роли и права: кто что видит и кто что может менять',
                'Рабочие места под каждую роль — от планшета в цеху до дашборда руководителя',
                'Приёмочный сценарий и критерии приёмки: по чему считать, что работа сделана',
                'Дорожная карта следующих этапов поверх готовой модели, без её переделки',
              ].map((item, i) => (
                <li key={i} className="flex items-start gap-3 text-slate-600 dark:text-slate-300">
                  <CheckCircle2 size={20} className="text-blue-500 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <div className="flex flex-col sm:flex-row sm:items-center gap-4 pt-6 border-t border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-3xl font-bold text-slate-900 dark:text-white">{ANALYSIS_PRICE}</div>
                <div className="text-sm text-slate-500 dark:text-slate-400">фиксированная цена, срок — несколько дней</div>
              </div>
              {/* Шаг 1 (issue #591): кнопка раскрывает выбор канала — Telegram
                  есть не у всех, поэтому рядом телефон и заказ звонка. */}
              {!razborOpen && (
                <button
                  type="button"
                  onClick={() => setRazborOpen(true)}
                  className="sm:ml-auto w-full sm:w-auto px-8 py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg shadow-blue-600/20 transition-all inline-flex items-center justify-center gap-2 group"
                >
                  <Send size={18} />
                  Обсудить разбор
                  <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
                </button>
              )}
            </div>

            {/* Шаг 2: каналы связи. Цели Метрики — на каждое действие. */}
            {razborOpen && (
              <div className="mt-6 grid gap-3 sm:grid-cols-3">
                <a
                  href={RAZBOR_TELEGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => reachGoal('razbor_tg', { page: 'excel-to-app' })}
                  className="flex flex-col items-center gap-2 px-4 py-5 rounded-2xl border border-blue-500/30 bg-blue-50 dark:bg-blue-950/30 hover:border-blue-500 transition-all text-center"
                >
                  <Send size={22} className="text-blue-500" />
                  <span className="font-bold text-slate-900 dark:text-white">Написать в Telegram</span>
                  <span className="text-sm text-slate-500 dark:text-slate-400">@qdmadept</span>
                </a>
                <a
                  href={`tel:${RAZBOR_PHONE_HREF}`}
                  onClick={() => reachGoal('razbor_call', { page: 'excel-to-app' })}
                  className="flex flex-col items-center gap-2 px-4 py-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-blue-500 transition-all text-center"
                >
                  <Phone size={22} className="text-blue-500" />
                  <span className="font-bold text-slate-900 dark:text-white">Позвонить</span>
                  <span className="text-sm text-slate-500 dark:text-slate-400">{RAZBOR_PHONE}</span>
                </a>
                <button
                  type="button"
                  onClick={() => setShowCallbackForm(v => !v)}
                  className={`flex flex-col items-center gap-2 px-4 py-5 rounded-2xl border transition-all text-center ${showCallbackForm ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30' : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-blue-500'}`}
                >
                  <PhoneCall size={22} className="text-blue-500" />
                  <span className="font-bold text-slate-900 dark:text-white">Заказать звонок</span>
                  <span className="text-sm text-slate-500 dark:text-slate-400">перезвоним сами</span>
                </button>
              </div>
            )}

            {razborOpen && showCallbackForm && (
              cbState === 'success' ? (
                <div className="mt-4 flex items-center gap-2 text-green-600 dark:text-green-400 font-medium">
                  <CheckCircle2 size={18} />
                  Заявка на звонок отправлена — перезвоним в рабочее время.
                </div>
              ) : (
                <form onSubmit={handleCallbackSubmit} className="mt-4 p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="cb-name" className="block text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 ml-1">Имя</label>
                      <input
                        id="cb-name"
                        type="text"
                        value={cbName}
                        onChange={e => setCbName(e.target.value)}
                        placeholder="Александр"
                        className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2 sm:py-3 text-slate-800 dark:text-slate-100 focus:border-blue-500 outline-none transition-all"
                      />
                    </div>
                    <div>
                      <label htmlFor="cb-phone" className="block text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 ml-1">Телефон</label>
                      <input
                        id="cb-phone"
                        type="tel"
                        required
                        value={cbPhone}
                        onChange={e => { setCbPhone(e.target.value); if (cbError) { setCbError(''); setCbState('idle') } }}
                        placeholder="+7 900 000-00-00"
                        className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2 sm:py-3 text-slate-800 dark:text-slate-100 focus:border-blue-500 outline-none transition-all"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="cb-note" className="block text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 ml-1">Примечание</label>
                    <input
                      id="cb-note"
                      type="text"
                      value={cbNote}
                      onChange={e => setCbNote(e.target.value)}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2 sm:py-3 text-slate-800 dark:text-slate-100 focus:border-blue-500 outline-none transition-all"
                    />
                  </div>
                  {cbState === 'error' && (
                    <div className="text-red-500 dark:text-red-400 text-sm font-medium">{cbError}</div>
                  )}
                  {CAPTCHA_CLIENT_KEY && !idbCookieFound && <div ref={cbCaptchaContainerRef} />}
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cbConsent}
                      onChange={e => setCbConsent(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 dark:border-slate-600 accent-blue-600 cursor-pointer"
                    />
                    <span className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Я даю{' '}<a href="/soglasie.html" target="_blank" rel="noopener noreferrer" className="underline hover:text-blue-500 transition-colors">согласие на обработку персональных данных</a>{' '}и ознакомлен(а) с{' '}<a href="/privacy.html" target="_blank" rel="noopener noreferrer" className="underline hover:text-blue-500 transition-colors">политикой</a>
                    </span>
                  </label>
                  <button
                    type="submit"
                    disabled={cbState === 'sending' || !cbConsent}
                    className="w-full sm:w-auto px-8 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl shadow-lg shadow-blue-600/20 transition-all inline-flex items-center justify-center gap-2"
                  >
                    <PhoneCall size={16} />
                    {cbState === 'sending' ? 'Отправка...' : 'Жду звонка'}
                  </button>
                </form>
              )
            )}
          </div>

          <p className="mt-6 text-center text-sm text-slate-500 dark:text-slate-400">
            Хостинг готовой базы — по{' '}
            <a
              href="https://ideav.ru/start.html#tarif"
              className="text-blue-600 dark:text-blue-400 hover:underline"
            >
              тарифам ideav.ru
            </a>
            . Разработку можно вести и на своём сервере.
          </p>
        </div>
      </section>

      {/* Comparison with foreign agent-platforms (business language) */}
      <section className="py-16 border-t border-slate-200 dark:border-slate-900 bg-slate-50/60 dark:bg-slate-900/30">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-blue-500/30 text-blue-600 dark:text-blue-400 text-sm font-medium mb-4">
              <Sparkles size={14} />
              Интеграм и аналоги
            </div>
            <h2 className="text-2xl md:text-3xl font-bold mb-3">А что у конкурентов?</h2>
            <p className="text-slate-600 dark:text-slate-300 max-w-2xl mx-auto">
              Приложение умеют собирать ИИ-агентом и за рубежом (Retool, Power Apps, NocoDB, Appsmith),
              и в России (Bpium, ELMA365, BPMSoft). Но почти везде человек всё равно доделывает руками
              в интерфейсе. У Интеграма агент проходит весь путь сам.
            </p>
          </div>

          <div className="grid gap-3 sm:gap-4 max-w-2xl mx-auto">
            {agentCompare.map((row, i) => (
              <div
                key={i}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-4 sm:p-5"
              >
                <div className="text-sm font-bold text-slate-900 dark:text-white mb-3">{row.label}</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 size={16} className="text-blue-500 shrink-0 mt-0.5" />
                    <span className="text-sm text-slate-700 dark:text-slate-200">
                      <span className="font-semibold text-blue-600 dark:text-blue-400">Интеграм:</span>{' '}
                      {row.integram}
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <AlertTriangle size={16} className="text-amber-500 shrink-0 mt-0.5" />
                    <span className="text-sm text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-amber-600 dark:text-amber-400">Зарубежные:</span>{' '}
                      {row.world}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="text-center mt-8">
            <Link
              to="/agent-platforms.html"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-blue-500/40 text-blue-600 dark:text-blue-400 font-semibold hover:bg-blue-50 dark:hover:bg-blue-950/30 transition-colors"
            >
              Подробный разбор: Интеграм против зарубежных и российских платформ
              <ArrowRight size={18} />
            </Link>
          </div>
        </div>
      </section>

      <BlogLinks
        posts={[
          { title: 'Excel в приложение за 45 минут: чем отличается подход Интеграма', slug: 'excel-v-prilozhenie-za-45-minut-kak-rabotaet-ii-agent-integrama' },
          { title: 'Пекарня заменила 5 Excel-файлов на одну систему учёта заказов', slug: 'keis-pekarnya-zamenila-5-excel-na-sistemu-ucheta-zakazov' },
          { title: 'Как логистическая компания за день сделала диспетчера отгрузок из Excel', slug: 'keis-logistika-dispetcher-otgruzok-iz-excel-za-den' },
        ]}
      />
    </div>
  )
}
