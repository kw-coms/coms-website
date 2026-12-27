import type { ReactNode } from 'react'

// The drawing of 복지관 403호: one wall of the room developed into a strip of seven 1200 x 1000 segments (door, whiteboard,
// long desk, monitor shelf, lit workstation, bookcase, exit). One style throughout: graphite line, a hatch for solids, orange
// only for annotations. It is decorative (aria-hidden by the caller) and carries no facts about the real room: every word the
// visitor needs is real text in the page; the few words drawn here are labels (room number, station names).
// Coordinates are segment-local (0..1200 x 0..1000). Ceiling 0-70, rail 70-84, wall to 800, baseboard 800-822, floor below.

import { SEG_W, LEAD, WORLD_W, WORLD_H, LAMPS, SCREENS, segX } from './roomGeometry'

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

/** A thing in the room that can be clicked to go there. Invisible until hovered, when it shows where it leads. The page binds the click. */
function Go({ to, x, y, w, h, label }: { to: string; x: number; y: number; w: number; h: number; label: string }) {
  return (
    <g className="rm-go" data-go={to}>
      <rect x={x} y={y} width={w} height={h} className="rm-hit" />
      <text x={x + w / 2} y={y + h + 34} textAnchor="middle" className="rm-hint">{label}</text>
    </g>
  )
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
      <rect x="930" y="352" width="190" height="100" className="rm-door-sign rm-obj rm-l" />
      <rect x="938" y="360" width="174" height="84" className="rm-door-sign-inner rm-l3 rm-nofill" />
      <circle cx="946" cy="368" r="2.5" className="rm-l" />
      <circle cx="1104" cy="436" r="2.5" className="rm-l" />
      <text x="1025" y="420" textAnchor="middle" className="rm-plate">403호</text>
      <text x="1025" y="438" textAnchor="middle" className="rm-plate2">COM’s</text>
      <rect x="930" y="500" width="22" height="34" className="rm-obj rm-l2" />
      <circle cx="941" cy="517" r="6" className="rm-l3 rm-nofill" />
      <Leader d="M1025 346 V292" ex={1025} ey={346} />
      <Note x={1025} y={278} anchor="middle">방 번호판</Note>
      <Go to="rm-now" x={620} y={150} w={280} h={650} label="안으로 들어가기" />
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
      <path d="M236 586 q60 -10 120 -3 t110 2 t120 -2 t110 3" pathLength={1} className="rm-ac rm-marker" />
      <path d={scribble(630, 556, 200, 91)} className="rm-l3" />
      <path d={scribble(236, 560, 150, 92)} className="rm-l3" />
      <g>
        <circle cx="1100" cy="190" r="48" className="rm-obj rm-l" />
        <circle cx="1100" cy="190" r="40" className="rm-l3 rm-nofill" />
        {Array.from({ length: 12 }, (_, k) => <line key={k} x1={1100 + 34 * Math.sin((k * Math.PI) / 6)} y1={190 - 34 * Math.cos((k * Math.PI) / 6)} x2={1100 + 40 * Math.sin((k * Math.PI) / 6)} y2={190 - 40 * Math.cos((k * Math.PI) / 6)} className="rm-l2" />)}
        <line x1="1100" y1="190" x2="1100" y2="162" className="rm-l" />
        <line x1="1100" y1="190" x2="1118" y2="200" className="rm-l" />
      </g>
      <Leader d="M900 196 V150 H800" ex={900} ey={196} />
      <Note x={790} y={156} anchor="end">화이트보드</Note>
      <Go to="rm-now" x={196} y={196} w={818} h={424} label="지금" />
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
      <g>
        <rect x="124" y="124" width="480" height="270" className="rm-paper rm-l" />
        <path d="M150 168 H300 M150 214 H570 M150 254 H570 M150 294 H570 M150 334 H570" className="rm-l3" />
        <circle cx="364" cy="124" r="6" className="rm-acfill" />
      </g>
      <Pendant x={684} y={186} />
      <ellipse cx="620" cy="868" rx="470" ry="20" fill="var(--rm-shadow)" opacity="0.5" />
      <Leader d="M140 700 H80 V730" ex={140} ey={700} />
      <Note x={24} y={760}>공용 책상</Note>
      <Go to="rm-term" x={100} y={430} w={1000} h={370} label="이번 학기" />
    </g>
  )
}

