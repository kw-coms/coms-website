import type { CSSProperties } from 'react'
import { BASE, C, SY1, CAP, CENTER_Y, GLYPHS, INK_BOX, O, S, TOP, VIEW, WIDTH, X_HEIGHT } from './geometry'

// The COM’s wordmark as a technical drawing: construction lines, then the outline, then dimensions, then hatching. The drawing
// is plain geometry (geometry.ts); each printed dimension is computed from it and each callout is real site data.

const DY = 150 // the drawing sits below a band that holds the callouts
const y = (v: number) => v + DY
const i = (n: number) => ({ '--i': n }) as CSSProperties

type Callout = { key: string; label: string; value: string; x: number; shelf: number; side?: 'left' | 'right'; from: number }

export default function Wordmark({ semester, room, founded, years }: { semester: string; room: string; founded: number; years: number }) {
  const [x0, , x1] = INK_BOX
  const xh = BASE - X_HEIGHT
  const callouts: Callout[] = [
    ...(semester ? [{ key: 'term', label: '학기', value: semester, x: C.cx, shelf: 186, from: TOP }] : []),
    { key: 'founded', label: '창립', value: `${founded}년 · ${years}주년`, x: 566, shelf: 126, from: TOP },
    ...(room ? [{ key: 'room', label: '동아리방', value: room, x: S.cx, shelf: 186, side: 'right' as const, from: xh }] : []),
  ]
  const pos = (v: number, base: number) => `${((v / base) * 100).toFixed(3)}%`
  return (
    <figure className="bp-mark">
      <svg viewBox={`0 0 ${VIEW[0]} ${VIEW[1] + DY + 60}`} aria-hidden="true" focusable="false">
        <defs>
          <pattern id="bp-hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="9" /></pattern>
        </defs>
        {/* construction: guide lines, circles, centre marks (finest weight) */}
        <g className="bp-w-fine bp-con">
          {[TOP, xh, CENTER_Y, BASE].map((v, n) => <path key={v} pathLength={1} style={i(n)} d={`M${x0 - 36} ${y(v)}H${x1 + 40}`} className={v === CENTER_Y ? 'bp-dash' : undefined} />)}
          {[C.cx, O.cx].map((v, n) => <path key={v} pathLength={1} style={i(4 + n)} d={`M${v} ${y(TOP - 18)}V${y(BASE + 18)}`} className="bp-dash" />)}
          <circle pathLength={1} style={i(6)} cx={C.cx} cy={y(CENTER_Y)} r={C.r} />
          <circle pathLength={1} style={i(7)} cx={C.cx} cy={y(CENTER_Y)} r={C.ri} />
          <circle pathLength={1} style={i(8)} cx={O.cx} cy={y(CENTER_Y)} r={O.r} />
          <circle pathLength={1} style={i(9)} cx={O.cx} cy={y(CENTER_Y)} r={O.ri} />
          <circle pathLength={1} style={i(10)} cx={S.cx} cy={y(SY1)} r={S.r} />
          <circle pathLength={1} style={i(11)} cx={S.cx} cy={y(SY1 + 2 * S.r)} r={S.r} />
          <path pathLength={1} style={i(12)} d={`M540 ${y(TOP)}L652 ${y(TOP + 118)}L764 ${y(TOP)}M540 ${y(BASE)}V${y(TOP)}M764 ${y(BASE)}V${y(TOP)}`} />
        </g>
        {/* the letters: heavy outline, then hatching */}
        <g className="bp-w-heavy">
          {GLYPHS.map((g, n) => (
            <g key={g.id} transform={`translate(0 ${DY})`}>
              <path className="bp-glyph__fill" d={g.d} fillRule="evenodd" />
              <path className="bp-glyph__hatch" d={g.d} fillRule="evenodd" style={i(n)} />
              <path className="bp-glyph__line" pathLength={1} d={g.d} fillRule="evenodd" style={i(n)} />
            </g>
          ))}
        </g>
        {/* dimensions and leaders (middle weight) */}
        <g className="bp-w-mid bp-dim">
          <path pathLength={1} style={i(0)} d={`M${x0} ${y(BASE + 28)}H${x1}M${x0} ${y(BASE + 8)}V${y(BASE + 42)}M${x1} ${y(BASE + 8)}V${y(BASE + 42)}`} />
          <text x={(x0 + x1) / 2} y={y(BASE + 60)} textAnchor="middle">전체 폭 {WIDTH}</text>
          <path pathLength={1} style={i(1)} d={`M${x0 - 22} ${y(TOP)}V${y(BASE)}M${x0 - 36} ${y(TOP)}H${x0 - 8}M${x0 - 36} ${y(BASE)}H${x0 - 8}`} />
          <text transform={`translate(${x0 - 28} ${y(CENTER_Y)}) rotate(-90)`} textAnchor="middle">높이 {CAP}</text>
          <path pathLength={1} style={i(2)} d={`M${x1 + 26} ${y(xh)}V${y(BASE)}M${x1 + 14} ${y(xh)}H${x1 + 38}M${x1 + 14} ${y(BASE)}H${x1 + 38}`} />
          <text transform={`translate(${x1 + 42} ${y((xh + BASE) / 2)}) rotate(-90)`} textAnchor="middle">x높이 {X_HEIGHT}</text>
          {callouts.map((c, n) => (
            <path key={c.key} pathLength={1} style={i(3 + n)} d={`M${c.x} ${y(c.from) - 6}V${c.shelf}${c.side === 'right' ? 'h-210' : 'h210'}`} />
          ))}
        </g>
      </svg>
      <figcaption className="bp-mark__notes">
        <ul>
          {callouts.map((c) => (
            <li key={c.key} data-side={c.side} style={{ left: c.side === 'right' ? undefined : pos(c.x, VIEW[0]), right: c.side === 'right' ? pos(VIEW[0] - c.x + 6, VIEW[0]) : undefined, bottom: pos(VIEW[1] + DY + 60 - c.shelf, VIEW[1] + DY + 60) }}>
              <span>{c.label}</span> <b>{c.value}</b>
            </li>
          ))}
          <li className="bp-mark__dims"><span>치수(도면 단위)</span> <b>높이 {CAP} · 전체 폭 {WIDTH} · x높이 {X_HEIGHT}</b></li>
        </ul>
      </figcaption>
    </figure>
  )
}
