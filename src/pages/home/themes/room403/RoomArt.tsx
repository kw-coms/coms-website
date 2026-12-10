import type { ReactNode } from 'react'

// The drawing of 복지관 403호: one wall of the room developed into a strip of seven 1200 x 1000 segments (door, whiteboard,
// long desk, monitor shelf, lit workstation, bookcase, exit). One style throughout: graphite line, a hatch for solids, orange
// only for annotations. It is decorative (aria-hidden by the caller) and carries no facts about the real room: every word the
// visitor needs is real text in the page; the few words drawn here are labels (room number, station names).
// Coordinates are segment-local (0..1200 x 0..1000). Ceiling 0-70, rail 70-84, wall to 800, baseboard 800-822, floor below.

import { SEG_COUNT, SEG_W, LEAD, WORLD_W, LAMPS } from './roomGeometry'

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }

function Defs() {
  return (
    <defs>
      <pattern id="rm-hatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="10" className="rm-hl" /></pattern>
      <pattern id="rm-hatch2" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="5" className="rm-hl" /></pattern>
      <linearGradient id="rm-spill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--rm-lamp)" stopOpacity="0.55" /><stop offset="1" stopColor="var(--rm-lamp)" stopOpacity="0" /></linearGradient>
      <linearGradient id="rm-floorfade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--rm-shadow)" stopOpacity="0.9" /><stop offset="1" stopColor="var(--rm-shadow)" stopOpacity="0" /></linearGradient>
      <linearGradient id="rm-cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--rm-lamp)" stopOpacity="0.4" /><stop offset="1" stopColor="var(--rm-lamp)" stopOpacity="0" /></linearGradient>
      <radialGradient id="rm-screenglow"><stop offset="0" stopColor="var(--rm-lamp)" stopOpacity="0.35" /><stop offset="1" stopColor="var(--rm-lamp)" stopOpacity="0" /></radialGradient>
    </defs>
  )
}

/** Wall, ceiling rail, baseboard and floor boards; identical in every segment so the seams do not show. */
function Frame({ i }: { i: number }) {
  const planks: ReactNode[] = []
  for (let k = 1; k <= 6; k++) {
    const y = 822 + 178 * (k / 6) ** 1.45
    planks.push(<line key={`p${k}`} x1={0} y1={y} x2={SEG_W} y2={y} className="rm-l3" />)
    const step = 150 + k * 26
    const off = ((i * 7 + k * 53) % step)
    const y0 = k === 1 ? 822 : 822 + 178 * ((k - 1) / 6) ** 1.45
    for (let x = -off; x < SEG_W; x += step) if (x > 0) planks.push(<line key={`j${k}-${x}`} x1={x} y1={y0} x2={x + (x - 600) * 0.03} y2={y} className="rm-l3" />)
  }
  return (
    <g>
      <rect x="0" y="0" width={SEG_W} height="822" className="rm-wall" />
      <rect x="0" y="0" width={SEG_W} height="70" className="rm-ceil" />
      <rect x="0" y="0" width={SEG_W} height="70" fill="url(#rm-hatch2)" opacity="0.5" />
      <rect x="0" y="70" width={SEG_W} height="14" className="rm-obj" />
      {Array.from({ length: 13 }, (_, k) => <line key={k} x1={k * 100} y1="70" x2={k * 100} y2="84" className="rm-l3" />)}
      <line x1="0" y1="640" x2={SEG_W} y2="640" className="rm-l3" />
      <rect x="0" y="800" width={SEG_W} height="22" className="rm-obj" />
      <rect x="0" y="822" width={SEG_W} height="178" className="rm-floor" />
      {planks}
      <rect x="0" y="822" width={SEG_W} height="60" fill="url(#rm-floorfade)" opacity="0.5" />
    </g>
  )
}

