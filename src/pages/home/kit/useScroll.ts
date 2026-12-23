import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

// Scroll behaviour shared by the themed scroll homes. Contract with the markup: the page root holds sections marked
// `data-fs-section` (each with an id). The hooks only write CSS custom properties, so scrolling never triggers layout:
//   root   --fs-p  page progress 0..1
//   section --sp   entrance progress 0..1 (0 = below the fold, 1 = settled)
// Under reduced motion or lite, `motion` stays false, no property is written and the page is already in its finished state.

function useMedia(query: string) {
  const [match, setMatch] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(query).matches)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(query)
    const on = () => setMatch(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return match
}

/** True while the viewport is at least 700px wide (the width at which the wide variants apply). */
export const useWide = () => useMedia('(min-width: 700px)')

/**
 * True while a pinned scene (retro's desktop of windows, the 403 room's camera) has the room it is drawn for. Its pieces are
 * fractions of the viewport: on a tablet, upright or on its side, they shrank until titles broke one letter per line and signs ran
 * off the edge. Narrower screens get the same content as a column.
 */
export const useStageRoom = () => useMedia('(min-width: 1200px)')

/** True once the element has come within `margin` of the viewport; stays true. Use it to load heavy pieces (the judge) just before they are needed. */
export function useNear(ref: RefObject<Element | null>, margin: string) {
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (near || !el) return
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setNear(true); io.disconnect() } }, { rootMargin: margin })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, margin, near])
  return near
}

/**
 * Switches motion on only when it is allowed (`calm` false) and observable, and records which sections are already on screen
 * at that moment so they do not play an entrance. Returns `motion` and `seen` (sections that have come into view).
 */
export function useReveal(root: RefObject<HTMLElement | null>, calm: boolean) {
  const [seen, setSeen] = useState<Set<string>>(() => new Set())
  const [motion, setMotion] = useState(false)
  useLayoutEffect(() => {
    const el = root.current
    if (!el || calm || typeof IntersectionObserver === 'undefined') return
    const visible = new Set<string>()
    for (const section of el.querySelectorAll<HTMLElement>('[data-fs-section]')) {
      if (section.getBoundingClientRect().top < window.innerHeight) visible.add(section.id)
    }
    // Measured before paint on purpose: sections already on screen must not play an entrance.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSeen(visible)
    setMotion(true)
    return () => setMotion(false)
  }, [root, calm])
  return { motion, seen, setSeen }
}

export type Put = (target: HTMLElement, name: string, value: string) => void
export type Frame = { el: HTMLElement; vh: number; sections: HTMLElement[]; tops: number[]; put: Put; motion: boolean }

/**
 * One rAF scroll loop, reads first and writes after. Writes --fs-p on the root and (with motion) --sp on each section,
 * reports the current section id, and marks sections as seen. A theme adds its own custom properties through `read`
 * (called first, returns a closure that writes) so its extra reads and writes stay in the same batch.
 */
export function useScrollLoop(
  root: RefObject<HTMLElement | null>,
  o: { motion: boolean; deps?: unknown[]; onActive: (id: string) => void; setSeen: React.Dispatch<React.SetStateAction<Set<string>>>; read?: (f: Omit<Frame, 'put' | 'motion'>) => ((f: Frame) => void) | void },
) {
  const latest = useRef(o)
  useEffect(() => { latest.current = o })
  useEffect(() => {
    const el = root.current
    if (!el) return
    const sections = [...el.querySelectorAll<HTMLElement>('[data-fs-section]')]
    const clamp = (v: number) => Math.min(1, Math.max(0, v))
    const last = new Map<Element, string>()
    const put: Put = (target, name, value) => { if (last.get(target) !== name + value) { last.set(target, name + value); target.style.setProperty(name, value) } }
    let frame = 0
    const measure = () => {
      frame = 0
      const { motion, onActive, setSeen, read } = latest.current
      const vh = window.innerHeight
      const range = el.scrollHeight - vh
      const top = el.getBoundingClientRect().top
      const tops = sections.map((s) => s.getBoundingClientRect().top)
      const write = read?.({ el, vh, sections, tops })
      put(el, '--fs-p', String(range > 0 ? clamp(-top / range) : 0))
      let current = sections[0]?.id
      sections.forEach((s, i) => { if (tops[i] <= vh * 0.35) current = s.id })
      if (current) onActive(current)
      if (motion) sections.forEach((s, i) => put(s, '--sp', clamp((vh * 0.94 - tops[i]) / (vh * 0.42)).toFixed(3)))
      if (write) write({ el, vh, sections, tops, put, motion })
      setSeen((prev) => {
        let next: Set<string> | null = null
        sections.forEach((s, i) => { if (!prev.has(s.id) && tops[i] < vh * 0.85) { next = next ?? new Set(prev); next.add(s.id) } })
        return next ?? prev
      })
    }
    const on = () => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    window.addEventListener('scroll', on, { passive: true })
    window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); if (frame) cancelAnimationFrame(frame) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, o.motion, ...(o.deps ?? [])])
}
