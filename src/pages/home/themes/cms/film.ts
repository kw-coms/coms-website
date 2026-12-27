import { attachOpening } from './opening'

export const stops = [0, .268, .499, .738, 1]
const clamp = (x: number) => Math.max(0, Math.min(1, x))
function ease(x: number, a: number, b: number) {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// Keep the previous frame on screen until the next one is decoded, even on a fast reverse scroll.
function player(image: HTMLImageElement, prefix: string, frames: number) {
  let requested = image.getAttribute('src')
  return (progress: number, override?: string) => {
    const frame = String(Math.round(clamp(progress) * (frames - 1))).padStart(prefix ? 2 : 3, '0')
    const src = override ?? '/cms/' + prefix + frame + '.webp'
    if (requested === src) return
    requested = src
    const pending = new Image()
    pending.onload = () => {
      if (image.isConnected && requested === src) image.src = src
    }
    pending.src = src
  }
}

export function mountFilm(root: HTMLElement, calm: boolean, onChange: (step: number) => void) {
  const stage = root.querySelector<HTMLElement>('.cms-pin')!
  const cube = root.querySelector<HTMLImageElement>('.cms-cube')!
  const main = player(cube, '', 48)
  const chapters = Array.from(root.querySelectorAll<HTMLElement>('.cms-pass'), (el, i) => ({
    el, paint: player(el.querySelector('img')!, i + '-', 19),
  }))
  const demo = root.querySelector<HTMLElement>('.cms-demo')!
  const letter = chapters[0].el.querySelector('img')!
  // The C plate in cube frame 047 is the initial 720px letter projected at
  // (27,331) with scale .68 in the 888px source. Measure once per layout.
  function alignPlate() {
    letter.style.transform = 'none'
    const target = letter.getBoundingClientRect()
    const host = stage.getBoundingClientRect()
    const size = cube.offsetWidth
    const dx = host.left + host.width / 2 + (27 + 360 * .68 - 444) / 888 * size
    const dy = host.top + host.height * .45 + (331 + 360 * .68 - 444) / 888 * size
    letter.style.setProperty('--plate-x', (dx - target.left - target.width / 2) + 'px')
    letter.style.setProperty('--plate-y', (dy - target.top - target.height / 2) + 'px')
    letter.style.setProperty('--plate-k', String(size * 720 * .68 / 888 / target.width))
    letter.style.removeProperty('transform')
  }
  let frame = 0
  let current = -1
  // The last cube and first C share a contour. Decode both before the crossfade.
  if (!calm) {
    for (const src of ['/cms/047.webp', '/cms/0-00.webp']) {
      const image = new Image()
      image.src = src
      void image.decode().catch(() => { /* The frame player retries on demand. */ })
    }
  }
  const opening = calm ? null : attachOpening(stage, queue)
  const draw = () => {
    frame = 0
    const pos = clamp(-root.getBoundingClientRect().top / Math.max(1, root.offsetHeight - stage.clientHeight))
    const step = pos < .18 ? 0 : pos < .36 ? 1 : pos < .605 ? 2 : pos < .87 ? 3 : 4
    if (step !== current) {
      current = step
      onChange(step)
    }
    const p = calm ? stops[step] : pos
    const end = ease(p, .855, .97)
    const set = (key: string, value: number) => stage.style.setProperty('--' + key, String(value))
    set('cover', 1 - ease(p, .025, .13))
    set('unfold', ease(p, .005, .113))
    set('cube', 1 - ease(p, .126, .151) + ease(p, .79, .869))
    set('join', end)
    set('build', ease(p, .32, .49) * (1 - ease(p, .55, .73)))
    const pose = opening?.sample(p)
    if (p < .19) main(p / .12, pose)
    if (p > .78) main(1 - ease(p, .79, .98))
    const spans = [[.151,.242,.31,.395],[.32,.455,.54,.64],[.555,.7,.788,.86]]
    chapters.forEach(({ el, paint }, i) => {
      const [a,b,c,d] = spans[i]
      const show = ease(p,a,b)
      const hide = ease(p,c,d)
      const opacity = (i === 0 ? ease(p,.12,.14) : ease(p,a,a+.064)) * (1-hide)
      el.style.opacity = String(opacity)
      if (!opacity) return
      el.style.setProperty('--copy', String(ease(p,a+.047,b)))
      el.style.setProperty('--offset', String(1-show-hide))
      paint(show)
    })
    demo.style.opacity = String(ease(p,.19,.24) * (1-ease(p,.77,.85)))
    demo.style.setProperty('--render',String(ease(p,.31,.46)))
    demo.style.setProperty('--publish',String(ease(p,.55,.71)))
  }
  function queue() { if (!frame) frame = requestAnimationFrame(draw) }
  const observer = new ResizeObserver(alignPlate)
  observer.observe(stage)
  observer.observe(letter.parentElement!)
  alignPlate()
  addEventListener('scroll', queue, {passive:true})
  addEventListener('resize', queue)
  draw()
  return () => {
    removeEventListener('scroll', queue)
    removeEventListener('resize', queue)
    opening?.dispose()
    observer.disconnect()
    cancelAnimationFrame(frame)
  }
}
