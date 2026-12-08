import type { MouseEvent, ReactNode } from 'react'
import { ZONES, type ZoneId } from './zones'

// Isometric plan of the club room (복지관 403호). The geometry is a port of the approved D1 prototype:
// 10m x 6.5m room, walls 2.6 high, one unit = 1m. Zones are tagged with data-z so the hero can dim
// everything but the active one.
const S = 40
const OX = 500
const OY = 175
const W = 10
const D = 6.5
const H = 2.6
const WT = 0.25
const K = Math.sqrt(3) / 2

type Pt3 = [number, number, number]

const P = (x: number, y: number, z = 0): [number, number] => [+(OX + (x - y) * K * S).toFixed(1), +(OY + (x + y) * 0.5 * S - z * S).toFixed(1)]
const pts = (a: [number, number][]) => a.map((p) => p.join(',')).join(' ')
const poly = (key: string, quad: Pt3[], cls: string, fill?: string) => <polygon key={key} points={pts(quad.map((q) => P(...q)))} className={cls} fill={fill} />
const ln = (key: string, a: Pt3, b: Pt3, cls: string) => {
  const [x1, y1] = P(...a)
  const [x2, y2] = P(...b)
  return <line key={key} x1={x1} y1={y1} x2={x2} y2={y2} className={cls} />
}

function box(key: string, x: number, y: number, z: number, dx: number, dy: number, dz: number, top = ''): ReactNode {
  return (
    <g key={key}>
      {poly('t', [[x, y, z + dz], [x + dx, y, z + dz], [x + dx, y + dy, z + dz], [x, y + dy, z + dz]], `r4-ln ${top}`, top ? 'url(#r4-hatch)' : undefined)}
      {poly('r', [[x + dx, y, z], [x + dx, y + dy, z], [x + dx, y + dy, z + dz], [x + dx, y, z + dz]], 'r4-ln r4-side')}
      {poly('f', [[x, y + dy, z], [x + dx, y + dy, z], [x + dx, y + dy, z + dz], [x, y + dy, z + dz]], 'r4-ln r4-side')}
    </g>
  )
}

const bw = (x1: number, x2: number, z1: number, z2: number): Pt3[] => [[x1, 0, z1], [x2, 0, z1], [x2, 0, z2], [x1, 0, z2]]
const lw = (y1: number, y2: number, z1: number, z2: number): Pt3[] => [[0, y1, z1], [0, y2, z1], [0, y2, z2], [0, y1, z2]]

type Props = {
  active: ZoneId | null
  mobile: boolean
  recruiting: boolean
  routes: Record<ZoneId, string>
  onZone: (id: ZoneId | null) => void
  onOpen: (id: ZoneId) => void
}

