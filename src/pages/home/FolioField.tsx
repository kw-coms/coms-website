import { useEffect, useRef } from 'react'

// The one visual system of the folio scroll home: a circuit lattice drawn on a canvas that stays behind the page. Nodes and traces are
// the club's own subject (circuits, graphs); signals travel along them in the accent. It has a state per scene (dense and bright behind
// the opening, calm behind text, energised while the judge runs), follows the pointer and the scroll, and the opening wordmark first
// assembles out of it. Plain Canvas 2D, no dependency. It pauses when the tab is hidden, adapts its resolution to the frame time, and
// under reduced motion or lite mode it draws a single still frame instead of running.

type Scene = { dens: number; bright: number; pulse: number; lx: number; ly: number; light: number }
const SCENES: Record<string, Scene> = {
  hero: { dens: 1, bright: 1, pulse: 1, lx: 0.74, ly: 0.2, light: 1 },
  figures: { dens: 0.85, bright: 0.7, pulse: 0.8, lx: 0.2, ly: 0.45, light: 0.8 },
  'fs-now': { dens: 0.45, bright: 0.22, pulse: 0.3, lx: 0.86, ly: 0.35, light: 0.45 },
  'fs-club': { dens: 0.4, bright: 0.18, pulse: 0.25, lx: 0.12, ly: 0.3, light: 0.4 },
  'fs-try': { dens: 0.8, bright: 0.6, pulse: 0.55, lx: 0.5, ly: 0.5, light: 0.7 },
  'fs-learn': { dens: 0.35, bright: 0.14, pulse: 0.15, lx: 0.5, ly: 0.45, light: 0.35 },
  'fs-join': { dens: 1, bright: 0.95, pulse: 1.1, lx: 0.5, ly: 0.8, light: 1 },
}
const SCENE_ORDER = ['.fs-opening', '.fs-feature, .fs-figures', '#fs-now', '#fs-club', '#fs-try', '#fs-learn', '#fs-join']
const SCENE_KEYS = ['hero', 'figures', 'fs-now', 'fs-club', 'fs-try', 'fs-learn', 'fs-join']

type Rgb = [number, number, number]
type Palette = { dark: boolean; text: Rgb; accent: Rgb; bg: Rgb; key: string }

const frac = (v: number) => v - Math.floor(v)
const hash = (i: number, j: number, k: number) => frac(Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453)

function parseColor(ctx: CanvasRenderingContext2D, value: string, fallback: Rgb): Rgb {
  if (!value) return fallback
  ctx.fillStyle = '#000'
  ctx.fillStyle = value
  const out = ctx.fillStyle
  if (out.startsWith('#') && out.length === 7) return [parseInt(out.slice(1, 3), 16), parseInt(out.slice(3, 5), 16), parseInt(out.slice(5, 7), 16)]
  const m = out.match(/rgba?\(([^)]+)\)/)
  if (m) { const p = m[1].split(',').map((n) => parseFloat(n)); return [p[0], p[1], p[2]] }
  return fallback
}

function readPalette(ctx: CanvasRenderingContext2D, root: HTMLElement): Palette {
  const css = getComputedStyle(root)
  const get = (name: string) => css.getPropertyValue(name).trim()
  const dark = document.documentElement.getAttribute('data-theme-mode') !== 'light'
  const text = parseColor(ctx, get('--app-text'), dark ? [242, 243, 238] : [22, 24, 29])
  const bg = parseColor(ctx, get('--app-bg'), dark ? [10, 11, 14] : [221, 224, 230])
  const accent = parseColor(ctx, get('--app-accent'), dark ? [200, 245, 80] : [90, 130, 10])
  return { dark, text, accent, bg, key: `${dark}|${text}|${bg}|${accent}` }
}