// ---------------------------------------------------------------- 3 monitors
function Screen({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="8" className="rm-obj rm-l" />
      <rect x={x + 12} y={y + 12} width={w - 24} height={h - 24} className="rm-screen" />
      <rect x={x + 12} y={y + 12} width={w - 24} height="22" className="rm-l3 rm-nofill" />
      {[0, 1, 2].map((k) => <circle key={k} cx={x + 26 + k * 14} cy={y + 23} r="3.4" className="rm-l3 rm-nofill" />)}

    </g>
  )
}
function Monitors() {
  return (
    <g>
      <Frame i={3} />
      <rect x="40" y="650" width="1120" height="22" className="rm-obj rm-l" />
      <rect x="40" y="650" width="1120" height="22" fill="url(#rm-hatch2)" opacity="0.4" />
      {[110, 600, 1090].map((x) => <path key={x} d={`M${x} 672 V730 H${x + 30}`} className="rm-l2" />)}
      {SCREENS.map((sc, k) => <Screen key={k} x={sc.x - segX(3, 0)} y={sc.y} w={sc.w} h={sc.h} />)}
      {SCREENS.map((sc, k) => {
        const x = sc.x - segX(3, 0) + sc.w / 2
        return <g key={k}><path d={`M${x - 16} 650 L${x - 26} ${sc.y + sc.h} H${x + 26} L${x + 16} 650Z`} className="rm-obj rm-l2" /><rect x={x - 58} y="638" width="116" height="12" className="rm-obj rm-l" /></g>
      })}
      <path d="M160 672 q-6 70 20 90 M760 672 q6 60 -14 100" className="rm-l3" />
      <g>
        <path d="M1130 650 L1120 590 H1180 L1170 650Z" className="rm-obj rm-l" />
        <path d="M1150 590 q-34 -40 -50 -70 M1150 590 q4 -60 -4 -100" className="rm-l" />
      </g>
      <Go to="rm-works" x={40} y={238} w={1120} h={434} label="부원 작품" />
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
      <g>
        <rect x="330" y="150" width="740" height="440" rx="10" className="rm-obj rm-l" />
        <rect x="346" y="166" width="708" height="408" className="rm-screen" />
        {[0, 1, 2, 3, 4, 5, 6, 7].map((k) => <rect key={k} x="372" y={198 + k * 36} width={120 + hash(k + 40) * 260} height="10" rx="2" className="rm-l2 rm-nofill" />)}
        <rect x="372" y="498" width="10" height="16" className="rm-acfill rm-cursor" />
        <rect x="870" y="198" width="150" height="360" className="rm-l3 rm-nofill" />
        <path d="M660 590 L650 648 H750 L740 590Z" className="rm-obj rm-l2" />
        <rect x="610" y="648" width="180" height="14" className="rm-obj rm-l" />
      </g>
      <g className="rm-armlamp">
        <rect x="1100" y="664" width="90" height="16" className="rm-obj rm-l" />
        <path d="M1146 664 L1162 440 L1130 300" className="rm-l" />
        <circle cx="1162" cy="440" r="7" className="rm-obj rm-l2" /><circle cx="1130" cy="300" r="7" className="rm-obj rm-l2" />
        <path d="M1166 236 L1090 262 L1118 318 L1190 292Z" className="rm-obj rm-l" />
        <ellipse cx="1136" cy="306" rx="30" ry="8" className="rm-bulb" transform="rotate(-18 1136 306)" />
      </g>
      <rect x="90" y="620" width="70" height="60" className="rm-obj rm-l2" /><path d="M160 640 q22 0 22 20 t-22 20" className="rm-l2" />
      <Leader d="M1190 292 H1196" ex={1190} ey={292} />
      <ellipse cx="600" cy="870" rx="520" ry="20" fill="var(--rm-shadow)" opacity="0.5" />
      <Go to="rm-try" x={40} y={96} w={1060} h={612} label="직접 풀어 보기" />
    </g>
  )
}