export default function Room403Drawing({ active, mobile, recruiting, routes, onZone, onOpen }: Props) {
  const z = (id: ZoneId) => `r4-z${active === id ? ' on' : ''}`
  const grid: ReactNode[] = []
  for (let i = 1; i < W; i++) {
    const a = P(i, 0)
    const b = P(i, D)
    grid.push(<line key={`gx${i}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="r4-grid" />)
  }
  for (let j = 1; j < D; j++) {
    const a = P(0, j)
    const b = P(W, j)
    grid.push(<line key={`gy${j}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="r4-grid" />)
  }

  // Zone art is hoverable (pointer convenience); the labelled links are the keyboard path.
  // Real anchors, so middle-click and Cmd+click open a new tab; a plain click stays in the app.
  const go = (id: ZoneId) => (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onOpen(id)
  }
  const zone = (id: ZoneId) => ({ className: z(id), 'data-z': id, href: routes[id], tabIndex: -1, onMouseDown: (e: MouseEvent) => e.preventDefault(), onMouseEnter: () => onZone(id), onMouseLeave: () => onZone(null), onClick: go(id) })

  const cols: [number, number][] = [[1.1, 0.95], [2.15, 1.0], [3.25, 0.9], [4.3, 1.0]]
  const rows: [number, number][] = [[1.55, 0.62], [0.95, 0.5]]
  const notes: ReactNode[] = []
  rows.forEach(([zz, h], ri) => cols.forEach(([y, w], ci) => {
    const z0 = zz + (ri ? 0 : 0.05)
    const isNew = ri === 0 && ci === 1
    notes.push(poly(`n${ri}${ci}`, lw(y, y + w - 0.12, z0, zz + h), `r4-note${isNew ? ' r4-new' : ''}`))
    for (let l = 1; l <= 2; l++) notes.push(ln(`t${ri}${ci}${l}`, [0, y + 0.08, z0 + h * (0.2 + l * 0.22)], [0, y + w - 0.2, z0 + h * (0.2 + l * 0.22)], 'r4-tx'))
  }))

  const arc: [number, number][] = []
  for (let t = 0; t <= 12; t++) {
    const a = (t / 12) * (Math.PI / 2)
    arc.push(P(9.9 - 0.9 * Math.cos(a), 0.9 * Math.sin(a), 0))
  }

  const calendarLines: ReactNode[] = []
  for (let c = 1; c < 6; c++) calendarLines.push(ln(`cc${c}`, [7.2 + c * 0.2, 0, 1.0], [7.2 + c * 0.2, 0, 2.0], 'r4-hair'))
  for (let r = 1; r < 5; r++) calendarLines.push(ln(`cr${r}`, [7.2, 0, 1.0 + r * 0.2], [8.4, 0, 1.0 + r * 0.2], 'r4-hair'))

  // Furniture is painted back to front.
  const furniture: ReactNode = (
    <>
      <a key="project" {...zone('project')}>
        {[[2.3, 1.85], [4.3, 1.85]].map(([x, w]) => (
          <g key={x}>
            {box('d', x, 0.05, 0, w, 0.8, 0.75)}
            {[0.2, 1.0].map((m) => box(`m${m}`, x + m, 0.12, 0.75, 0.55, 0.06, 0.38))}
            {box('c', x + 0.7, 1.1, 0, 0.45, 0.45, 0.45)}
          </g>
        ))}
        {box('d3', 6.3, 0.05, 0, 0.9, 0.8, 0.75)}
        {box('m3', 6.5, 0.12, 0.75, 0.55, 0.06, 0.38)}
        {box('c3', 6.55, 1.1, 0, 0.45, 0.45, 0.45)}
      </a>
      <a key="study" {...zone('study')}>
        {box('t', 3.6, 2.35, 0, 3.0, 1.6, 0.75)}
        {[3.9, 4.7, 5.5].map((x) => <g key={x}>{box('a', x, 1.8, 0, 0.42, 0.42, 0.45)}{box('b', x, 4.1, 0, 0.42, 0.42, 0.45)}</g>)}
        {box('l', 3.05, 2.95, 0, 0.42, 0.42, 0.45)}
        {box('r', 6.8, 2.95, 0, 0.42, 0.42, 0.45)}
      </a>
      <a key="problem" {...zone('problem')}>
        {[3.55, 5.2].map((y) => (
          <g key={y}>
            {box('d', 7.2, y, 0, 2.4, 0.7, 0.75)}
            {[7.45, 8.5].map((x) => box(`m${x}`, x, y + 0.08, 0.75, 0.6, 0.06, 0.38))}
            {[7.5, 8.6].map((x) => box(`s${x}`, x, y + 0.95, 0, 0.42, 0.42, 0.45))}
          </g>
        ))}
      </a>
      <a key="circuit" {...zone('circuit')}>
        {box('b', 0.7, 5.05, 0, 2.7, 0.8, 0.9)}
        {box('p1', 0.95, 5.2, 0.9, 0.9, 0.5, 0.04)}
        {box('p2', 2.0, 5.25, 0.9, 0.55, 0.4, 0.04)}
        {box('p3', 2.75, 5.2, 0.9, 0.45, 0.5, 0.04)}
        {[1.0, 2.2].map((x) => box(`s${x}`, x, 6.0, 0, 0.38, 0.38, 0.5))}
      </a>
    </>
  )

  const A1 = P(0, D + 0.9)
  const A2 = P(W, D + 0.9)
  const tm = P(W / 2, D + 0.9)
  const B1 = P(W + 0.9, 0)
  const B2 = P(W + 0.9, D)
  const tn = P(W + 0.9, D / 2)

  return (
    <svg className={`r4-dw${active ? ' hz' : ''}${mobile ? ' mob' : ''}`} viewBox={mobile ? '240 40 640 480' : '0 0 1200 660'} aria-hidden="true">
      <defs>
        <pattern id="r4-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" className="r4-hatch-line" />
        </pattern>
      </defs>
      <g>
        <polygon points={pts([[0, 0], [W, 0], [W, D], [0, D]].map(([x, y]) => P(x, y, 0)))} className="r4-floor" />
        {grid}
        {box('wall-n', -WT, -WT, 0, W + WT, WT, H, 'poche')}
        {box('wall-w', -WT, 0, 0, WT, D, H, 'poche')}

        <a {...zone('project')}>
          {poly('w', bw(2.4, 6.9, 1.05, 2.25), 'r4-glass')}
          {[3.9, 5.4].map((x) => ln(`wm${x}`, [x, 0, 1.05], [x, 0, 2.25], 'r4-thin'))}
          {ln('wh', [2.4, 0, 1.65], [6.9, 0, 1.65], 'r4-thin')}
        </a>

        <a {...zone('events')}>
          {poly('cal', bw(7.2, 8.4, 1.0, 2.0), 'r4-ln')}
          {calendarLines}
          {poly('today', bw(7.2 + 0.8, 7.2 + 1.0, 1.2, 1.4), 'r4-acc')}
          {poly('head', bw(7.2, 8.4, 1.8, 2.0), 'r4-ln r4-side')}
        </a>

        <a {...zone('door')}>
          {poly('leaf', bw(9.0, 9.9, 0, 2.1), 'r4-acc')}
          {ln('sw', [9.9, 0, 0], [9.9, 0.9, 0], 'r4-accl')}
          <polyline points={pts(arc)} className="r4-thin r4-accl r4-dash" />
        </a>

        <a {...zone('board')}>
          {poly('frame', lw(0.9, 5.5, 0.85, 2.3), 'r4-ln')}
          {notes}
        </a>

        {furniture}

        {!mobile && (
          <g className="r4-dim" aria-hidden="true">
            <line x1={A1[0]} y1={A1[1]} x2={A2[0]} y2={A2[1]} />
            {[A1, A2].map((a, i) => <line key={`a${i}`} x1={a[0] - 5} y1={a[1] - 3} x2={a[0] + 5} y2={a[1] + 3} />)}
            <text x={tm[0] - 12} y={tm[1] + 14} transform={`rotate(30 ${tm[0] - 12} ${tm[1] + 14})`}>10,000</text>
            <line x1={B1[0]} y1={B1[1]} x2={B2[0]} y2={B2[1]} />
            {[B1, B2].map((a, i) => <line key={`b${i}`} x1={a[0] - 5} y1={a[1] + 3} x2={a[0] + 5} y2={a[1] - 3} />)}
            <text x={tn[0] + 16} y={tn[1] + 12} transform={`rotate(-30 ${tn[0] + 16} ${tn[1] + 12})`}>6,500</text>
            <g transform="translate(380 585)">
              <circle r="14" fill="none" />
              <path d="M0 -22 L5 -8 L0 -11 L-5 -8 Z" className="r4-north" />
              <text y="-27">N</text>
            </g>
            <g transform="translate(430 600)">
              <path d="M0 0H80M0 -4V4M20 -2V2M40 -4V4M60 -2V2M80 -4V4" />
              <text x="40" y="18">0   1   2   3m  · 1:50</text>
            </g>
            <text x="24" y="640" className="r4-sheetno">COM-403-A · 복지관 · 동아리방 평면 (등각)</text>
          </g>
        )}
      </g>

      <g>
        {ZONES.map((zone) => {
          const [ax, ay] = P(...zone.anchor)
          const { x, y, side } = zone.lab
          const tx = side === 'r' ? x + 224 : side === 'l' ? x - 6 : x + 36
          const ty = side === 't' ? y + 62 : y + 14
          const on = active === zone.id
          return (
            <g key={zone.id}>
              {!mobile && <line x1={ax} y1={ay} x2={tx} y2={ty} className={`r4-leader${on ? ' on' : ''}`} />}
              <a href={routes[zone.id]} tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={go(zone.id)} onMouseEnter={() => onZone(zone.id)} onMouseLeave={() => onZone(null)}>
                <g className={`r4-mk${on ? ' on' : ''}`} transform={`translate(${ax} ${ay})`}>
                  <circle r="9" />
                  <text>{zone.n.slice(1)}</text>
                  {zone.id === 'door' && recruiting && <circle r="9" className="r4-pulse" />}
                </g>
              </a>
            </g>
          )
        })}
      </g>
    </svg>
  )
}
