import { useEffect, useRef } from 'react'
import { createCanvasLoop } from '../../kit/canvasLoop'

// The club's logo, a cube with C, S and M on its faces, turning on the screen as text: every cell of a character grid looks along one
// ray at the cube and prints the character of what it hits. It spins in once, then stands as in the logo and sways a little; the pointer
// tilts it, and pointing at a folder turns that folder's face to the front. Calm: one still picture in the logo's pose.

export type Face = 'C' | 'S' | 'M'

const LETTER: Record<Face, string[]> = {
  C: ['11111', '10000', '10000', '10000', '11111'],
  S: ['11111', '10000', '11111', '00001', '11111'],
  M: ['11111', '10101', '10101', '10101', '10101'],
}
const FACES: Face[] = ['M', 'S', 'C'] // by the axis they stand on: x, y, z
const INK = '#%@&8W'
const PAPER = '   .:'
const HOME = [-Math.PI / 4, 0.6155] // yaw and pitch of the logo: all three faces the same size
const POSE: Record<Face, number[]> = { C: [-0.3, 0.26], M: [-1.27, 0.26], S: [-0.3, 1.2] }

const hash = (a: number, b: number) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v) }

export default function LogoCube({ calm, face }: { calm: boolean; face: Face | null }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const wanted = useRef(face)
  useEffect(() => { wanted.current = face }, [face])

  useEffect(() => {
    const host = box.current
    const el = canvas.current
    if (!host || !el) return
    const css = getComputedStyle(host)
    let color: Record<string, string> = {}
    let faint = 0.4
    const readColors = () => {
      color = Object.fromEntries(FACES.map((id) => [id, css.getPropertyValue(`--tmh-${id.toLowerCase()}`).trim()]))
      faint = Number(css.getPropertyValue('--tmh-faint')) || 0.4
    }
    readColors()
    const tilt = { x: 0, y: 0 }
    let yaw = HOME[0] - Math.PI * 2
    let pitch = -0.3
    let shown = 0
    let W = 0
    let H = 0

    const paint = (t: number) => {
      const ctx = loop?.ctx
      if (!ctx) return
      const cw = W < 420 ? 5.6 : 8
      const ch = cw * 1.65
      const cols = Math.floor(W / cw)
      const rows = Math.floor(H / ch)
      const left = (W - cols * cw) / 2
      const R = Math.min(W, H) / 3.45
      const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
      // the ray in the cube's own space: the same direction for every cell, so its slab distances are worked out once
      const dir = [cp * sy, -sp, -cp * cy].map((v) => (Math.abs(v) < 1e-6 ? 1e-6 : v))
      const at = [0, 0, 0]
      const look = (px: number, py: number): [Face, number] | null => {
        const z = -py * sp
        at[0] = px * cy - z * sy
        at[1] = py * cp
        at[2] = px * sy + z * cy
        let near = -Infinity
        let far = Infinity
        let axis = 0
        for (let i = 0; i < 3; i++) {
          const mid = -at[i] / dir[i]
          const half = Math.abs(1 / dir[i])
          if (mid - half > near) { near = mid - half; axis = i }
          if (mid + half < far) far = mid + half
        }
        if (near > far) return null
        const [x, y, zz] = at.map((v, i) => v + dir[i] * near)
        const side = Math.sign(at[axis] + dir[axis] * near)
        const u = ((axis === 0 ? -zz * side : axis === 1 ? x : x * side) + 1) / 2
        const v = ((axis === 1 ? zz * side : -y) + 1) / 2
        if (Math.min(u, v, 1 - u, 1 - v) < 0.02) return [FACES[axis], -1] // the thin gap between the faces of the logo
        return [FACES[axis], LETTER[FACES[axis]][Math.min(4, Math.floor(v * 5))][Math.min(4, Math.floor(u * 5))] === '1' ? 1 : 0]
      }

      ctx.clearRect(0, 0, W, H)
      ctx.font = `700 ${ch}px Menlo, Consolas, monospace`
      ctx.textBaseline = 'top'
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          let ink = 0
          let paper = 0
          let id: Face | null = null
          for (let k = 0; k < 4; k++) {
            const hit = look((left + (i + 0.25 + (k & 1) * 0.5) * cw - W / 2) / R, -((j + 0.25 + (k >> 1) * 0.5) * ch - H / 2) / R)
            if (!hit || hit[1] < 0) continue
            if (hit[1]) { ink++; id = hit[0] } else { paper++; id ??= hit[0] }
          }
          if (!id || ink + paper < 2) continue
          // a few cells keep changing, like a screen being written
          const pick = hash(i, j + (hash(j, i) > 0.92 ? Math.floor(t / 180) : 0))
          const set = ink > 1 ? INK : PAPER
          ctx.globalAlpha = ink > 1 ? 1 : faint
          ctx.fillStyle = color[id]
          ctx.fillText(set[Math.floor(pick * set.length)], left + i * cw, j * ch)
        }
      }
      ctx.globalAlpha = 1
    }

    const loop = createCanvasLoop({
      canvas: el,
      host,
      watch: host,
      calm,
      maxDpr: 2,
      onResize: (w, h) => { W = w; H = h },
      prepareStill: () => { [yaw, pitch] = HOME },
      draw: (t, dt) => {
        if (dt) {
          const pose = wanted.current ? POSE[wanted.current] : [HOME[0] + Math.sin(t / 1900) * 0.16 + tilt.x * 0.35, HOME[1] + Math.sin(t / 2700) * 0.07 + tilt.y * 0.25]
          const ease = 1 - Math.exp(-dt * 3.4)
          yaw += (pose[0] - yaw) * ease
          pitch += (pose[1] - pitch) * ease
          if (t - shown < 30) return
          shown = t
        }
        paint(t)
      },
    })
    if (!loop) return
    if (loop.still) loop.queueStill()
    else loop.start()

    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      tilt.x = (event.clientX / window.innerWidth) * 2 - 1
      tilt.y = (event.clientY / window.innerHeight) * 2 - 1
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    const mode = new MutationObserver(() => { readColors(); if (loop.still) loop.queueStill() })
    mode.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme-mode'] })
    return () => {
      mode.disconnect()
      window.removeEventListener('pointermove', onMove)
      loop.dispose()
    }
  }, [calm])

  return <div ref={box} className="tmh-cube" aria-hidden="true"><canvas ref={canvas} /></div>
}