// ---------------------------------------------------------------- 5 bookcase
function Bookcase() {
  const shelves = [196, 316, 436, 556, 676]
  const books: ReactNode[] = []
  shelves.forEach((top, s) => {
    let x = 944
    let k = 0
    while (x < 1140) {
      const w = 16 + Math.floor(hash(s * 50 + k) * 26)
      const h = 70 + Math.floor(hash(s * 90 + k + 3) * 40)
      const lean = hash(s * 31 + k) > 0.93
      if (x + w > 1152) break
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
      <g>
        <rect x="150" y="140" width="680" height="500" className="rm-paper rm-l" />
        <path d="M180 190 H420 M180 250 H800 M180 310 H800 M180 370 H800 M180 430 H800 M180 490 H800" className="rm-l3" />
        <circle cx="490" cy="140" r="6" className="rm-acfill" />
      </g>
      <rect x="920" y="170" width="250" height="636" className="rm-obj rm-l" />
      <rect x="936" y="186" width="218" height="604" className="rm-room2" />
      {shelves.map((t) => <rect key={t} x="936" y={t + 116} width="218" height="10" className="rm-obj rm-l2" />)}
      {books}
      <Pendant x={1045} y={150} />
      <Leader d="M920 400 H890 V330" ex={920} ey={400} />
      <Note x={880} y={320} anchor="end">서가</Note>
      <ellipse cx="600" cy="868" rx="560" ry="20" fill="var(--rm-shadow)" opacity="0.5" />
      <Go to="rm-learn" x={920} y={170} w={250} h={636} label="배울 것" />
    </g>
  )
}

// ---------------------------------------------------------------- 6 exit
function Exit() {
  return (
    <g>
      <Frame i={6} />
      <rect x="300" y="170" width="280" height="630" className="rm-obj rm-l" />
      <rect x="320" y="190" width="240" height="610" className="rm-out" />
      <g className="rm-leaf2">
        <path d="M320 190 L450 214 V780 L320 800Z" className="rm-obj rm-l" />
        <path d="M345 250 L426 266 V410 L345 400Z" className="rm-glass rm-lit rm-l2" />
        <circle cx="432" cy="520" r="8" className="rm-obj rm-l" />
      </g>
      <path d="M450 800 L570 800 L660 1000 L360 1000Z" fill="url(#rm-spill)" opacity="0.7" />
      <rect x="300" y="110" width="280" height="44" className="rm-obj rm-l" />
      <text x="440" y="140" textAnchor="middle" className="rm-exit">EXIT</text>
      <g>
        <rect x="790" y="96" width="390" height="560" transform="rotate(0.8 985 376)" className="rm-paper rm-l" />
        <g transform="rotate(0.8 985 376)">
          {Array.from({ length: 6 }, (_, k) => <line key={k} x1="820" y1={470 + k * 34} x2="1150" y2={470 + k * 34} className="rm-l3" />)}
          {[0, 1].map((k) => <path key={k} d={`M820 ${462 + k * 34} l8 8 l14 -16`} className="rm-ac rm-ink" pathLength={1} />)}
        </g>
        <circle cx="980" cy="98" r="6" className="rm-acfill" />
      </g>
      <Go to="rm-join" x={790} y={96} w={390} h={560} label="함께하려면" />
    </g>
  )
}

const SEGMENTS = [Door, Whiteboard, LongDesk, Monitors, Workstation, Bookcase, Exit]

/** The whole strip: seven segments side by side. `seen` marks the segments whose orange lines have inked in. */
export function RoomWorld({ seen }: { seen: boolean[] }) {
  return (
    <svg className="rm-art" viewBox={`0 0 ${WORLD_W} ${WORLD_H}`} aria-hidden="true" focusable="false">
      <Defs />
      <g transform={`translate(${LEAD - SEG_W} 0)`}><Frame i={7} /></g>
      {SEGMENTS.map((Seg, i) => <g key={i} className={`rm-seg rm-seg${i}${seen[i] ? ' is-in' : ''}`} transform={`translate(${LEAD + i * SEG_W} 0)`}><Seg /></g>)}
    </svg>
  )
}

/** One segment as a header picture for the phone and for calm modes: the same drawing, cropped to the furniture, with its light baked in. */
// The tight door crop (640x760) is the ratio of `.rm-banner--door` in theme-room403-scroll.css: change both together.
export function StationArt({ index, tight = false }: { index: number; tight?: boolean }) {
  const Seg = SEGMENTS[index]
  const lamp = LAMPS[index]
  return (
    <svg className="rm-art rm-art--still" viewBox={tight ? '520 90 640 760' : '0 70 1200 800'} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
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