function glowSprite(rgb: Rgb, size = 64) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')
  if (g) {
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    grad.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},1)`)
    grad.addColorStop(0.25, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.38)`)
    grad.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`)
    g.fillStyle = grad
    g.fillRect(0, 0, size, size)
  }
  return c
}

type Pulse = { i: number; j: number; ni: number; nj: number; t: number; speed: number; hue: number; trail: number[]; tick: number; life: number }
type Ring = { x: number; y: number; r: number; max: number; a: number }
type Particle = { x: number; y: number; sx: number; sy: number; tx: number; ty: number; d: number; s: number }

export default function FolioField({ calm }: { calm: boolean }) {
  const wrap = useRef<HTMLDivElement | null>(null)
  const canvas = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const el = canvas.current
    const box = wrap.current
    const main = box?.parentElement as HTMLElement | null
    const ctx = el?.getContext('2d', { alpha: true, desynchronized: true })
    if (!el || !box || !main || !ctx) return
    const phone = window.matchMedia?.('(max-width: 699px)').matches ?? false
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
    const still = calm || !!conn?.saveData

    let W = 0
    let H = 0
    let dpr = 1
    let tier = 0
    const cell = phone ? 92 : 68
    let pal = readPalette(ctx, main)
    let sprite = glowSprite(pal.accent)
    const cur: Scene = { ...SCENES.hero }
    let target: Scene = SCENES.hero
    let sceneIdx = 0
    let scrollY = window.scrollY
    const pointer = { x: -999, y: -999, sx: -999, sy: -999, last: 0, active: false }
    const pulses: Pulse[] = []
    const rings: Ring[] = []
    let particles: Particle[] = []
    let assembleStart = 0
    let energy = 0
    let running = false
    let raf = 0
    let last = 0
    let ema = 16
    let drawMs = 0
    let slow = 0
    let visible = true
    let lastScene = 0

    const resize = () => {
      const r = box.getBoundingClientRect()
      W = Math.max(1, Math.round(r.width))
      H = Math.max(1, Math.round(r.height))
      dpr = Math.min(window.devicePixelRatio || 1, tier === 0 ? 1.15 : 1)
      el.width = Math.round(W * dpr)
      el.height = Math.round(H * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    // A node by absolute cell (i, j); row0 and off are the scroll parallax (rows scrolled past, and the remainder in px).
    const nodeAt = (i: number, j: number, row0: number, off: number) => ({
      x: i * cell + (hash(i, j, 1) - 0.5) * cell * 0.5,
      y: (j - row0) * cell - off + (hash(i, j, 2) - 0.5) * cell * 0.5,
    })
    // Which neighbours a node is wired to (deterministic per absolute cell, so the lattice scrolls without popping).
    const edges = (i: number, j: number, dens: number): [number, number][] => {
      const out: [number, number][] = []
      if (hash(i, j, 11) < 0.78 && hash(i, j, 14) < dens) out.push([i + 1, j])
      if (hash(i, j, 12) < 0.7 && hash(i, j, 15) < dens) out.push([i, j + 1])
      if (hash(i, j, 13) < 0.2 && hash(i, j, 16) < dens) out.push([i + 1, j + 1])
      return out
    }
    const neighbours = (i: number, j: number, dens: number): [number, number][] => {
      const out = edges(i, j, dens)
      if (hash(i - 1, j, 11) < 0.78 && hash(i - 1, j, 14) < dens) out.push([i - 1, j])
      if (hash(i, j - 1, 12) < 0.7 && hash(i, j - 1, 15) < dens) out.push([i, j - 1])
      if (hash(i - 1, j - 1, 13) < 0.2 && hash(i - 1, j - 1, 16) < dens) out.push([i - 1, j - 1])
      return out
    }

    const spawnPulse = (x?: number, y?: number) => {
      const off = (scrollY * 0.14) % cell
      const row0 = Math.floor((scrollY * 0.14) / cell)
      const cols = Math.ceil(W / cell) + 1
      let i = Math.floor(Math.random() * cols)
      let j = row0 + Math.floor(Math.random() * (Math.ceil(H / cell) + 1))
      if (x !== undefined && y !== undefined) {
        i = Math.round(x / cell)
        j = row0 + Math.round((y + off) / cell)
      }
      const next = neighbours(i, j, cur.dens)
      if (!next.length) return
      const [ni, nj] = next[Math.floor(Math.random() * next.length)]
      pulses.push({ i, j, ni, nj, t: 0, speed: 150 + Math.random() * 170, hue: Math.random(), trail: [], tick: 0, life: 0 })
    }

    const ring = (x: number, y: number, max: number, a = 0.9) => rings.push({ x, y, r: 4, max, a })

    // The opening wordmark assembles out of points sampled from its own glyphs, then the real letters take over.
    const prepareAssembly = () => {
      const spans = [...main.querySelectorAll<HTMLElement>('.fs-opening__fill .fs-letter')]
      if (!spans.length || scrollY > 40) return
      const first = spans[0]
      const css = getComputedStyle(first)
      const size = parseFloat(css.fontSize)
      const off = document.createElement('canvas')
      const g = off.getContext('2d', { willReadFrequently: true })
      if (!g || !size) return
      const step = phone ? 11 : 8
      const pts: { x: number; y: number }[] = []
      g.font = `${css.fontWeight} ${size}px ${css.fontFamily}`
      g.textBaseline = 'alphabetic'
      const m = g.measureText('M')
      const contentH = (m.fontBoundingBoxAscent || size * 0.9) + (m.fontBoundingBoxDescent || size * 0.25)
      for (const span of spans) {
        const rect = span.getBoundingClientRect()
        // The letters start slightly lowered by their entrance animation; measure where they will rest.
        const lift = new DOMMatrix(getComputedStyle(span).transform).m42
        const r = { left: rect.left, top: rect.top - lift, width: rect.width, height: rect.height }
        const w = Math.ceil(r.width + 8)
        const h = Math.ceil(r.height + size * 0.3)
        off.width = w
        off.height = h
        g.font = `${css.fontWeight} ${size}px ${css.fontFamily}`
        g.textBaseline = 'alphabetic'
        g.fillStyle = '#fff'
        const baseline = (r.height - contentH) / 2 + (m.fontBoundingBoxAscent || size * 0.9)
        g.fillText(span.textContent ?? '', 0, baseline + size * 0.02)
        const data = g.getImageData(0, 0, w, h).data
        for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) if (data[(y * w + x) * 4 + 3] > 128) pts.push({ x: r.left + x, y: r.top + y })
      }
      const range = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x)) || 1
      const minX = Math.min(...pts.map((p) => p.x))
      particles = pts.map((p) => {
        const a = Math.random() * Math.PI * 2
        const d = (0.35 + Math.random() * 0.65) * Math.max(W, H) * 0.55
        return { x: 0, y: 0, tx: p.x, ty: p.y, sx: p.x + Math.cos(a) * d, sy: p.y + Math.sin(a) * d * 0.7, d: ((p.x - minX) / range) * 0.45 + Math.random() * 0.25, s: 1.6 + Math.random() * 1.8 }
      })
      assembleStart = performance.now()
    }

    const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`

    const draw = (now: number, dt: number) => {
      const k = 1 - Math.exp(-dt * 2.2)
      for (const key of Object.keys(target) as (keyof Scene)[]) cur[key] += (target[key] - cur[key]) * k
      energy = Math.max(0, energy - dt * 0.35)
      const e = energy
      const bright = Math.min(1.25, cur.bright + e * 0.5)
      const dens = Math.min(1, cur.dens + e * 0.2)
      ctx.clearRect(0, 0, W, H)

      // Ambient pointer: when nobody is pointing, a slow drifting point keeps the field alive.
      if (!pointer.active || now - pointer.last > 3500) {
        pointer.x = W * (0.5 + 0.34 * Math.sin(now / 5200))
        pointer.y = H * (0.45 + 0.3 * Math.sin(now / 7300 + 1.3))
      }
      pointer.sx += (pointer.x - pointer.sx) * (1 - Math.exp(-dt * 6))
      pointer.sy += (pointer.y - pointer.sy) * (1 - Math.exp(-dt * 6))

      // Key light: the one light of the page; the accent on dark, a soft highlight on light.
      const lx = cur.lx * W + (pointer.sx - W / 2) * 0.06
      const ly = cur.ly * H + (pointer.sy - H / 2) * 0.06
      const rad = Math.max(W, H) * 0.75
      const grad = ctx.createRadialGradient(lx, ly, 0, lx, ly, rad)
      if (pal.dark) {
        grad.addColorStop(0, rgba(pal.accent, 0.14 * cur.light))
        grad.addColorStop(0.45, rgba(pal.accent, 0.04 * cur.light))
        grad.addColorStop(1, rgba(pal.accent, 0))
      } else {
        grad.addColorStop(0, 'rgba(255,255,255,' + (0.75 * cur.light).toFixed(3) + ')')
        grad.addColorStop(0.5, 'rgba(255,255,255,' + (0.2 * cur.light).toFixed(3) + ')')
        grad.addColorStop(1, 'rgba(255,255,255,0)')
      }
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, W, H)

      const par = scrollY * 0.14
      const off = par % cell
      const row0 = Math.floor(par / cell)
      const cols = Math.ceil(W / cell) + 2
      const rows = Math.ceil(H / cell) + 3
      const baseA = pal.dark ? 0.05 + 0.13 * bright : 0.045 + 0.2 * bright
      const near = 230
      // Traces: one batched path for the quiet ones, then the ones lit by the pointer.
      ctx.lineWidth = 1
      ctx.strokeStyle = rgba(pal.text, baseA)
      ctx.beginPath()
      const lit: [number, number, number, number, number][] = []
      const nodes: [number, number, number][] = []
      for (let j = -1; j < rows; j++) {
        const aj = row0 + j
        for (let i = -1; i < cols; i++) {
          const pa = nodeAt(i, aj, row0, off)
          const dn = Math.hypot(pa.x - pointer.sx, pa.y - pointer.sy)
          if (dn < near) nodes.push([pa.x, pa.y, 1 - dn / near])
          else if (hash(i, aj, 21) < 0.34 * dens) nodes.push([pa.x, pa.y, 0])
          for (const [ei, ej] of edges(i, aj, dens)) {
            const b = nodeAt(ei, ej, row0, off)
            const mid = Math.hypot((pa.x + b.x) / 2 - pointer.sx, (pa.y + b.y) / 2 - pointer.sy)
            if (mid < near) lit.push([pa.x, pa.y, b.x, b.y, 1 - mid / near])
            else { ctx.moveTo(pa.x, pa.y); ctx.lineTo(b.x, b.y) }
          }
        }
      }
      ctx.stroke()
      for (const [x1, y1, x2, y2, f] of lit) {
        ctx.strokeStyle = rgba(pal.dark ? pal.accent : pal.text, Math.min(0.9, baseA + f * (pal.dark ? 0.5 : 0.35)))
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke()
      }
      // Pads: small squares at nodes; brighter near the pointer.
      for (const [x, y, f] of nodes) {
        const s = 2.2 + f * 2.4
        ctx.fillStyle = f > 0.02 ? rgba(pal.accent, Math.min(1, 0.35 + f * 0.65)) : rgba(pal.text, baseA * 2.2)
        ctx.fillRect(x - s / 2, y - s / 2, s, s)
      }

      // Signals.
      const want = still ? 0 : Math.round((5 + 22 * cur.pulse * bright) * (tier >= 2 ? 0.5 : 1) * (phone ? 0.5 : 1) * (1 + e))
      while (pulses.length < want && Math.random() < 0.35) spawnPulse()
      ctx.globalCompositeOperation = pal.dark ? 'lighter' : 'source-over'
      for (let p = pulses.length - 1; p >= 0; p--) {
        const u = pulses[p]
        u.t += (dt * u.speed * (1 + e * 1.4)) / cell
        u.life += dt
        const a = nodeAt(u.i, u.j, row0, off)
        const b = nodeAt(u.ni, u.nj, row0, off)
        const x = a.x + (b.x - a.x) * Math.min(1, u.t)
        const y = a.y + (b.y - a.y) * Math.min(1, u.t)
        u.tick += dt
        if (u.tick > 0.028) { u.tick = 0; u.trail.push(x, y); if (u.trail.length > 22) u.trail.splice(0, 2) }
        const fade = Math.min(1, u.life * 3) * Math.max(0, 1 - u.life / 9)
        if (u.t >= 1) {
          const next = neighbours(u.ni, u.nj, dens).filter(([i, j]) => !(i === u.i && j === u.j))
          if (!next.length || y < -40 || y > H + 40 || x < -40 || x > W + 40) { pulses.splice(p, 1); continue }
          const [ni, nj] = next[Math.floor(hash(u.ni, u.nj, Math.floor(now / 90) + p) * next.length) % next.length]
          u.i = u.ni; u.j = u.nj; u.ni = ni; u.nj = nj; u.t -= 1
        }
        if (fade <= 0) { pulses.splice(p, 1); continue }
        const tr = u.trail
        if (tr.length > 3) {
          for (let q = 2; q < tr.length; q += 2) {
            ctx.strokeStyle = rgba(pal.accent, (q / tr.length) * 0.7 * fade)
            ctx.lineWidth = 1.6
            ctx.beginPath(); ctx.moveTo(tr[q - 2], tr[q - 1]); ctx.lineTo(tr[q], tr[q + 1]); ctx.stroke()
          }
        }
        if (tier < 2) { ctx.globalAlpha = Math.min(1, 0.9 * fade); ctx.drawImage(sprite, x - 14, y - 14, 28, 28) }
        ctx.globalAlpha = 1
        ctx.fillStyle = rgba(pal.dark ? [255, 255, 245] : pal.accent, fade)
        ctx.fillRect(x - 1.5, y - 1.5, 3, 3)
      }
      ctx.globalAlpha = 1

      // Rings (judge results).
      for (let q = rings.length - 1; q >= 0; q--) {
        const r = rings[q]
        r.r += dt * (r.max * 1.6)
        r.a -= dt * 1.1
        if (r.a <= 0) { rings.splice(q, 1); continue }
        ctx.strokeStyle = rgba(pal.accent, r.a * 0.8)
        ctx.lineWidth = 1.5
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.stroke()
      }
      ctx.globalCompositeOperation = 'source-over'

      // Assembly of the wordmark.
      if (particles.length) {
        const t = (now - assembleStart) / 1000
        if (t > 2.6) particles = []
        else {
          const fadeOut = t < 1.5 ? 1 : Math.max(0, 1 - (t - 1.5) / 0.9)
          ctx.globalCompositeOperation = pal.dark ? 'lighter' : 'source-over'
          for (const p of particles) {
            const u = Math.min(1, Math.max(0, (t - p.d) / 0.95))
            const ease = 1 - Math.pow(1 - u, 4)
            const swirl = Math.sin(u * Math.PI) * 26
            let x = p.sx + (p.tx - p.sx) * ease + swirl * Math.sin(p.d * 20)
            let y = p.sy + (p.ty - p.sy) * ease + swirl * Math.cos(p.d * 20)
            const dx = x - pointer.sx
            const dy = y - pointer.sy
            const dd = dx * dx + dy * dy
            if (pointer.active && dd < 14000) { const f = (1 - dd / 14000) * 22; const l = Math.sqrt(dd) || 1; x += (dx / l) * f; y += (dy / l) * f }
            ctx.fillStyle = rgba(pal.dark ? (u < 1 ? pal.accent : pal.text) : pal.text, (0.25 + 0.75 * ease) * fadeOut)
            ctx.fillRect(x, y, p.s, p.s)
          }
          ctx.globalCompositeOperation = 'source-over'
        }
      }
    }

    const pickScene = () => {
      const mid = window.innerHeight * 0.5
      let idx = 0
      SCENE_ORDER.forEach((sel, i) => {
        const node = main.querySelector(sel)
        if (node && node.getBoundingClientRect().top <= mid) idx = i
      })
      sceneIdx = idx
      target = SCENES[SCENE_KEYS[idx]]
    }

    const frame = (t: number) => {
      raf = 0
      if (!running) return
      const dt = Math.min(0.05, (t - last) / 1000 || 0.016)
      last = t
      scrollY = window.scrollY
      if (t - lastScene > 120) { lastScene = t; pickScene() }
      const palKey = readPaletteKey()
      if (palKey !== pal.key) { pal = readPalette(ctx, main); sprite = glowSprite(pal.accent) }
      const t0 = performance.now()
      draw(t, dt)
      drawMs += (performance.now() - t0 - drawMs) * 0.05
      ;(window as unknown as { __fsField?: { ms: number; tier: number } }).__fsField = { ms: drawMs, tier }
      // Frame-time governor: if frames stay slow, lower the resolution, then drop the glow sprites, then halve the signals.
      ema += ((dt * 1000) - ema) * 0.08
      if (ema > 26) slow += dt; else slow = Math.max(0, slow - dt)
      if (slow > 1.6 && tier < 2) { tier++; slow = 0; ema = 16; if (tier === 1) resize() }
      raf = requestAnimationFrame(frame)
    }
    let palCache = ''
    let palAt = 0
    const readPaletteKey = () => {
      const now = performance.now()
      if (now - palAt > 400) { palAt = now; palCache = readPalette(ctx, main).key }
      return palCache || pal.key
    }

    const start = () => { if (running || still || !visible) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame) }
    const stop = () => { running = false; if (raf) cancelAnimationFrame(raf); raf = 0 }

    // One still frame (reduced motion, lite, data saver): the lattice at its calm state, repainted as the page scrolls.
    let stillFrame = 0
    const paintStill = () => {
      stillFrame = 0
      scrollY = window.scrollY
      pickScene()
      Object.assign(cur, target)
      pal = readPalette(ctx, main)
      pointer.sx = W * 0.62; pointer.sy = H * 0.3
      draw(0, 0)
    }
    const queueStill = () => { if (!stillFrame) stillFrame = requestAnimationFrame(paintStill) }

    resize()
    pickScene()
    Object.assign(cur, target)
    if (!still) {
      main.dataset.field = 'on'
      const go = () => { prepareAssembly(); start() }
      if (document.fonts?.ready) void document.fonts.ready.then(() => requestAnimationFrame(go)); else go()
    } else {
      paintStill()
      window.addEventListener('scroll', queueStill, { passive: true })
    }

    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      pointer.x = event.clientX; pointer.y = event.clientY; pointer.last = performance.now(); pointer.active = true
    }
    const onVisibility = () => { visible = !document.hidden; if (visible) start(); else stop() }
    const onJudge = (event: Event) => {
      const d = (event as CustomEvent).detail as { stage: string; index?: number; state?: string; verdict?: { kind: string } }
      const panel = main.querySelector('.fs-judge__panel')?.getBoundingClientRect()
      if (!panel || still) return
      if (d.stage === 'start') { energy = 1 }
      if (d.stage === 'case') {
        energy = Math.min(1.2, energy + 0.2)
        const row = main.querySelectorAll('.fs-case')[d.index ?? 0]?.getBoundingClientRect()
        const y = row ? row.top + row.height / 2 : panel.top + panel.height / 2
        const x = row ? row.left + row.width * 0.55 : panel.left
        ring(x, y, 70, 0.8)
        for (let n = 0; n < 3; n++) spawnPulse(x - 80 * Math.random(), y)
      }
      if (d.stage === 'verdict') {
        energy = 1.4
        const x = panel.left + panel.width / 2
        const y = panel.top + panel.height / 2
        ring(x, y, Math.max(panel.width, 500) * 0.8, 1)
        ring(x, y, Math.max(panel.width, 500) * 0.5, 0.8)
        for (let n = 0; n < 16; n++) spawnPulse(x + (Math.random() - 0.5) * panel.width, y + (Math.random() - 0.5) * panel.height)
      }
    }
    const ro = new ResizeObserver(() => { resize(); if (still) queueStill() })
    ro.observe(box)
    const mo = new MutationObserver(() => { pal = readPalette(ctx, main); sprite = glowSprite(pal.accent); if (still) queueStill() })
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme-mode', 'data-appearance-theme', 'class', 'style'] })
    const io = new IntersectionObserver((entries) => { visible = entries.some((e) => e.isIntersecting) && !document.hidden; if (visible) start(); else stop() })
    io.observe(main)
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('fs:judge', onJudge)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stop()
      if (stillFrame) cancelAnimationFrame(stillFrame)
      delete main.dataset.field
      ro.disconnect(); mo.disconnect(); io.disconnect()
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('fs:judge', onJudge)
      window.removeEventListener('scroll', queueStill)
      document.removeEventListener('visibilitychange', onVisibility)
      void sceneIdx
    }
  }, [calm])

  return (
    <div className="fs-field" ref={wrap} aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  )
}
