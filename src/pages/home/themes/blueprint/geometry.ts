// The drawn geometry of the opening wordmark, in drawing units. Every dimension the sheet prints is computed from these numbers,
// so a printed value is always a measurement of what is drawn.

export const BASE = 270 // baseline y
export const CAP = 200 // cap height
export const TOP = BASE - CAP
export const STROKE = 56 // heavy stems (C, O, M)

const rad = (d: number) => (d * Math.PI) / 180
const pt = (cx: number, cy: number, r: number, deg: number) => `${(cx + r * Math.cos(rad(deg))).toFixed(1)} ${(cy + r * Math.sin(rad(deg))).toFixed(1)}`

/** A ring sector as one closed path, angles in degrees clockwise from 3 o'clock, sweeping from a0 to a1 clockwise. */
export function ring(cx: number, cy: number, ro: number, ri: number, a0: number, a1: number) {
  const large = (a1 - a0 + 360) % 360 > 180 ? 1 : 0
  return `M${pt(cx, cy, ro, a0)}A${ro} ${ro} 0 ${large} 1 ${pt(cx, cy, ro, a1)}L${pt(cx, cy, ri, a1)}A${ri} ${ri} 0 ${large} 0 ${pt(cx, cy, ri, a0)}Z`
}

const R = CAP / 2
const CY = TOP + R
export const C = { cx: 130, r: R, ri: R - STROKE, open: 38 }
export const O = { cx: 390, r: R, ri: R - STROKE }
export const M = { x: 540, w: 224 }
export const APOS = { x: 800, w: 38 }
export const S = { cx: 896, r: 30, w: 26 } // r is the centreline radius, w the stroke width
export const SY1 = BASE - 3 * S.r - S.w / 2 // upper bowl centre
const sy1 = SY1
const sy2 = sy1 + 2 * S.r // lower bowl centre

/** The S as one closed outline: the centreline (two tangent arcs) offset by half the stroke width on both sides. */
function sOutline() {
  const centre: [number, number, number][] = [] // x, y, heading (radians)
  const arc = (cy: number, a0: number, a1: number, steps: number) => {
    for (let k = 0; k <= steps; k += 1) {
      const a = a0 + ((a1 - a0) * k) / steps
      centre.push([S.cx + S.r * Math.cos(a), cy + S.r * Math.sin(a), a + (a1 > a0 ? Math.PI / 2 : -Math.PI / 2)])
    }
  }
  arc(sy1, rad(-30), rad(-270), 40) // upper bowl: from the upper-right terminal counter-clockwise to the junction
  arc(sy2, rad(-90), rad(150), 40) // lower bowl: from the junction clockwise to the lower-left terminal
  const side = (sign: number) => centre.map(([x, y, h]) => `${(x + sign * (S.w / 2) * Math.cos(h - Math.PI / 2)).toFixed(1)} ${(y + sign * (S.w / 2) * Math.sin(h - Math.PI / 2)).toFixed(1)}`)
  return `M${side(1).join('L')}L${side(-1).reverse().join('L')}Z`
}

export type Glyph = { id: string; d: string; bbox: [number, number, number, number]; label: string }

export const GLYPHS: Glyph[] = [
  { id: 'C', label: 'C', d: ring(C.cx, CY, C.r, C.ri, C.open, 360 - C.open), bbox: [C.cx - C.r, TOP, C.cx + C.r, BASE] },
  { id: 'O', label: 'O', d: `M${O.cx - O.r} ${CY}a${O.r} ${O.r} 0 1 0 ${2 * O.r} 0a${O.r} ${O.r} 0 1 0 ${-2 * O.r} 0ZM${O.cx - O.ri} ${CY}a${O.ri} ${O.ri} 0 1 1 ${2 * O.ri} 0a${O.ri} ${O.ri} 0 1 1 ${-2 * O.ri} 0Z`, bbox: [O.cx - O.r, TOP, O.cx + O.r, BASE] },
  { id: 'M', label: 'M', d: `M${M.x} ${BASE}V${TOP}H${M.x + 54}L${M.x + M.w / 2} ${TOP + 118}L${M.x + M.w - 54} ${TOP}H${M.x + M.w}V${BASE}H${M.x + M.w - 48}V${TOP + 84}L${M.x + M.w / 2} ${BASE - 26}L${M.x + 48} ${TOP + 84}V${BASE}Z`, bbox: [M.x, TOP, M.x + M.w, BASE] },
  { id: 'apos', label: '’', d: `M${APOS.x} ${TOP}H${APOS.x + APOS.w}L${APOS.x + APOS.w - 14} ${TOP + 64}H${APOS.x - 18}Z`, bbox: [APOS.x - 18, TOP, APOS.x + APOS.w, TOP + 64] },
  { id: 's', label: 's', d: sOutline(), bbox: [S.cx - S.r - S.w / 2, sy1 - S.r - S.w / 2, S.cx + S.r + S.w / 2, BASE] },
]

export const INK_BOX = [GLYPHS[0].bbox[0], TOP, S.cx + S.r + S.w / 2, BASE] as const
export const WIDTH = INK_BOX[2] - INK_BOX[0]
export const X_HEIGHT = BASE - (sy1 - S.r - S.w / 2)
export const VIEW = [1000, 400] as const
export const CENTER_Y = CY