function Note({ x, y, children, anchor = 'start' }: { x: number; y: number; children: ReactNode; anchor?: 'start' | 'end' | 'middle' }) {
  return <text x={x} y={y} textAnchor={anchor} className="rm-note">{children}</text>
}
/** An orange leader: a line that inks in when its segment is reached, ending in a small ring on the object. */
function Leader({ d, ex, ey }: { d: string; ex: number; ey: number }) {
  return (
    <g>
      <path d={d} pathLength={1} className="rm-ac rm-ink" />
      <circle cx={ex} cy={ey} r="6" className="rm-ac rm-ring" />
    </g>
  )
}

function Pendant({ x, y }: { x: number; y: number }) {
  return (
    <g className="rm-sway" style={{ transformOrigin: `${x}px 84px` }}>
      <line x1={x} y1="84" x2={x} y2={y} className="rm-l" />
      <path d={`M${x - 70} ${y + 56} Q${x - 62} ${y} ${x} ${y} Q${x + 62} ${y} ${x + 70} ${y + 56} Z`} className="rm-obj rm-l" />
      <path d={`M${x - 70} ${y + 56} Q${x - 62} ${y} ${x} ${y}`} className="rm-l" fill="url(#rm-hatch)" opacity="0.5" />
      <ellipse cx={x} cy={y + 60} rx="24" ry="7" className="rm-bulb" />
    </g>
  )
}

/** Wavy marker strokes that stand for handwriting without saying anything. */
const scribble = (x: number, y: number, w: number, seed: number) => {
  let d = `M${x} ${y}`
  const n = Math.max(3, Math.round(w / 34))
  for (let k = 1; k <= n; k++) d += ` q${(w / n / 2).toFixed(0)} ${(hash(seed + k) * 12 - 6).toFixed(0)} ${(w / n).toFixed(0)} 0`
  return d
}

// ---------------------------------------------------------------- 0 door
function Door() {
  return (
    <g>
      <Frame i={0} />
      <rect x="640" y="104" width="240" height="64" className="rm-obj rm-l" />
      <rect x="652" y="114" width="216" height="44" className="rm-glass rm-lit" />
      <line x1="760" y1="114" x2="760" y2="158" className="rm-l2" />
      <rect x="620" y="150" width="280" height="650" className="rm-obj rm-l" />
      <rect x="640" y="170" width="240" height="630" className="rm-room" />
      <path d="M660 600 L860 600 L860 800 L660 800Z M660 560 L860 560" className="rm-l3" />
      <rect x="690" y="660" width="170" height="14" className="rm-l3 rm-nofill" />
      <g className="rm-leaf">
        <rect x="660" y="190" width="200" height="610" className="rm-obj rm-l" />
        <rect x="690" y="240" width="140" height="190" className="rm-glass rm-lit rm-l2" />
        <path d="M730 240 V430 M790 240 V430 M690 300 H830 M690 360 H830" className="rm-l3" />
        <rect x="690" y="480" width="140" height="130" className="rm-l2 rm-nofill" />
        <rect x="690" y="640" width="140" height="60" className="rm-l2 rm-nofill" />
        <rect x="660" y="738" width="200" height="62" fill="url(#rm-hatch2)" className="rm-l2" />
        <circle cx="838" cy="520" r="9" className="rm-obj rm-l" />
        <path d="M838 520 H812" className="rm-l" />
        {[220, 480, 740].map((y) => <rect key={y} x="660" y={y} width="7" height="30" className="rm-obj rm-l2" />)}
        <rect x="690" y="196" width="110" height="14" className="rm-obj rm-l2" />
      </g>
      <path d="M672 800 L848 800 L930 1000 L590 1000Z" fill="url(#rm-spill)" className="rm-spill" />
      <rect x="930" y="352" width="190" height="100" className="rm-obj rm-l" />
      <rect x="938" y="360" width="174" height="84" className="rm-l3 rm-nofill" />
      <circle cx="946" cy="368" r="2.5" className="rm-l" />
      <circle cx="1104" cy="436" r="2.5" className="rm-l" />
      <text x="1025" y="420" textAnchor="middle" className="rm-plate">403호</text>
      <text x="1025" y="438" textAnchor="middle" className="rm-plate2">COM’s</text>
      <rect x="930" y="500" width="22" height="34" className="rm-obj rm-l2" />
      <circle cx="941" cy="517" r="6" className="rm-l3 rm-nofill" />
      <Leader d="M1025 346 V270 H1090" ex={1025} ey={346} />
      <Note x={1100} y={276}>방 번호판</Note>
      <path d="M0 560 V800" className="rm-l3" />
    </g>
  )
}

