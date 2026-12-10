import { useEffect, useRef } from 'react'
import { createCanvasLoop, type CanvasLoop } from '../../kit/canvasLoop'

// The background of the terminal home: one layer of slow columns of dim characters falling behind the panes, like old output
// still burning in. It is thin where text is read and brightens in the opening, the judge and the closing (the scene follows the
// session step, `data-step` on the page root). The pointer lifts the columns near it, and every judge case that finishes sends a
// bright band across the screen at the height of its row. The loop's lifecycle (resolution cap, pausing, frame-time tiers, one
// still frame when calm) is the kit's; this file only draws.

const GLYPHS = '0123456789ABCDEF{}[]<>/;=+-*#$%&|~^_:.?!'
type Scene = { dens: number; bright: number }
const SCENES: Scene[] = [
  { dens: 1, bright: 1 },
  { dens: 0.4, bright: 0.55 },
  { dens: 0.32, bright: 0.5 },
  { dens: 0.7, bright: 0.85 },
  { dens: 0.32, bright: 0.5 },
  { dens: 1, bright: 1 },
]

type Band = { y: number; w: number; a: number }
const frac = (v: number) => v - Math.floor(v)
const hash = (i: number, j: number, k: number) => frac(Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453)

export default function TerminalField({ calm }: { calm: boolean }) {
  const wrap = useRef<HTMLDivElement | null>(null)
  const canvas = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const el = canvas.current
    const box = wrap.current
    const main = box?.parentElement as HTMLElement | null
    if (!el || !box || !main) return
    const phone = window.matchMedia?.('(max-width: 699px)').matches ?? false
    const CW = phone ? 15 : 18
    const CH = phone ? 22 : 27
    const cur: Scene = { ...SCENES[0] }
    let target: Scene = SCENES[0]
    let W = 0
    let H = 0
    let tier = 0
    let atlas: HTMLCanvasElement | null = null
    let atlasKey = ''
    let glyph = 'rgb(66,232,142)'
    const pointer = { x: -999, y: -999, on: false, power: 0 }
    const bands: Band[] = []
    let loop: CanvasLoop | null = null

    const readGlyph = () => {
      const value = getComputedStyle(main).getPropertyValue('--tm-glyph').trim()
      return value || glyph
    }
    const buildAtlas = () => {
      const color = readGlyph()
      const key = `${color}|${CW}|${CH}`
      if (key === atlasKey) return
      atlasKey = key
      glyph = color
      const a = document.createElement('canvas')
      a.width = CW * GLYPHS.length
      a.height = CH
      const g = a.getContext('2d')
      if (!g) return
      g.fillStyle = color
      g.font = `${Math.round(CH * 0.62)}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      for (let n = 0; n < GLYPHS.length; n++) g.fillText(GLYPHS[n], n * CW + CW / 2, CH / 2 + 1)
      atlas = a
    }

    const pickScene = () => { target = SCENES[Number(main.dataset.step) || 0] ?? SCENES[0] }

    const draw = (t: number, dt: number) => {
      if (!loop || !atlas) return
      const { ctx } = loop
      const time = t / 1000
      const k = 1 - Math.exp(-dt * 2.4)
      cur.dens += (target.dens - cur.dens) * k
      cur.bright += (target.bright - cur.bright) * k
      pointer.power += ((pointer.on ? 1 : 0) - pointer.power) * (1 - Math.exp(-dt * 6))
      ctx.clearRect(0, 0, W, H)
      const cols = Math.ceil(W / CW) + 1
      const rows = Math.ceil(H / CH) + 1
      const share = (phone ? 0.16 : 0.24) * cur.dens * (tier >= 2 ? 0.5 : 1)
      const step = tier >= 1 ? 2 : 1
      const R = 140
      const R2 = R * R
      for (let n = bands.length - 1; n >= 0; n--) {
        const b = bands[n]
        b.a -= dt * 1.15
        b.w += dt * 240
        if (b.a <= 0) bands.splice(n, 1)
      }
      for (let i = 0; i < cols; i++) {
        const h = hash(i, 7, 1)
        if (h > share) continue
        // One column: a stream with a bright head falling at its own slow speed, a tail that fades behind it.
        const len = 7 + Math.floor(hash(i, 3, 2) * 10)
        const speed = 0.9 + hash(i, 5, 3) * 1.6
        const span = rows + len * 2
        const head = (time * speed + hash(i, 9, 4) * span) % span - len
        const x = i * CW
        for (let j = Math.max(0, Math.floor(head - len)); j <= Math.min(rows, Math.ceil(head)); j += step) {
          const behind = head - j
          if (behind < 0 || behind > len) continue
          const y = j * CH
          const cy = y + CH / 2
          let boost = 0
          for (const b of bands) {
            const d = Math.abs(cy - b.y)
            if (d < b.w) boost += (1 - d / b.w) * b.a * 0.5
          }
          let near = 0
          if (pointer.power > 0.02) {
            const dx = x + CW / 2 - pointer.x
            const dy = cy - pointer.y
            const d2 = dx * dx + dy * dy
            if (d2 < R2) near = (1 - d2 / R2) * pointer.power
          }
          const g = Math.floor(hash(i, j, Math.floor(time * 0.5 + h * 20) + 3) * GLYPHS.length)
          const fade = 1 - behind / len
          const a = (0.04 + 0.16 * fade * fade) * cur.bright + near * 0.2 + boost + (behind < 1 ? 0.12 * cur.bright : 0)
          ctx.globalAlpha = Math.min(0.8, a)
          ctx.drawImage(atlas, g * CW, 0, CW, CH, x, y, CW, CH)
        }
      }
      ctx.globalAlpha = 1
    }

    loop = createCanvasLoop({
      canvas: el,
      host: box,
      watch: main,
      calm,
      maxDpr: 1,
      draw,
      onResize: (w, h) => { W = w; H = h },
      tick: () => {
        if (!loop) return
        tier = loop.state.tier
        pickScene()
        const color = readGlyph()
        if (color !== glyph) buildAtlas()
      },
      prepareStill: () => {
        pickScene()
        Object.assign(cur, target)
        buildAtlas()
      },
    })
    if (!loop) return
    buildAtlas()
    pickScene()
    Object.assign(cur, target)
    if (loop.still) loop.queueStill()
    else loop.start()

    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      pointer.x = event.clientX
      pointer.y = event.clientY
      pointer.on = true
    }
    const onLeave = () => { pointer.on = false }
    const onJudge = (event: Event) => {
      if (loop?.still) return
      const d = (event as CustomEvent).detail as { stage: string; index?: number }
      const panel = main.querySelector('.tm-judge__panel')?.getBoundingClientRect()
      if (d.stage === 'case') {
        const row = main.querySelectorAll('.tm-case')[d.index ?? 0]?.getBoundingClientRect()
        bands.push({ y: row ? row.top + row.height / 2 : (panel ? panel.top + panel.height / 2 : window.innerHeight / 2), w: 30, a: 0.9 })
      }
      if (d.stage === 'verdict') {
        bands.push({ y: panel ? panel.top + panel.height / 2 : window.innerHeight / 2, w: 90, a: 1.4 })
      }
    }
    const mo = new MutationObserver(() => { buildAtlas(); if (loop?.still) loop.queueStill() })
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme-mode', 'data-appearance-theme', 'class', 'style'] })
    window.addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('pointerleave', onLeave)
    window.addEventListener('fs:judge', onJudge)
    return () => {
      loop?.dispose()
      mo.disconnect()
      window.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('fs:judge', onJudge)
    }
  }, [calm])

  return (
    <div className="tm-field" ref={wrap} aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  )
}
