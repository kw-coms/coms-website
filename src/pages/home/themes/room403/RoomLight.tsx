import { useEffect, useRef } from 'react'
import { createCanvasLoop, type CanvasLoop } from '../../kit/canvasLoop'
import { LAMPS, LEAD, SEG_W, WINDOWS } from './roomGeometry'
import type { LightView } from './lightView'

// The light of the room, drawn on one canvas over the drawing: in the dark a lamp cone that travels with the scroll, leans to the
// pointer and flares when the judge passes a test case; in daylight the window's shaft on the floor. Dust motes drift through
// whichever light is strongest. The canvas is half resolution (the light is soft) and runs only while the page is on screen.

const JUDGE_EVENT = 'fs:judge'
const WARM = [255, 150, 62]
const BAD = [255, 84, 66]
const DAY = [255, 226, 150]
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))

export default function RoomLight({ view, calm, host, watch }: { view: React.MutableRefObject<LightView>; calm: boolean; host: React.RefObject<HTMLElement | null>; watch: React.RefObject<HTMLElement | null> }) {
  const canvas = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const cv = canvas.current
    const hostEl = host.current
    const watchEl = watch.current
    if (!cv || !hostEl || !watchEl) return
    const dust = Array.from({ length: 44 }, (_, i) => ({ x: ((i * 0.6180339) % 1), y: ((i * 0.7548776) % 1), s: 0.5 + ((i * 0.37) % 1), p: i * 1.7 }))
    let energy = 0
    let bad = 0
    let lean = 0
    let litSince = performance.now()
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail
      if (!d) return
      if (d.stage === 'start') { energy = 0.35; bad = 0 }
      else if (d.stage === 'case') {
        if (d.state === 'ok') energy = Math.min(1.2, energy + 0.34)
        else if (d.state === 'bad' || d.state === 'tle' || d.state === 'ole' || d.state === 're') { energy = 1.1; bad = 1 }
      } else if (d.stage === 'verdict') { energy = 1.25; bad = d.verdict?.kind === 'ac' ? 0 : 1 }
    }
    window.addEventListener(JUDGE_EVENT, on)

    const loop: CanvasLoop | null = createCanvasLoop({
      canvas: cv,
      host: hostEl,
      watch: watchEl,
      calm,
      maxDpr: 0.5,
      prepareStill: () => { litSince = -1e9 },
      draw: (t, dt) => {
        const ctx = loop!.ctx
        const v = view.current
        const w = loop!.state.w
        const h = loop!.state.h
        const tier = loop!.state.tier
        ctx.globalCompositeOperation = 'source-over'
        ctx.clearRect(0, 0, w, h)
        const S = v.u
        const lit = clamp((performance.now() - litSince - 500) / 1400)
        // A work lamp warming up: two stutters, then steady.
        const flick = lit < 1 ? lit * (0.7 + 0.3 * Math.sin(lit * 38)) : 1
        energy *= Math.exp(-dt * 2.2)
        const target = clamp(((v.px - 0.5) * 0.9), -0.4, 0.4)
        lean += (target - lean) * Math.min(1, dt * 4)
        v.dark = document.documentElement.getAttribute('data-theme-mode') === 'dark'
        const warm = bad > 0.5 ? BAD : WARM
        const col = (a: number, c = warm) => `rgba(${c[0]},${c[1]},${c[2]},${a})`

        type Lit = { sx: number; sy: number; k: number; spec: (typeof LAMPS)[number]; i: number }
        const lamps: Lit[] = []
        LAMPS.forEach((spec, i) => {
          const sx = (LEAD + spec.seg * SEG_W + spec.x) * S + v.tx
          const sy = spec.y * S + v.ty
          const d = Math.abs(sx - w * 0.5) / (SEG_W * S)
          let k = clamp(1.25 - d * 1.1) ** 1.2
          if (i === 4) k = clamp(k * 0.85 + energy * 0.55, 0, 1.3)
          if (i === 0) k *= flick
          else k *= 0.4 + 0.6 * lit
          if (sx < -spec.w * S || sx > w + spec.w * S) k = 0
          if (k > 0.02) lamps.push({ sx, sy, k, spec, i })
        })

        if (v.dark) {
          ctx.fillStyle = 'rgba(4,5,6,0.56)'
          ctx.fillRect(0, 0, w, h)
          ctx.globalCompositeOperation = 'destination-out'
          for (const L of lamps) {
            const { sx, sy, k, spec } = L
            const len = spec.len * S
            const hw = (spec.w * S) / 2
            if (spec.kind === 'cone') {
              ctx.save()
              ctx.translate(sx, sy)
              ctx.rotate(lean * (1 - 0.3 * 0))
              const g = ctx.createLinearGradient(0, 0, 0, len)
              g.addColorStop(0, 'rgba(0,0,0,1)')
              g.addColorStop(1, 'rgba(0,0,0,0.2)')
              ctx.fillStyle = g
              const layers = tier > 1 ? 4 : 9
              for (let n = 0; n < layers; n++) {
                const s = 1 - n * (0.8 / layers)
                ctx.globalAlpha = Math.min(1, k * (1.35 / layers) * 1.3)
                ctx.beginPath()
                ctx.moveTo(-14 * S * s, 0)
                ctx.lineTo(-hw * s, len)
                ctx.lineTo(hw * s, len)
                ctx.lineTo(14 * S * s, 0)
                ctx.closePath()
                ctx.fill()
              }
              ctx.restore()
            }
            const r = (spec.kind === 'cone' ? 180 : spec.w * 0.55) * S
            const gy = spec.kind === 'cone' ? sy + 40 * S : sy
            const rg = ctx.createRadialGradient(sx, gy, 0, sx, gy, r)
            rg.addColorStop(0, `rgba(0,0,0,${0.9 * k})`)
            rg.addColorStop(1, 'rgba(0,0,0,0)')
            ctx.globalAlpha = 1
            ctx.fillStyle = rg
            ctx.fillRect(sx - r, gy - r, r * 2, r * 2)
          }
          ctx.globalAlpha = 1
          ctx.globalCompositeOperation = 'lighter'
          for (const L of lamps) {
            const { sx, sy, k, spec } = L
            const len = spec.len * S
            const hw = (spec.w * S) / 2
            if (spec.kind === 'cone') {
              ctx.save()
              ctx.translate(sx, sy)
              ctx.rotate(lean)
              const g = ctx.createLinearGradient(0, 0, 0, len)
              g.addColorStop(0, col(0.22 * k))
              g.addColorStop(1, col(0))
              ctx.fillStyle = g
              ctx.beginPath()
              ctx.moveTo(-14 * S, 0)
              ctx.lineTo(-hw, len)
              ctx.lineTo(hw, len)
              ctx.lineTo(14 * S, 0)
              ctx.closePath()
              ctx.fill()
              ctx.restore()
            }
            const r = (spec.kind === 'cone' ? 120 : spec.w * 0.5) * S
            const gy = spec.kind === 'cone' ? sy + 56 * S : sy
            const rg = ctx.createRadialGradient(sx, gy, 0, sx, gy, r)
            rg.addColorStop(0, col((spec.kind === 'cone' ? 0.55 : 0.16) * k))
            rg.addColorStop(1, col(0))
            ctx.fillStyle = rg
            ctx.fillRect(sx - r, gy - r, r * 2, r * 2)
          }
          if (v.monitor && energy > 0.02) {
            const m = v.monitor
            const cx = m.x + m.w / 2
            const cy = m.y + m.h / 2
            const r = m.w * 0.8
            const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
            rg.addColorStop(0, col(Math.min(0.5, energy * 0.34)))
            rg.addColorStop(1, col(0))
            ctx.fillStyle = rg
            ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
          }
        } else {
          // Daylight: the window's shaft, laid on the wall and floor, and a soft shade at the edges of the room.
          const vg = ctx.createRadialGradient(w / 2, h * 0.5, h * 0.35, w / 2, h * 0.5, Math.max(w, h) * 0.75)
          vg.addColorStop(0, 'rgba(70,50,24,0)')
          vg.addColorStop(1, 'rgba(70,50,24,0.2)')
          ctx.fillStyle = vg
          ctx.fillRect(0, 0, w, h)
          for (const win of WINDOWS) {
            if (!win.w) continue
            const x0 = (LEAD + win.seg * SEG_W + win.x) * S + v.tx
            const x1 = x0 + win.w * S
            const yt = win.y * S + v.ty
            const yb = (win.y + win.h) * S + v.ty
            const yf = 905 * S + v.ty
            const reach = 1 - clamp(Math.abs(x0 + (win.w * S) / 2 - w * 0.5) / (w * 0.9)) * 0.8
            const shift = (360 + (v.px - 0.5) * 80) * S
            const g = ctx.createLinearGradient(0, yt, 0, Math.max(yt + 1, yf))
            g.addColorStop(0, col(0.46 * reach, DAY))
            g.addColorStop(1, col(0.02, DAY))
            ctx.fillStyle = g
            ctx.beginPath()
            ctx.moveTo(x0, yt)
            ctx.lineTo(x1, yt)
            ctx.lineTo(x1, yb)
            ctx.lineTo(x1 - shift * 0.85, yf)
            ctx.lineTo(x0 - shift * 1.1, yf)
            ctx.lineTo(x0, yb)
            ctx.closePath()
            ctx.fill()
          }
          for (const L of lamps) {
            if (L.i !== 4) continue
            const r = 260 * S
            const rg = ctx.createRadialGradient(L.sx, L.sy + 40 * S, 0, L.sx, L.sy + 40 * S, r)
            rg.addColorStop(0, col(clamp(energy * 0.5, 0, 0.5) * L.k, warm))
            rg.addColorStop(1, col(0))
            ctx.fillStyle = rg
            ctx.fillRect(L.sx - r, L.sy - r, r * 2, r * 2)
          }
          if (v.monitor && energy > 0.02) {
            const m = v.monitor
            const cx = m.x + m.w / 2
            const cy = m.y + m.h / 2
            const r = m.w * 0.7
            const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
            rg.addColorStop(0, col(Math.min(0.3, energy * 0.2)))
            rg.addColorStop(1, col(0))
            ctx.fillStyle = rg
            ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
          }
        }

        // Dust in the strongest light.
        ctx.globalCompositeOperation = v.dark ? 'lighter' : 'source-over'
        const main = lamps.reduce<Lit | null>((m, L) => (!m || L.k > m.k ? L : m), null)
        const count = tier > 0 ? 22 : dust.length
        for (let n = 0; n < count; n++) {
          const p = dust[n]
          const x = ((p.x + Math.sin(t / 5200 + p.p) * 0.012 + t / 90000 * p.s * 0.2) % 1 + 1) % 1 * w
          const y = ((p.y + t / 60000 * p.s) % 1) * h
          let a = 0
          if (main) {
            if (main.spec.kind === 'cone') {
              const tt = (y - main.sy) / (main.spec.len * S)
              if (tt > 0 && tt < 1 && Math.abs(x - main.sx - lean * (y - main.sy)) < (main.spec.w * S * tt) / 2 + 20) a = (1 - tt) * 0.8 * main.k
            } else {
              const d = Math.hypot(x - main.sx, y - main.sy) / (main.spec.w * S * 0.5)
              if (d < 1) a = (1 - d) * 0.5 * main.k
            }
          }
          if (!v.dark && !a) {
            const win = WINDOWS[0]
            const x0 = (LEAD + win.seg * SEG_W + win.x) * S + v.tx
            if (x > x0 - 300 * S && x < x0 + win.w * S && y > win.y * S + v.ty) a = 0.5 * clamp(1 - Math.abs(x - x0 - win.w * S / 2) / (w * 0.5))
          }
          if (a < 0.03) continue
          ctx.fillStyle = v.dark ? col(a * 0.7) : col(a * 0.9, [255, 200, 120])
          ctx.beginPath()
          ctx.arc(x, y, p.s * 1.1, 0, 6.283)
          ctx.fill()
        }
        ctx.globalCompositeOperation = 'source-over'
      },
    })
    if (!loop) return () => window.removeEventListener(JUDGE_EVENT, on)
    loop.start()
    if (loop.still) loop.queueStill()
    return () => { window.removeEventListener(JUDGE_EVENT, on); loop.dispose() }
  }, [view, calm, host, watch])

  return <canvas ref={canvas} className="rm-light" aria-hidden="true" />
}
