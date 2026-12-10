import { useEffect, useRef } from 'react'
import { createCanvasLoop, type CanvasLoop } from '../../kit/canvasLoop'

// The background of the terminal scroll home: a slow field of dim characters, like a screen with old output still faintly
// burning in. It drifts slower than the page (parallax), flickers a character now and then, wakes under the pointer (the
// glyphs there scramble and brighten), is denser behind the opening and the join call than behind reading text, and answers
// the judge: every test case that finishes sends a bright band across the screen at the height of its row. The loop's
// lifecycle (resolution cap, pausing, frame-time tiers, one still frame when calm) is the kit's; this file only draws.

const GLYPHS = '0123456789ABCDEF{}[]<>/;=+-*#$%&|~^_:.?!'
type Scene = { dens: number; bright: number }
const SCENES: Record<string, Scene> = {
  hero: { dens: 1, bright: 1 },
  'tm-now': { dens: 0.5, bright: 0.7 },
  'tm-club': { dens: 0.4, bright: 0.6 },
  'tm-try': { dens: 0.75, bright: 0.9 },
  'tm-learn': { dens: 0.4, bright: 0.6 },
  'tm-join': { dens: 1, bright: 1 },
}
const SCENE_ORDER: [string, string][] = [['hero', '.tm-opening'], ['tm-now', '#tm-now'], ['tm-club', '#tm-club'], ['tm-try', '#tm-try'], ['tm-learn', '#tm-learn'], ['tm-join', '#tm-join']]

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
    const cur: Scene = { ...SCENES.hero }
    let target: Scene = SCENES.hero
    let scrollY = window.scrollY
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

    const pickScene = () => {
      const mid = window.innerHeight * 0.5
      let key = SCENE_ORDER[0][0]
      for (const [name, sel] of SCENE_ORDER) {
        const node = main.querySelector(sel)
        if (node && node.getBoundingClientRect().top <= mid) key = name
      }
      target = SCENES[key]
    }

    const draw = (t: number, dt: number) => {
      if (!loop || !atlas) return
      const { ctx } = loop
      const time = t / 1000
      const k = 1 - Math.exp(-dt * 2.4)
      cur.dens += (target.dens - cur.dens) * k
      cur.bright += (target.bright - cur.bright) * k
      pointer.power += ((pointer.on ? 1 : 0) - pointer.power) * (1 - Math.exp(-dt * 6))
      ctx.clearRect(0, 0, W, H)
      const drift = scrollY * 0.12
      const row0 = Math.floor(drift / CH)
      const off = drift - row0 * CH
      const cols = Math.ceil(W / CW) + 1
      const rows = Math.ceil(H / CH) + 1
      const baseDens = (phone ? 0.1 : 0.14) * cur.dens * (tier >= 2 ? 0.5 : 1)
      const step = tier >= 1 ? 2 : 1
      const R = 120
      const R2 = R * R
      for (let n = bands.length - 1; n >= 0; n--) {
        const b = bands[n]
        b.a -= dt * 1.15
        b.w += dt * 240
        if (b.a <= 0) bands.splice(n, 1)
      }
      for (let j = 0; j < rows; j += step) {
        const abs = row0 + j
        const y = j * CH - off
        const cy = y + CH / 2
        let bandBoost = 0
        for (const b of bands) {
          const d = Math.abs(cy - b.y)
          if (d < b.w) bandBoost += (1 - d / b.w) * b.a * 0.55
        }
        const dyp = cy - pointer.y
        for (let i = 0; i < cols; i++) {
          const h = hash(i, abs, 1)
          const x = i * CW
          let near = 0
          if (pointer.power > 0.02) {
            const dx = x + CW / 2 - pointer.x
            const d2 = dx * dx + dyp * dyp
            if (d2 < R2) near = (1 - d2 / R2) * pointer.power
          }
          if (h > baseDens + near * 0.5 + bandBoost * 0.35) continue
          const phase = Math.floor(time * 0.35 + h * 24 + near * time * 6)
          const g = Math.floor(hash(i, abs, phase + 3) * GLYPHS.length)
          const tw = 0.5 + 0.5 * Math.sin(time * (0.5 + h * 1.6) + h * 60)
          const a = (0.05 + 0.1 * tw) * cur.bright + near * 0.26 + bandBoost
          ctx.globalAlpha = Math.min(0.85, a)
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
        scrollY = window.scrollY
        pickScene()
        const color = readGlyph()
        if (color !== glyph) buildAtlas()
      },
      prepareStill: () => {
        scrollY = window.scrollY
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