// ---------------------------------------------------------------- 1 whiteboard
function Whiteboard() {
  return (
    <g>
      <Frame i={1} />
      <rect x="400" y="116" width="440" height="18" className="rm-obj rm-l" />
      <rect x="410" y="134" width="420" height="6" className="rm-bar" />
      <path d="M210 600 L1000 600" className="rm-l3" />
      <rect x="210" y="196" width="790" height="404" className="rm-obj rm-l" />
      <rect x="222" y="208" width="766" height="380" className="rm-board" />
      <rect x="222" y="208" width="766" height="380" className="rm-l3 rm-nofill" />
      <rect x="196" y="600" width="818" height="20" className="rm-obj rm-l" />
      {[300, 332, 364].map((x, k) => <rect key={x} x={x} y={603} width={26} height={9} rx="3" className={k === 1 ? 'rm-acfill' : 'rm-obj rm-l2'} />)}
      <rect x="470" y="602" width="46" height="13" rx="2" className="rm-obj rm-l2" />
      <path d="M610 208 V588" className="rm-l3" strokeDasharray="4 6" />
      <path d={scribble(250, 250, 300, 3)} className="rm-l2" />
      <path d={scribble(250, 290, 250, 8)} className="rm-l2" />
      <path d={scribble(250, 330, 280, 13)} className="rm-l2" />
      <path d={scribble(250, 400, 200, 21)} className="rm-l2" />
      <path d={scribble(250, 440, 260, 34)} className="rm-l2" />
      <path d={scribble(640, 250, 300, 40)} className="rm-l2" />
      <path d={scribble(640, 290, 180, 44)} className="rm-l2" />
      <rect x="650" y="350" width="150" height="110" transform="rotate(-3 725 405)" className="rm-note-paper" />
      <rect x="820" y="370" width="120" height="104" transform="rotate(2.5 880 422)" className="rm-note-paper" />
      <path d={scribble(668, 384, 110, 52)} className="rm-l2" transform="rotate(-3 725 405)" />
      <path d={scribble(668, 412, 80, 61)} className="rm-l2" transform="rotate(-3 725 405)" />
      <path d="M270 520 q60 -50 120 -8 t110 -6 t120 4 t110 -4" pathLength={1} className="rm-ac rm-marker" />
      <circle cx="725" cy="360" r="5" className="rm-acfill" /><circle cx="880" cy="380" r="5" className="rm-acfill" />
      <g>
        <circle cx="1100" cy="190" r="48" className="rm-obj rm-l" />
        <circle cx="1100" cy="190" r="40" className="rm-l3 rm-nofill" />
        {Array.from({ length: 12 }, (_, k) => <line key={k} x1={1100 + 34 * Math.sin((k * Math.PI) / 6)} y1={190 - 34 * Math.cos((k * Math.PI) / 6)} x2={1100 + 40 * Math.sin((k * Math.PI) / 6)} y2={190 - 40 * Math.cos((k * Math.PI) / 6)} className="rm-l2" />)}
        <line x1="1100" y1="190" x2="1100" y2="162" className="rm-l" />
        <line x1="1100" y1="190" x2="1118" y2="200" className="rm-l" />
      </g>
      <Leader d="M900 196 V150 H800" ex={900} ey={196} />
      <Note x={790} y={156} anchor="end">화이트보드</Note>
    </g>
  )
}

