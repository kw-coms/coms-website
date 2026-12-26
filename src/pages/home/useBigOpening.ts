import { useLayoutEffect, useState, type RefObject } from 'react'

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (v: number) => v * v * (3 - 2 * v)

// Of the site's typeface, in em of a line as high as its letters: where capitals begin and how tall they are.
const CAP_TOP = 0.145
const CAP = 0.715
const VARIABLES = ['--big', '--shrink', '--spread', '--mark-y', '--words-y', '--front-y']

/**
 * The club's name begins as wide as the page and settles into its place while the first screen is held; the front work comes up
 * from below. Everything is laid out where it ends, so without this hook the page is simply in its finished state. Scrolling
 * writes two numbers (--settle-name the name, --settle-work the work, 0 to 1), and only transforms and opacity follow them. They are written on the few
 * things that move and are not inherited: on the stage they would restyle every work of the wall for each frame.
 *
 * Returns whether the name does this: one that needs more than a line in its place stays an ordinary heading.
 * `parts` changes when other things take part: the front work arrives, or a sign-in puts other words under the name.
 */
export function useBigOpening(stage: RefObject<HTMLElement | null>, wanted: boolean, name: string, parts: string) {
  const [fits, setFits] = useState(false)
  useLayoutEffect(() => {
    const el = stage.current
    const pin = el?.firstElementChild as HTMLElement | null
    const intro = pin?.querySelector<HTMLElement>('.compact-home__intro')
    const title = intro?.querySelector('h1')
    const mark = title?.firstElementChild as HTMLElement | null
    if (!wanted || !el || !pin || !intro || !title || !mark) return
    const set = (key: string, value: string) => el.style.setProperty(key, value)
    const movers = {
      '--settle-name': [mark, ...intro.querySelectorAll<HTMLElement>(':scope > :not(h1)')],
      '--settle-work': [...pin.querySelectorAll<HTMLElement>('.works-wall__columns, .works-wall__columns > div, .works-wall__light, .works-front')],
    }
    const move = (key: keyof typeof movers, value: string) => movers[key].forEach((box) => box.style.setProperty(key, value))
    const clear = () => {
      VARIABLES.forEach((key) => el.style.removeProperty(key))
      for (const key of ['--settle-name', '--settle-work'] as const) movers[key].forEach((box) => box.style.removeProperty(key))
    }
    let frame = 0
    let gone = false
    const follow = () => {
      frame = 0
      const range = el.offsetHeight - pin.offsetHeight
      const p = range > 0 ? clamp01((pin.getBoundingClientRect().top - el.getBoundingClientRect().top) / range) : 1
      move('--settle-name', smooth(clamp01(p / 0.8)).toFixed(4))
      move('--settle-work', smooth(clamp01((p - 0.1) / 0.9)).toFixed(4))
    }
    const measure = () => {
      if (gone) return
      const end = Number.parseFloat(getComputedStyle(title).fontSize)
      mark.style.cssText = 'width: max-content; white-space: nowrap; font-size: 100px'
      const perEm = mark.offsetWidth / 100
      mark.style.cssText = ''
      const oneLine = perEm * end <= intro.offsetWidth
      setFits(oneLine)
      if (!oneLine) return clear()
      const height = pin.offsetHeight
      const page = document.documentElement.clientWidth
      const big = Math.min(Math.max(el.offsetWidth, page * 0.86) / perEm, height * 0.52)
      // On a wide screen the name is wider than the page's column: the words and the work begin at its edges and draw in with it.
      set('--spread', `${Math.max(0, (big * perEm - el.offsetWidth) / 2).toFixed(1)}px`)
      const top = Math.max(48, height * 0.085)
      const introTop = intro.getBoundingClientRect().top - pin.getBoundingClientRect().top
      const words = intro.offsetHeight - title.offsetHeight
      const under = top + CAP * big
      set('--big', `${big.toFixed(1)}px`)
      set('--shrink', String(end / big))
      set('--mark-y', `${(top - CAP_TOP * big - introTop).toFixed(1)}px`)
      // The words stand low on the first screen, but never on the name.
      set('--words-y', `${(Math.max(under + 28, height - words - height * 0.085) - introTop - title.offsetHeight).toFixed(1)}px`)
      const front = pin.querySelector<HTMLElement>('.works-front')
      if (front) set('--front-y', `${Math.max(0, Math.max(under + 40, height * 0.62) - (height - front.offsetHeight) / 2).toFixed(1)}px`)
      follow()
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(follow) }
    // The front work is partly below the screen at first: whoever goes to it with the keyboard, or picks another, gets to see it whole.
    const settle = (behavior: ScrollBehavior) => {
      const held = Number.parseFloat(getComputedStyle(pin).top) || 0
      const left = el.getBoundingClientRect().top - held + el.offsetHeight - pin.offsetHeight
      if (left > 0) window.scrollBy({ top: left, behavior })
    }
    const onFocus = ({ target }: FocusEvent) => {
      if (!(target instanceof Element) || !target.matches('.works-front :focus-visible')) return
      settle('instant')
      follow()
    }
    const onClick = ({ target }: MouseEvent) => { if (target instanceof Element && target.closest('[data-tile]')) settle('smooth') }
    measure()
    // Also the first time the class is on: only then is the stage longer than the screen it holds.
    const size = new ResizeObserver(measure)
    for (const box of [el, pin, intro]) size.observe(box)
    void document.fonts?.ready.then(measure)
    window.addEventListener('scroll', onScroll, { passive: true })
    // A wide window made narrower changes none of those boxes, but the name is as wide as the window.
    window.addEventListener('resize', measure)
    pin.addEventListener('focusin', onFocus)
    pin.addEventListener('click', onClick)
    return () => {
      gone = true
      size.disconnect()
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', measure)
      pin.removeEventListener('focusin', onFocus)
      pin.removeEventListener('click', onClick)
      if (frame) cancelAnimationFrame(frame)
      clear()
    }
  }, [stage, wanted, name, parts])
  return wanted && fits
}
