/**
 * Иллюстрация шапки /partners.html (#1147): каталог решений (8 плиток-категорий,
 * как на портале) → партнёр → базы его клиентов; бейджи 15% и 40% — доход
 * партнёра. Inline-SVG в стиле FlowArt: без запросов, тёмная тема через Tailwind.
 */
const BG = 'fill-blue-100/70 dark:fill-blue-500/10'
const CARD = 'fill-white dark:fill-slate-800 stroke-blue-200 dark:stroke-blue-500/40'
const LINE = 'fill-blue-200 dark:fill-blue-400/40'
const TEXT = 'fill-slate-700 dark:fill-slate-200'

/** Цвета плиток: по одному на категорию каталога. */
const TILES: { label: string; from: string; to: string }[] = [
  { label: 'Продажи', from: '#60a5fa', to: '#2563eb' },
  { label: 'Кадры', from: '#f472b6', to: '#db2777' },
  { label: 'Финансы', from: '#4ade80', to: '#16a34a' },
  { label: 'Закупки', from: '#fbbf24', to: '#d97706' },
  { label: 'Цех', from: '#fb923c', to: '#ea580c' },
  { label: 'Сервис', from: '#22d3ee', to: '#0891b2' },
  { label: 'Проекты', from: '#a78bfa', to: '#7c3aed' },
  { label: 'Данные', from: '#94a3b8', to: '#475569' },
]

/** Пиктограмма категории: простая белая фигура в плитке 22×22. */
function Glyph({ i, x, y }: { i: number; x: number; y: number }) {
  const w = { fill: 'none', stroke: '#fff', strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  switch (i) {
    case 0: return <polyline {...w} points={`${x},${y + 18} ${x + 7},${y + 10} ${x + 13},${y + 14} ${x + 22},${y + 4}`} />
    case 1: return <g {...w}><circle cx={x + 11} cy={y + 7} r="5" /><path d={`M${x + 2} ${y + 21} q9 -10 18 0`} /></g>
    case 2: return <text x={x + 11} y={y + 18} textAnchor="middle" fontSize="19" fontWeight="700" fill="#fff" fontFamily="Arial, sans-serif">₽</text>
    case 3: return <g {...w}><rect x={x + 2} y={y + 6} width="18" height="14" rx="2" /><path d={`M${x + 2} ${y + 11} h18 M${x + 11} ${y + 6} v5`} /></g>
    case 4: return <g {...w}><circle cx={x + 11} cy={y + 11} r="5" /><circle cx={x + 11} cy={y + 11} r="9.5" strokeDasharray="4 3.5" /></g>
    case 5: return <g {...w}><path d={`M${x + 2} ${y + 4} h18 v11 h-10 l-5 5 v-5 h-3 z`} /></g>
    case 6: return <g {...w}><path d={`M${x + 2} ${y + 5} l2 2 l3 -3 M${x + 10} ${y + 6} h10 M${x + 2} ${y + 15} l2 2 l3 -3 M${x + 10} ${y + 16} h10`} /></g>
    default: return <g {...w}><circle cx={x + 11} cy={y + 11} r="9" /><path d={`M${x + 11} ${y + 2} v9 h9`} /></g>
  }
}

/** Окно базы клиента: строка заголовка, таблица и столбики графика. */
function ClientBase({ x, y, bars }: { x: number; y: number; bars: number[] }) {
  return (
    <g filter="url(#ph-shadow)">
      <rect x={x} y={y} width="104" height="74" rx="10" className={CARD} strokeWidth="1.5" />
      <rect x={x + 10} y={y + 10} width="40" height="6" rx="3" className={LINE} />
      {[0, 1, 2].map(r => <rect key={r} x={x + 10} y={y + 24 + r * 12} width="46" height="5" rx="2.5" className={LINE} />)}
      {bars.map((h, k) => (
        <rect key={k} x={x + 66 + k * 11} y={y + 62 - h} width="7" height={h} rx="2" fill="url(#ph-blue)" />
      ))}
    </g>
  )
}

export default function PartnersHeroArt({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 460 360" className={className} role="img" aria-label="Каталог решений: партнёр разворачивает решения в базах своих клиентов">
      <defs>
        <linearGradient id="ph-blue" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#60a5fa" />
          <stop offset="1" stopColor="#2563eb" />
        </linearGradient>
        {TILES.map((t, i) => (
          <linearGradient key={i} id={`ph-t${i}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={t.from} />
            <stop offset="1" stopColor={t.to} />
          </linearGradient>
        ))}
        <filter id="ph-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="4" stdDeviation="5" floodColor="#2563eb" floodOpacity="0.16" />
        </filter>
      </defs>

      <ellipse cx="235" cy="185" rx="215" ry="160" className={BG} />

      {/* Каталог: 2×4 плитки категорий */}
      <g filter="url(#ph-shadow)">
        <rect x="16" y="34" width="186" height="292" rx="16" className={CARD} strokeWidth="1.5" />
      </g>
      <text x="32" y="62" fontSize="15" fontWeight="700" fontFamily="Arial, sans-serif" className={TEXT}>Каталог решений</text>
      {TILES.map((t, i) => {
        const x = 30 + (i % 2) * 84
        const y = 76 + Math.floor(i / 2) * 60
        return (
          <g key={t.label}>
            <rect x={x} y={y} width="74" height="50" rx="10" fill={`url(#ph-t${i})`} />
            <Glyph i={i} x={x + 8} y={y + 7} />
            <text x={x + 8} y={y + 44} fontSize="10" fontWeight="700" fill="#fff" fontFamily="Arial, sans-serif">{t.label}</text>
          </g>
        )
      })}

      {/* Связи: каталог → партнёр → клиенты */}
      <g className="stroke-blue-300 dark:stroke-blue-400/50" strokeWidth="2.5" strokeDasharray="6 6" fill="none" strokeLinecap="round">
        <path d="M202 180 H236" />
        <path d="M296 166 C320 120 318 80 336 74" />
        <path d="M296 180 H336" />
        <path d="M296 194 C320 240 318 280 336 286" />
      </g>

      {/* Партнёр */}
      <g filter="url(#ph-shadow)">
        <circle cx="266" cy="180" r="32" fill="url(#ph-blue)" />
      </g>
      <circle cx="266" cy="170" r="9" fill="#fff" />
      <path d="M250 197 q16 -20 32 0" fill="#fff" />

      {/* Базы клиентов */}
      <ClientBase x={340} y={40} bars={[14, 24, 34]} />
      <ClientBase x={340} y={143} bars={[26, 18, 36]} />
      <ClientBase x={340} y={246} bars={[10, 28, 22]} />

      {/* Доход партнёра */}
      <g filter="url(#ph-shadow)">
        <rect x="226" y="236" width="62" height="28" rx="14" fill="#16a34a" />
        <rect x="226" y="276" width="62" height="28" rx="14" fill="#7c3aed" />
      </g>
      <text x="257" y="255" textAnchor="middle" fontSize="14" fontWeight="800" fill="#fff" fontFamily="Arial, sans-serif">15%</text>
      <text x="257" y="295" textAnchor="middle" fontSize="14" fontWeight="800" fill="#fff" fontFamily="Arial, sans-serif">40%</text>
    </svg>
  )
}
