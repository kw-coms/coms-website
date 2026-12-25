import { useEffect, useRef } from 'react'
import { createCanvasLoop } from '../../kit/canvasLoop'
import { createTurn, FACES, HOME, type Face } from '../logoCube'
import { LETTER } from './faces'

// The isometric view of the logo cube as a line drawing: centre lines, hidden edges dashed, visible edges heavy, the letters outlined.
// It is drafted once (every line grows from its start), then turns a little. Calm: the finished drawing in the logo's pose.

type P3 = [number, number, number]
const DRAFT = 1700 // ms
const clamp = (v: number) => Math.min(1, Math.max(0, v))

/** A point of a face (u right, v down, 0-1) in the cube's space; `side` is 1 for the logo's own three faces. */
const onFace = (axis: number, side: number, u: number, v: number): P3 => {
  const [a, b] = [2 * u - 1, 1 - 2 * v]
  return axis === 0 ? [side, b, -a * side] : axis === 1 ? [a, side, -b * side] : [a * side, b, side]
}

// The twelve edges, each with the two faces that meet in it.
const EDGES = [0, 1, 2].flatMap((axis) => [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([p, q]) => {
  const [b, c] = [(axis + 1) % 3, (axis + 2) % 3]
  const end = (s: number) => { const v: P3 = [0, 0, 0]; v[axis] = s; v[b] = p; v[c] = q; return v }
  return { from: end(-1), to: end(1), faces: [[b, p], [c, q]] }
}))

/** `face` is pointed at; `front` is the face it rests on (null: the logo's own pose). */
export default function LineCube({ calm, face, front }: { calm: boolean; face: Face | null; front: Face | null }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const wanted = useRef(face)
  const resting = useRef(front)
  useEffect(() => { wanted.current = face; resting.current = front }, [face, front])

  useEffect(() => {
    const host = box.current
    const el = canvas.current
    if (!host || !el) return
    const css = getComputedStyle(host)
    let ink = ''
    let accent = ''
    const readColors = () => { ink = css.getPropertyValue('--bp-ink').trim(); accent = css.getPropertyValue('--bp-acc').trim() }
    readColors()
    const turn = createTurn([HOME[0] - 0.7, HOME[1] - 0.2], () => wanted.current, () => resting.current)
    const lit: Record<Face, number> = { C: 0, S: 0, M: 0 }
    let began = 0
    let W = 0
    let H = 0

    const paint = (drawn: number) => {
      const ctx = loop?.ctx
      if (!ctx) return
      const R = Math.min(W, H) / 3.5
      const [yaw, pitch] = turn.pose()
      const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
      const put = ([x, y, z]: P3) => [W / 2 + (x * cy + z * sy) * R, H / 2 - (x * sp * sy + y * cp - z * sp * cy) * R]
      const into = [cp * sy, -sp, -cp * cy] // the direction of sight
      const seen = (axis: number, side: number) => into[axis] * side < 0
      const line = (a: P3, b: P3, part: number) => {
        const [p, q] = [put(a), put(b)]
        ctx.beginPath()
        ctx.moveTo(p[0], p[1])
        ctx.lineTo(p[0] + (q[0] - p[0]) * part, p[1] + (q[1] - p[1]) * part)
        ctx.stroke()
      }
      const heavy = R > 90 ? 2 : 1.6

      ctx.clearRect(0, 0, W, H)
      ctx.lineJoin = 'round'
      ctx.strokeStyle = ink
      ctx.lineWidth = 1
      ctx.globalAlpha = 0.4
      ctx.setLineDash([14, 4, 2, 4])
      for (const axis of [0, 1, 2]) {
        const end = (s: number) => { const v: P3 = [0, 0, 0]; v[axis] = s * 1.38; return v }
        line(end(-1), end(1), clamp(drawn * 4))
      }
      ctx.setLineDash([5, 4])
      ctx.globalAlpha = 0.5
      for (const edge of EDGES) if (!edge.faces.some(([axis, side]) => seen(axis, side))) line(edge.from, edge.to, clamp(drawn * 4 - 0.6))

      ctx.setLineDash([])
      ctx.globalAlpha = 1
      ctx.lineWidth = heavy
      EDGES.forEach((edge, i) => { if (edge.faces.some(([axis, side]) => seen(axis, side))) line(edge.from, edge.to, clamp(drawn * 4 - 0.8 - i * 0.09)) })

      FACES.forEach((id, axis) => {
        const side = seen(axis, 1) ? 1 : -1
        const points = LETTER[id].map(([u, v]) => put(onFace(axis, side, u, v)))
        const part = clamp(drawn * 4 - 2.2 - axis * 0.3)
        if (!part) return
        const path = new Path2D()
        points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)))
        path.closePath()
        ctx.fillStyle = accent
        ctx.globalAlpha = part * (0.16 + lit[id] * 0.6)
        ctx.fill(path)
        const length = points.reduce((sum, [x, y], i) => { const [a, b] = points[(i + 1) % points.length]; return sum + Math.hypot(a - x, b - y) }, 0)
        ctx.globalAlpha = 1
        if (part < 1) ctx.setLineDash([length * part, length])
        ctx.stroke(path)
        ctx.setLineDash([])
      })
      ctx.globalAlpha = 1
    }

    const loop = createCanvasLoop({
      canvas: el,
      host,
      watch: host,
      calm,
      maxDpr: 2,
      onResize: (w, h) => { W = w; H = h },
      prepareStill: turn.rest,
      draw: (t, dt) => {
        if (!dt) { paint(1); return }
        began ||= t
        turn.step(t, dt)
        for (const id of FACES) lit[id] += (((wanted.current ?? resting.current) === id ? 1 : 0) - lit[id]) * (1 - Math.exp(-dt * 8))
        paint(clamp((t - began) / DRAFT))
      },
    })
    if (!loop) { turn.dispose(); return }
    if (loop.still) loop.queueStill()
    else loop.start()

    const mode = new MutationObserver(() => { readColors(); if (loop.still) loop.queueStill() })
    mode.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme-mode'] })
    return () => {
      mode.disconnect()
      turn.dispose()
      loop.dispose()
    }
  }, [calm])

  return <div ref={box} className="bph-cube" aria-hidden="true"><canvas ref={canvas} /></div>
}