// ---------------------------------------------------------------- 2 long desk
function Laptop({ x, w }: { x: number; w: number }) {
  return (
    <g>
      <path d={`M${x} 556 L${x + 12} 438 H${x + w - 12} L${x + w} 556Z`} className="rm-obj rm-l" />
      <circle cx={x + w / 2} cy={500} r="9" className="rm-l3 rm-nofill" />
      <rect x={x - 12} y="556" width={w + 24} height="8" className="rm-obj rm-l2" />
    </g>
  )
}
function LongDesk() {
  return (
    <g>
      <Frame i={2} />
      <g className="rm-win">
        <clipPath id="rm-wclip"><rect x="712" y="162" width="356" height="296" /></clipPath>
        <rect x="700" y="150" width="380" height="320" className="rm-obj rm-l" />
        <g clipPath="url(#rm-wclip)">
          <rect x="712" y="162" width="356" height="296" className="rm-sky" />
          <g className="rm-ext" style={{ ['--ox' as string]: '2400' }}>
            <path d="M640 458 V360 H700 V300 H760 V400 H800 V330 H880 V458Z M900 458 V280 H960 V240 H1010 V458Z M1030 458 V350 H1090 V458Z" className="rm-skyline" />
            {[320, 340, 390, 420].map((y, k) => <rect key={y} x={720 + k * 40 + (k % 2) * 8} y={y} width="10" height="12" className="rm-pane" />)}
            <circle cx="810" cy="214" r="22" className="rm-sun" />
          </g>
        </g>
        <path d="M890 150 V470 M700 310 H1080" className="rm-l" />
        <rect x="690" y="470" width="400" height="14" className="rm-obj rm-l" />
      </g>
      <path d="M130 584 H1070 V800" className="rm-l3" />
      <rect x="100" y="560" width="1000" height="26" className="rm-obj rm-l" />
      <rect x="100" y="560" width="1000" height="26" fill="url(#rm-hatch2)" opacity="0.4" />
      <path d="M140 586 V800 M1060 586 V800" className="rm-l" />
      <rect x="150" y="590" width="660" height="70" className="rm-l3 rm-nofill" />
      <rect x="820" y="590" width="240" height="210" className="rm-obj rm-l2" />
      {[600, 660, 720].map((y) => <g key={y}><rect x="832" y={y} width="216" height="52" className="rm-l3 rm-nofill" /><line x1="906" y1={y + 26} x2="974" y2={y + 26} className="rm-l" /></g>)}
      <path d="M270 560 V500 Q270 430 320 430 H370 Q420 430 420 500 V560" className="rm-obj rm-l" />
      <path d="M690 560 V500 Q690 430 740 430 H790 Q840 430 840 500 V560" className="rm-obj rm-l" transform="translate(-470 0)" opacity="0" />
      <Laptop x={170} w={190} />
      <Laptop x={470} w={190} />
      <rect x="400" y="518" width="30" height="40" rx="3" className="rm-obj rm-l2" /><path d="M430 530 q14 0 14 12 t-14 12" className="rm-l2" />
      <rect x="820" y="540" width="70" height="20" className="rm-obj rm-l2" /><rect x="826" y="528" width="58" height="12" className="rm-obj rm-l2" />
      <g>
        <ellipse cx="960" cy="556" rx="44" ry="7" className="rm-obj rm-l2" />
        <path d="M960 552 L1000 430 L930 340" className="rm-l" /><circle cx="1000" cy="430" r="5" className="rm-obj rm-l2" />
        <path d="M900 320 L970 322 L950 360 L920 354Z" className="rm-obj rm-l" />
      </g>
      <path d="M130 800 L100 830 M1070 800 L1100 830" className="rm-l3" />
      <Pendant x={330} y={190} />
      <ellipse cx="620" cy="868" rx="470" ry="20" fill="var(--rm-shadow)" opacity="0.5" />
      <Leader d="M600 440 V380 H520" ex={600} ey={440} />
      <Note x={510} y={386} anchor="end">공용 책상</Note>
    </g>
  )
}

