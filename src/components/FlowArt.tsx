/**
 * Иллюстрации блока «Как мы работаем» (#1095): три сцены одного стиля —
 * мягкое пятно фона, синие карточки, акцент (галочка, бейдж «ИИ»).
 * Рисованы inline-SVG: без лишних запросов, резкие на любом экране,
 * цвета фона и карточек следуют тёмной теме через классы Tailwind.
 */
export type FlowArtKind = 'brief' | 'build' | 'result' | 'integrations' | 'hosting' | 'security' | 'ai'

const BG = 'fill-blue-100/70 dark:fill-blue-500/10'
const CARD = 'fill-white dark:fill-slate-800 stroke-blue-200 dark:stroke-blue-500/40'
const LINE = 'fill-blue-200 dark:fill-blue-400/40'

function Defs() {
  return (
    <defs>
      <linearGradient id="fa-blue" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#60a5fa" />
        <stop offset="1" stopColor="#2563eb" />
      </linearGradient>
      <linearGradient id="fa-violet" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#a78bfa" />
        <stop offset="1" stopColor="#7c3aed" />
      </linearGradient>
      <linearGradient id="fa-green" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#4ade80" />
        <stop offset="1" stopColor="#16a34a" />
      </linearGradient>
      <filter id="fa-shadow" x="-20%" y="-20%" width="140%" height="150%">
        <feDropShadow dx="0" dy="4" stdDeviation="5" floodColor="#2563eb" floodOpacity="0.16" />
      </filter>
    </defs>
  )
}

/** Три коротких штриха — «искры» вокруг акцента. */
function Sparks({ x, y, cls }: { x: number; y: number; cls: string }) {
  return (
    <g className={cls} strokeWidth="3" strokeLinecap="round">
      <line x1={x} y1={y + 2} x2={x + 1} y2={y - 8} />
      <line x1={x + 9} y1={y + 6} x2={x + 16} y2={y - 1} />
      <line x1={x + 13} y1={y + 15} x2={x + 22} y2={y + 12} />
    </g>
  )
}

/** 01 — человек и сообщение с задачей. */
function Brief() {
  return (
    <>
      <ellipse cx="120" cy="82" rx="104" ry="62" className={BG} />
      <Sparks x={182} y={20} cls="stroke-blue-500" />
      <g filter="url(#fa-shadow)">
        <path d="M92 34h80a12 12 0 0 1 12 12v40a12 12 0 0 1-12 12h-58l-14 13v-13h-8a12 12 0 0 1-12-12V46a12 12 0 0 1 12-12z" className={CARD} strokeWidth="2.5" />
      </g>
      <rect x="96" y="50" width="54" height="6" rx="3" className="fill-blue-400" />
      <rect x="96" y="63" width="42" height="6" rx="3" className={LINE} />
      <rect x="96" y="76" width="30" height="6" rx="3" className={LINE} />
      <circle cx="164" cy="78" r="12" fill="url(#fa-blue)" />
      <path d="m158 78 4.5 4.5 8-8.5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="58" cy="92" r="15" fill="url(#fa-blue)" />
      <path d="M30 136c0-18 12.5-29 28-29s28 11 28 29z" fill="url(#fa-blue)" />
    </>
  )
}

/** 02 — ноутбук с настройками и бейдж «ИИ». */
function Build() {
  return (
    <>
      <ellipse cx="120" cy="84" rx="104" ry="60" className={BG} />
      <g filter="url(#fa-shadow)">
        <rect x="46" y="40" width="140" height="88" rx="8" fill="url(#fa-blue)" />
        <rect x="53" y="47" width="126" height="74" rx="4" className="fill-white dark:fill-slate-800" />
        <path d="M32 128h168l-6 9a6 6 0 0 1-5 3H43a6 6 0 0 1-5-3z" fill="url(#fa-blue)" />
      </g>
      <g transform="translate(78 84)" className="fill-blue-500">
        <circle r="11" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
          <rect key={a} x="-3.5" y="-16" width="7" height="8" rx="1.5" transform={`rotate(${a})`} />
        ))}
        <circle r="4.5" className="fill-white dark:fill-slate-800" />
      </g>
      <rect x="102" y="64" width="54" height="5" rx="2.5" className={LINE} />
      <rect x="102" y="78" width="30" height="5" rx="2.5" className={LINE} />
      <rect x="102" y="92" width="30" height="5" rx="2.5" className={LINE} />
      <rect x="138" y="74" width="24" height="13" rx="6.5" className="fill-blue-500" />
      <circle cx="155.5" cy="80.5" r="4.5" fill="#fff" />
      <rect x="138" y="90" width="24" height="13" rx="6.5" className="fill-blue-500" />
      <circle cx="155.5" cy="96.5" r="4.5" fill="#fff" />
      <Sparks x={204} y={8} cls="stroke-violet-500" />
      <g filter="url(#fa-shadow)">
        <rect x="158" y="14" width="50" height="40" rx="10" fill="url(#fa-violet)" />
      </g>
      <text x="183" y="44" textAnchor="middle" fill="#fff" fontFamily="system-ui, sans-serif" fontWeight="800" fontSize="19">ИИ</text>
      <path d="M172 20l1.4 3.6 3.6 1.4-3.6 1.4-1.4 3.6-1.4-3.6-3.6-1.4 3.6-1.4z M193 20l1.4 3.6 3.6 1.4-3.6 1.4-1.4 3.6-1.4-3.6-3.6-1.4 3.6-1.4z" fill="#fff" opacity="0.9" />
    </>
  )
}

