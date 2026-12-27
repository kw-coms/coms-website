// C, O, M, apostrophe and s in the wordmark's 770-unit viewBox.
const centres = [92, 278, 491, 635, 697]
const initials = [0, 2, 4]
const played = new Set<string>()

export function attachOpening(stage: HTMLElement, queue: () => void) {
  const sessionKey = stage.classList.contains('cms-pin') ? 'kwcoms-cms-hint:v1' : 'kwcoms-cms-compact:v1'
  const title = stage.querySelector('h1')!
  const cube = stage.querySelector<HTMLElement>('.cms-cube-stage')!
  const letters = [...title.querySelectorAll('path')]
  const mouse = matchMedia('(any-hover:hover) and (any-pointer:fine)')
  let start = 0
  let face = 0
  let depth = 0
  let lastTime = 0
  let timer = 0
  let moving = false
  let lit = false
  let cursor: number | null = null

  function light(x: number | null, amount = 1) {
    if (x === null && !lit) return
    lit = x !== null
    const scale = 770 / title.getBoundingClientRect().width
    letters.forEach((el, i) => {
      const weight = x === null ? 0 : amount * Math.exp(-(((centres[i] - x) / 119) ** 2))
      el.style.setProperty('--lift', -weight * Math.min(14 * scale, 23) + 'px')
      el.style.setProperty('--light', weight * 32 + '%')
    })
  }

  function stop() {
    clearTimeout(timer)
    cursor = null
    start = 0
    light(null)
  }

  function leave() {
    stop()
    queue()
  }

  function point(event: PointerEvent) {
    if (moving || !mouse.matches || event.pointerType !== 'mouse') return
    const r = title.getBoundingClientRect()
    const x = (event.clientX - r.left) / r.width
    const y = (event.clientY - r.top) / r.height
    let target: number | null = null
    if (x > -.035 && x < 1.035 && y > 0 && y < 1) {
      target = x * 770
    } else {
      // Hit-test the closed pose so that sliding the panel never moves its own target.
      const box = cube.getBoundingClientRect()
      const u = (event.clientX - box.left) / box.width
      const v = (event.clientY - box.top) / box.height
      if (u > .14 && u < .86 && v > .13 + .37 * Math.abs(u - .48) && v < .87 - .44 * Math.abs(u - .52)) {
        target = centres[initials[v < .45 - .39 * Math.abs(u - .52) ? 2 : u < .52 ? 0 : 1]]
      }
    }
    if (target === cursor) return
    if (target !== null && (start || cursor === null)) stop()
    cursor = target
    light(cursor)
    queue()
  }

  timer = window.setTimeout(() => {
    if (played.has(sessionKey) || moving || document.hidden || lit) return
    try {
      if (sessionStorage.getItem(sessionKey)) return
      sessionStorage.setItem(sessionKey, '1')
    } catch { /* Fall back to the in-memory flag if storage is disabled. */ }
    played.add(sessionKey)
    start = performance.now()
    queue()
  }, 450)

  function sample(progress: number) {
    if ((progress > 0) !== moving) {
      moving = progress > 0
      stage.toggleAttribute('data-moving', moving)
      stop()
    }
    const now = performance.now()
    const dt = Math.min(40, now - lastTime)
    lastTime = now
    if (start) {
      const t = (now - start) / 720
      if (t < 3) {
        face = Math.floor(t)
        const wave = Math.sin(Math.PI * (t - face)) ** 2
        light(centres[initials[face]], wave * .74)
        depth = wave * (mouse.matches ? 6 : 5)
        queue()
      } else {
        depth = 0
        stop()
      }
    } else if (cursor !== null || depth > 0) {
      const desired = initials.findIndex(i => cursor !== null && Math.abs(centres[i] - cursor) < 95)
      if (depth === 0 && desired >= 0) face = desired
      const goal = desired === face ? 8 : 0
      const speed = moving ? .08 : goal ? .034 : .052
      depth += Math.sign(goal - depth) * Math.min(Math.abs(goal - depth), dt * speed)
      // A quick wheel or touch jump must never carry the hover pose into the C handoff.
      if (moving) depth = Math.min(depth, Math.max(0, 8 * (1 - progress / .026)))
      if (depth !== goal || (desired >= 0 && desired !== face)) queue()
    }
    const t = depth / 8
    const frame = Math.round(start ? depth : 8 * t * t * (3 - 2 * t))
    return frame ? `/cms/open/${face}-0${frame}.webp` : undefined
  }

  document.addEventListener('pointermove', point, { passive: true })
  document.documentElement.addEventListener('pointerleave', leave)
  document.addEventListener('keydown', leave)
  window.addEventListener('blur', leave)
  return {
    sample,
    dispose() {
      stop()
      stage.removeAttribute('data-moving')
      document.removeEventListener('pointermove', point)
      document.documentElement.removeEventListener('pointerleave', leave)
      document.removeEventListener('keydown', leave)
      window.removeEventListener('blur', leave)
    },
  }
}