// ---------------------------------------------------------------- 3 monitors
function Screen({ x, y, w, h, seed }: { x: number; y: number; w: number; h: number; seed: number }) {
  const rows = Array.from({ length: 4 }, (_, k) => k)
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="8" className="rm-obj rm-l" />
      <rect x={x + 12} y={y + 12} width={w - 24} height={h - 24} className="rm-screen" />
      <rect x={x + 12} y={y + 12} width={w - 24} height="22" className="rm-l3 rm-nofill" />
      {[0, 1, 2].map((k) => <circle key={k} cx={x + 26 + k * 14} cy={y + 23} r="3.4" className="rm-l3 rm-nofill" />)}
      {rows.map((k) => <rect key={k} x={x + 26} y={y + 52 + k * 26} width={(w - 120) * (0.4 + hash(seed + k) * 0.55)} height="9" rx="2" className="rm-l2 rm-nofill" />)}
      <rect x={x + w - 96} y={y + 48} width="70" height={h - 100} className="rm-l3 rm-nofill" />
      <path d={`M${x + w - 90} ${y + h - 70} l14 -18 l14 8 l16 -26 l14 12 l12 -10`} className="rm-ac rm-ink" pathLength={1} />
      <rect x={x + 26} y={y + h - 42} width="9" height="14" className="rm-acfill rm-cursor" />
    </g>
  )
}
function Monitors() {
  return (
    <g>
      <Frame i={3} />
      <rect x="90" y="650" width="1020" height="22" className="rm-obj rm-l" />
      <rect x="90" y="650" width="1020" height="22" fill="url(#rm-hatch2)" opacity="0.4" />
      {[160, 600, 1040].map((x) => <path key={x} d={`M${x} 672 V730 H${x + 30}`} className="rm-l2" />)}
      <Screen x={110} y={300} w={320} h={220} seed={4} />
      <Screen x={470} y={250} w={330} h={250} seed={9} />
      <Screen x={840} y={310} w={260} h={190} seed={15} />
      {[270, 635, 970].map((x, k) => <g key={x}><path d={`M${x - 14} 650 L${x - 24} ${[520, 500, 500][k]} H${x + 24} L${x + 14} 650Z`} className="rm-obj rm-l2" /><rect x={x - 54} y="638" width="108" height="12" className="rm-obj rm-l" /></g>)}
      <path d="M180 672 q-6 70 20 90 M760 672 q6 60 -14 100" className="rm-l3" />
      <g>
        <path d="M1050 650 L1040 590 H1100 L1090 650Z" className="rm-obj rm-l" />
        <path d="M1070 590 q-34 -40 -50 -70 M1070 590 q4 -60 -4 -100 M1070 590 q36 -30 54 -64" className="rm-l" />
      </g>
      <rect x="110" y="610" width="130" height="40" className="rm-obj rm-l2" /><circle cx="130" cy="630" r="4" className="rm-acfill" />
      <rect x="116" y="800" width="980" height="0" />
      <Leader d="M620 250 V196 H720" ex={620} ey={250} />
      <Note x={730} y={202}>부원 작품</Note>
    </g>
  )
}

// ---------------------------------------------------------------- 4 workstation
function Workstation() {
  return (
    <g>
      <Frame i={4} />
      <rect x="40" y="680" width="1120" height="28" className="rm-obj rm-l" />
      <rect x="40" y="680" width="1120" height="28" fill="url(#rm-hatch2)" opacity="0.4" />
      <path d="M90 708 V800 M1110 708 V800" className="rm-l" />
      <rect x="110" y="730" width="980" height="0" />
      <g className="rm-armlamp">
        <rect x="1010" y="664" width="90" height="16" className="rm-obj rm-l" />
        <path d="M1055 664 L1090 440 L860 270" className="rm-l" />
        <circle cx="1090" cy="440" r="7" className="rm-obj rm-l2" /><circle cx="860" cy="270" r="7" className="rm-obj rm-l2" />
        <path d="M898 232 L780 262 L820 318 L924 286Z" className="rm-obj rm-l" />
        <ellipse cx="858" cy="300" rx="38" ry="9" className="rm-bulb" transform="rotate(-14 858 300)" />
      </g>
      <rect x="130" y="620" width="70" height="60" className="rm-obj rm-l2" /><path d="M200 640 q22 0 22 20 t-22 20" className="rm-l2" />
      <Leader d="M780 262 H690" ex={780} ey={262} />
      <Note x={680} y={268} anchor="end">작업등</Note>
      <ellipse cx="600" cy="870" rx="520" ry="20" fill="var(--rm-shadow)" opacity="0.5" />
    </g>
  )
}