/** 03 — готовое приложение: графики, чек-лист, зелёная галочка. */
function Result() {
  return (
    <>
      <ellipse cx="120" cy="84" rx="104" ry="60" className={BG} />
      <g filter="url(#fa-shadow)">
        <rect x="40" y="22" width="150" height="112" rx="10" className={CARD} strokeWidth="2.5" />
      </g>
      <path d="M40 32a10 10 0 0 1 10-10h130a10 10 0 0 1 10 10v8H40z" fill="url(#fa-blue)" />
      <circle cx="52" cy="31" r="2.6" fill="#fff" /><circle cx="61" cy="31" r="2.6" fill="#fff" /><circle cx="70" cy="31" r="2.6" fill="#fff" />
      <rect x="50" y="48" width="70" height="38" rx="6" className="fill-blue-50 dark:fill-blue-500/10" />
      <rect x="60" y="70" width="8" height="8" rx="2" className="fill-blue-500" />
      <rect x="73" y="64" width="8" height="14" rx="2" className="fill-blue-500" />
      <rect x="86" y="58" width="8" height="20" rx="2" className="fill-blue-500" />
      <rect x="99" y="54" width="8" height="24" rx="2" className="fill-blue-500" />
      <rect x="126" y="48" width="54" height="38" rx="6" className="fill-blue-50 dark:fill-blue-500/10" />
      <circle cx="153" cy="67" r="11" fill="none" className="stroke-blue-500" strokeWidth="7" />
      <rect x="50" y="94" width="96" height="30" rx="6" className="fill-blue-50 dark:fill-blue-500/10" />
      <rect x="56" y="99" width="8" height="8" rx="2" className="fill-green-500" />
      <rect x="56" y="111" width="8" height="8" rx="2" className="fill-green-500" />
      <rect x="70" y="101" width="58" height="4" rx="2" className={LINE} />
      <rect x="70" y="113" width="44" height="4" rx="2" className={LINE} />
      <Sparks x={200} y={86} cls="stroke-green-500" />
      <g filter="url(#fa-shadow)">
        <circle cx="180" cy="118" r="20" fill="url(#fa-green)" stroke="#fff" strokeWidth="4" />
      </g>
      <path d="m170 118 7 7 13-14" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    </>
  )
}

const SCENES = { brief: Brief, build: Build, result: Result, integrations: Integrations, hosting: Hosting, security: Security, ai: Chip3d }

export default function FlowArt({ kind }: { kind: FlowArtKind }) {
  const Scene = SCENES[kind]
  return (
    <svg viewBox="0 0 240 150" className="w-full h-auto" role="presentation" aria-hidden="true">
      <Defs />
      <Scene />
    </svg>
  )
}

/** Плашка с подписью (1С, Б24, CRM…) для схемы интеграций. */
function Chip({ x, y, w, label, cls = 'fill-blue-600 dark:fill-blue-400' }: { x: number; y: number; w: number; label: string; cls?: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height="28" rx="8" className={CARD} strokeWidth="1.5" filter="url(#fa-shadow)" />
      <text x={x + w / 2} y={y + 19} textAnchor="middle" className={cls} fontFamily="system-ui, sans-serif" fontWeight="800" fontSize="14">{label}</text>
    </g>
  )
}

