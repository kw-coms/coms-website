// The lifecycle every canvas background of a themed scroll home needs, without any drawing: a resolution capped by device pixel
// ratio, a loop that pauses while the tab is hidden or the page is off screen, a frame-time governor that lowers the tier
// (0 full, 1 lower resolution, 2 lighter effects: the drawing decides what a tier means) when frames stay slow, and a single
// still frame instead of a loop under reduced motion, lite mode or data saver. The theme supplies `draw`.

export type LoopOptions = {
  canvas: HTMLCanvasElement
  /** The element whose box the canvas fills. */
  host: HTMLElement
  /** The element whose visibility pauses the loop (usually the page root). */
  watch: HTMLElement
  /** Reduced motion or lite (useCalm). */
  calm: boolean
  /** Device pixel ratio cap at tier 0; later tiers use 1. Default 1.15. */
  maxDpr?: number
  draw: (t: number, dt: number) => void
  /** Called with the new size after every resize. */
  onResize?: (w: number, h: number) => void
  /** Called once before a still frame is drawn, to settle the scene state. */
  prepareStill?: () => void
  /** Called once per running frame before `draw` (cheap bookkeeping such as choosing the current scene). */
  tick?: (t: number) => void
}

export type CanvasLoop = {
  ctx: CanvasRenderingContext2D
  /** True when no loop runs: calm, lite or data saver. Draw one still frame per scroll instead. */
  still: boolean
  state: { w: number; h: number; dpr: number; tier: number; drawMs: number }
  start: () => void
  stop: () => void
  resize: () => void
  queueStill: () => void
  dispose: () => void
}

export function createCanvasLoop(o: LoopOptions): CanvasLoop | null {
  const ctx = o.canvas.getContext('2d', { alpha: true, desynchronized: true })
  if (!ctx) return null
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  const still = o.calm || !!conn?.saveData
  const state = { w: 0, h: 0, dpr: 1, tier: 0, drawMs: 0 }
  let running = false
  let visible = true
  let raf = 0
  let last = 0
  let ema = 16
  let slow = 0
  let stillFrame = 0

  const resize = () => {
    const r = o.host.getBoundingClientRect()
    state.w = Math.max(1, Math.round(r.width))
    state.h = Math.max(1, Math.round(r.height))
    state.dpr = Math.min(window.devicePixelRatio || 1, state.tier === 0 ? (o.maxDpr ?? 1.15) : 1)
    o.canvas.width = Math.round(state.w * state.dpr)
    o.canvas.height = Math.round(state.h * state.dpr)
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0)
    o.onResize?.(state.w, state.h)
  }

  const frame = (t: number) => {
    raf = 0
    if (!running) return
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016)
    last = t
    o.tick?.(t)
    const t0 = performance.now()
    o.draw(t, dt)
    state.drawMs += (performance.now() - t0 - state.drawMs) * 0.05
    ;(window as unknown as { __fsField?: { ms: number; tier: number } }).__fsField = { ms: state.drawMs, tier: state.tier }
    // Frame-time governor: slow frames for a while lower the tier once; the drawing reads state.tier.
    ema += (dt * 1000 - ema) * 0.08
    if (ema > 26) slow += dt
    else slow = Math.max(0, slow - dt)
    if (slow > 1.6 && state.tier < 2) {
      state.tier++
      slow = 0
      ema = 16
      if (state.tier === 1) resize()
    }
    raf = requestAnimationFrame(frame)
  }

  const start = () => {
    if (running || still || !visible) return
    running = true
    last = performance.now()
    raf = requestAnimationFrame(frame)
  }
  const stop = () => {
    running = false
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }
  const paintStill = () => {
    stillFrame = 0
    o.prepareStill?.()
    o.draw(0, 0)
  }
  const queueStill = () => {
    if (!stillFrame) stillFrame = requestAnimationFrame(paintStill)
  }

  const onVisibility = () => {
    visible = !document.hidden
    if (visible) start()
    else stop()
  }
  const ro = new ResizeObserver(() => {
    resize()
    if (still) queueStill()
  })
  ro.observe(o.host)
  const io = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting) && !document.hidden
    if (visible) start()
    else stop()
  })
  io.observe(o.watch)
  document.addEventListener('visibilitychange', onVisibility)
  if (still) window.addEventListener('scroll', queueStill, { passive: true })
  resize()

  return {
    ctx,
    still,
    state,
    start,
    stop,
    resize,
    queueStill,
    dispose: () => {
      stop()
      if (stillFrame) cancelAnimationFrame(stillFrame)
      ro.disconnect()
      io.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('scroll', queueStill)
    },
  }
}