// ---------------------------------------------------------------- 5 bookcase
function Bookcase() {
  const shelves = [196, 316, 436, 556, 676]
  const books: ReactNode[] = []
  shelves.forEach((top, s) => {
    let x = 144
    let k = 0
    while (x < 1040) {
      const w = 16 + Math.floor(hash(s * 50 + k) * 26)
      const h = 70 + Math.floor(hash(s * 90 + k + 3) * 40)
      const lean = hash(s * 31 + k) > 0.93
      if (x + w > 1052) break
      books.push(
        <g key={`${s}-${k}`} transform={lean ? `rotate(-9 ${x} ${top + 116})` : undefined}>
          <rect x={x} y={top + 116 - h} width={w} height={h} className="rm-obj rm-l2" />
          <line x1={x + 4} y1={top + 116 - h + 14} x2={x + w - 4} y2={top + 116 - h + 14} className="rm-l3" />
          {hash(s * 7 + k) > 0.8 && <line x1={x + 4} y1={top + 116 - h + 26} x2={x + w - 4} y2={top + 116 - h + 26} className="rm-ac" />}
          {hash(s * 17 + k) > 0.55 && <line x1={x + w / 2} y1={top + 116 - h + 40} x2={x + w / 2} y2={top + 116 - 14} className="rm-l3" />}
        </g>,
      )
      x += w + 1 + (hash(s + k * 3) > 0.9 ? 24 : 0)
      k++
    }
  })
  return (
    <g>
      <Frame i={5} />
      <rect x="110" y="170" width="950" height="636" className="rm-obj rm-l" />
      <rect x="126" y="186" width="918" height="604" className="rm-room2" />
      {shelves.map((t) => <rect key={t} x="126" y={t + 116} width="918" height="10" className="rm-obj rm-l2" />)}
      {books}
      <path d="M1080 800 V170 L1110 170 V800" className="rm-l3" />
      <rect x="1090" y="620" width="90" height="180" className="rm-obj rm-l2" />
      <circle cx="1135" cy="610" r="30" className="rm-obj rm-l2" /><path d="M1135 580 V640 M1105 610 H1165" className="rm-l3" />
      <Pendant x={600} y={170} />
      <Leader d="M110 400 H60 V320" ex={110} ey={400} />
      <Note x={30} y={310}>서가</Note>
      <ellipse cx="600" cy="868" rx="500" ry="20" fill="var(--rm-shadow)" opacity="0.5" />
    </g>
  )
}