/** Интеграции: связующее звено в центре и системы вокруг. */
function Integrations() {
  return (
    <>
      <ellipse cx="120" cy="78" rx="104" ry="62" className={BG} />
      <Sparks x={200} y={14} cls="stroke-blue-500" />
      <g className="stroke-blue-300 dark:stroke-blue-500/50" strokeWidth="2.5" fill="none" strokeLinecap="round">
        <path d="M76 42h20v20" /><path d="M164 42h-20v20" /><path d="M76 112h20V92" /><path d="M164 112h-20V92" /><path d="M120 98v18" />
      </g>
      <Chip x={30} y={28} w={46} label="1С" />
      <Chip x={164} y={28} w={50} label="Б24" />
      <Chip x={26} y={98} w={50} label="CRM" />
      <Chip x={164} y={98} w={50} label="ERP" cls="fill-violet-600 dark:fill-violet-400" />
      <Chip x={104} y={116} w={32} label="•••" />
      <g filter="url(#fa-shadow)"><rect x="96" y="54" width="48" height="44" rx="10" className={CARD} strokeWidth="1.5" /></g>
      <g transform="translate(120 76) rotate(-45)" fill="none" className="stroke-blue-500" strokeWidth="4">
        <rect x="-15" y="-6" width="16" height="12" rx="6" />
        <rect x="-1" y="-6" width="16" height="12" rx="6" />
      </g>
    </>
  )
}

/** Размещение: облако или свои серверы. */
function Hosting() {
  return (
    <>
      <ellipse cx="120" cy="80" rx="108" ry="58" className={BG} />
      <Sparks x={196} y={18} cls="stroke-blue-500" />
      <path transform="translate(-8 0)" d="M38 104a20 20 0 0 1 2-40 26 26 0 0 1 49-6 18 18 0 0 1 14 34 12 12 0 0 1-9 12z" className="fill-white dark:fill-slate-800 stroke-blue-400" strokeWidth="3" filter="url(#fa-shadow)" />
      <text x="124" y="86" textAnchor="middle" className="fill-slate-600 dark:fill-slate-300" fontFamily="system-ui, sans-serif" fontWeight="700" fontSize="13">или</text>
      {[40, 66, 92].map((y) => (
        <g key={y} filter="url(#fa-shadow)">
          <rect x="146" y={y} width="66" height="22" rx="6" className={CARD} strokeWidth="2" />
          <rect x="154" y={y + 7} width="24" height="3" rx="1.5" className={LINE} />
          <rect x="154" y={y + 13} width="16" height="3" rx="1.5" className={LINE} />
          <circle cx="194" cy={y + 11} r="3" className="fill-blue-300" />
          <circle cx="203" cy={y + 11} r="3" className="fill-blue-500" />
        </g>
      ))}
    </>
  )
}

/** Безопасность: щит с замком и зелёная галочка. */
function Security() {
  return (
    <>
      <ellipse cx="120" cy="80" rx="100" ry="60" className={BG} />
      <Sparks x={184} y={14} cls="stroke-blue-500" />
      <path d="M120 14l46 16v38c0 32-20 54-46 66-26-12-46-34-46-66V30z" className="fill-white dark:fill-slate-800" stroke="url(#fa-blue)" strokeWidth="6" strokeLinejoin="round" filter="url(#fa-shadow)" />
      <path d="M108 70v-8a12 12 0 0 1 24 0v8" fill="none" className="stroke-blue-500" strokeWidth="5" />
      <rect x="100" y="68" width="40" height="32" rx="6" fill="url(#fa-blue)" />
      <circle cx="120" cy="82" r="4" fill="#fff" /><rect x="118" y="84" width="4" height="8" rx="2" fill="#fff" />
      <Sparks x={170} y={94} cls="stroke-green-500" />
      <g filter="url(#fa-shadow)"><circle cx="160" cy="116" r="17" fill="url(#fa-green)" stroke="#fff" strokeWidth="3.5" /></g>
      <path d="m152 116 6 6 10-11" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  )
}

/** ИИ: микросхема с подписью. */
function Chip3d() {
  const pins = [-24, -8, 8, 24]
  return (
    <>
      <ellipse cx="120" cy="78" rx="100" ry="60" className={BG} />
      <Sparks x={186} y={14} cls="stroke-blue-500" />
      <g className="fill-blue-400">
        {pins.map((p) => (
          <g key={p}>
            <rect x={116 + p} y="22" width="8" height="18" rx="3" />
            <rect x={116 + p} y="116" width="8" height="18" rx="3" />
            <rect x="64" y={74 + p} width="18" height="8" rx="3" />
            <rect x="158" y={74 + p} width="18" height="8" rx="3" />
          </g>
        ))}
      </g>
      <g filter="url(#fa-shadow)"><rect x="78" y="36" width="84" height="84" rx="16" className="fill-white dark:fill-slate-800 stroke-blue-300 dark:stroke-blue-500/60" strokeWidth="3" /></g>
      <text x="120" y="89" textAnchor="middle" fill="url(#fa-blue)" fontFamily="system-ui, sans-serif" fontWeight="900" fontSize="30">ИИ</text>
    </>
  )
}