// ---------------------------------------------------------------- 6 exit
function Exit() {
  return (
    <g>
      <Frame i={6} />
      <rect x="500" y="170" width="280" height="630" className="rm-obj rm-l" />
      <rect x="520" y="190" width="240" height="610" className="rm-out" />
      <g className="rm-leaf2">
        <path d="M520 190 L650 214 V780 L520 800Z" className="rm-obj rm-l" />
        <path d="M545 250 L626 266 V410 L545 400Z" className="rm-glass rm-lit rm-l2" />
        <circle cx="632" cy="520" r="8" className="rm-obj rm-l" />
      </g>
      <path d="M650 800 L770 800 L860 1000 L560 1000Z" fill="url(#rm-spill)" opacity="0.7" />
      <rect x="500" y="110" width="280" height="44" className="rm-obj rm-l" />
      <text x="640" y="140" textAnchor="middle" className="rm-exit">EXIT</text>
      <g>
        <rect x="860" y="230" width="290" height="400" transform="rotate(1.2 1005 430)" className="rm-paper rm-l" />
        <g transform="rotate(1.2 1005 430)">
          <rect x="884" y="254" width="242" height="34" className="rm-l3 rm-nofill" />
          {Array.from({ length: 9 }, (_, k) => <line key={k} x1="884" y1={322 + k * 34} x2="1126" y2={322 + k * 34} className="rm-l3" />)}
          <line x1="980" y1="296" x2="980" y2="600" className="rm-l3" />
          {[0, 1, 2, 3, 4].map((k) => <path key={k} d={scribble(992, 316 + k * 34, 60 + hash(k + 70) * 80, 80 + k)} className="rm-l2" />)}
          {[0, 1, 2].map((k) => <path key={k} d={`M892 ${320 + k * 34} l8 8 l14 -16`} className="rm-ac rm-ink" pathLength={1} />)}
        </g>
        <circle cx="1005" cy="238" r="6" className="rm-acfill" />
        <path d="M1130 600 q40 40 10 90 l-6 -4" className="rm-l2" />
        <rect x="1128" y="590" width="10" height="46" rx="3" transform="rotate(-18 1133 612)" className="rm-obj rm-l2" />
      </g>
      <rect x="300" y="540" width="160" height="260" className="rm-l3 rm-nofill" />
      <Leader d="M780 300 H850" ex={780} ey={300} />
    </g>
  )
}

const SEGMENTS = [Door, Whiteboard, LongDesk, Monitors, Workstation, Bookcase, Exit]

/** The whole strip: seven segments side by side. `seen` marks the segments whose orange lines have inked in. */
export function RoomWorld({ seen }: { seen: boolean[] }) {
  return (
    <svg className="rm-art" viewBox={`0 0 ${WORLD_W} 1000`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <Defs />
      <g transform={`translate(${LEAD - SEG_W} 0)`}><Frame i={7} /></g>
      {SEGMENTS.map((Seg, i) => <g key={i} className={`rm-seg rm-seg${i}${seen[i] ? ' is-in' : ''}`} transform={`translate(${LEAD + i * SEG_W} 0)`}><Seg /></g>)}
    </svg>
  )
}

/** One segment as a header picture for the phone and for calm modes: the same drawing, cropped to the furniture, with its light baked in. */
export function StationArt({ index }: { index: number }) {
  const Seg = SEGMENTS[index]
  const lamp = LAMPS[index]
  return (
    <svg className="rm-art rm-art--still" viewBox="0 70 1200 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <Defs />
      <g className="rm-seg is-in"><Seg /></g>
      <path className="rm-bake" d={`M${lamp.x - 40} ${lamp.y} L${lamp.x - lamp.w / 2} ${lamp.y + lamp.len} L${lamp.x + lamp.w / 2} ${lamp.y + lamp.len} L${lamp.x + 40} ${lamp.y}Z`} fill="url(#rm-cone)" />
    </svg>
  )
}

/** The plan of the room for the minimap: the same stations from above, door at the lower left. */
export function RoomPlan() {
  return (
    <svg className="rm-plan" viewBox="0 0 216 144" aria-hidden="true" focusable="false">
      <rect x="6" y="6" width="204" height="132" className="rm-l" fill="none" />
      <path d="M6 108 H24" className="rm-wall-gap" />
      <path d="M24 138 a18 18 0 0 1 0 -30" className="rm-l3" fill="none" />
      <rect x="22" y="9" width="46" height="7" className="rm-obj rm-l2" />
      <rect x="84" y="28" width="52" height="14" className="rm-obj rm-l2" />
      <rect x="150" y="9" width="52" height="10" className="rm-obj rm-l2" />
      <rect x="168" y="96" width="30" height="20" className="rm-obj rm-l2" />
      <rect x="84" y="124" width="52" height="10" className="rm-obj rm-l2" />
      <rect x="9" y="64" width="9" height="40" className="rm-obj rm-l2" />
      <path d="M36 36 H108 H180 V108 H108 H36" className="rm-route" fill="none" />
    </svg>
  )
}
