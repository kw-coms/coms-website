import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { isTyping } from './reader'

/** One lesson chapter (`section.part`) of the step reader, with the three slots its finish block is drawn into. */
export type StepChapter = {
  id: string
  title: string
  el: HTMLElement
  /** React portal targets at the end of the chapter: choice questions, the algorithm cards owned by exercises/inline.ts, the buttons. */
  slots: { quiz: HTMLElement; problems: HTMLElement; actions: HTMLElement; head: HTMLElement; intro: HTMLElement }
  /** Estimated reading time in minutes, from the chapter's text and code blocks. */
  minutes: number
  /** The chapter's sections (`h3[id]`), for the "이 장에서" list and the side outline. */
  subs: { id: string; title: string }[]
}

/** A heading's text with a space after its `.num` ("1-1" + "값의 종류"); the markup has none, the layout spaces them with a margin. */
function headingText(h: HTMLElement) {
  const num = h.querySelector('.num')?.textContent?.trim()
  const rest = Array.from(h.childNodes).filter((n) => !(n instanceof Element && n.classList.contains('num'))).map((n) => n.textContent).join('').trim()
  return num ? `${num} ${rest}` : (h.textContent ?? '').trim()
}

/** Korean prose reads at roughly 500 characters a minute; a code block costs half a minute. */
function readingMinutes(el: HTMLElement) {
  return Math.max(1, Math.round((el.textContent ?? '').replace(/\s+/g, '').length / 500 + el.querySelectorAll('pre.code').length * 0.5))
}

export type GoOptions = {
  /** Element id inside the target chapter to scroll to instead of the chapter top. */
  anchor?: string
  /** A reader's own action: moves keyboard focus to the new chapter heading and writes the chapter id to the URL. */
  user?: boolean
  /** Skip the slide (deep links, restores). */
  instant?: boolean
}

const positionKey = (courseId: string) => `coms-study-pos:${courseId}`
const SLIDE_MS = 260
/** Where a horizontal swipe must not turn the page: the thing under the finger scrolls or is played with sideways. */
const SWIPE_BLOCKERS = 'pre, .table-wrap, .demo, figure.circuit, .cm-editor, textarea, input, select, [data-scroll-region], .pg-stage'
/** Arrow keys belong to these when focus is inside them. */
const ARROW_BLOCKERS = 'pre, .table-wrap, .demo, figure.circuit, .pg-stage, [data-scroll-region], [role="slider"], [role="tablist"], [role="menu"], [role="listbox"], audio, video'

function decode(hash: string) {
  const raw = hash.replace(/^#/, '')
  try { return decodeURIComponent(raw) } catch { return raw }
}

/** Index of the chapter holding an element id (or a `#code-N` / `#pg=N.` playground link); -1 when there is none. */
function locate(root: HTMLElement, list: StepChapter[], hash: string) {
  const anchor = decode(hash)
  if (!anchor) return -1
  const block = /^code-(\d+)$/.exec(anchor) ?? /^pg=(\d{1,4})\./.exec(anchor)
  const target = block ? root.querySelectorAll('pre.code')[Number(block[1])] : document.getElementById(anchor)
  const section = target?.closest('section.part')
  return section ? list.findIndex((chapter) => chapter.el === section) : -1
}

function scrollsSideways(target: Element | null, stop: Element) {
  for (let node = target; node && node !== stop; node = node.parentElement) {
    if (node.scrollWidth <= node.clientWidth + 1) continue
    const overflow = getComputedStyle(node).overflowX
    if (overflow === 'auto' || overflow === 'scroll') return true
  }
  return false
}

/** The two spots of a generated chapter opener: `head` above the title (chapter number, reading time), `intro` under the lead ("이 장에서"). */
function opener(el: HTMLElement, cleanups: Array<() => void>) {
  const make = (name: string) => { const node = document.createElement('div'); node.className = `step-opener-${name}`; cleanups.push(() => node.remove()); return node }
  const head = make('head')
  const intro = make('intro')
  const title = el.querySelector(':scope > h2')
  title?.before(head)
  const lead = el.querySelector(':scope > p.lead')
  ;(lead ?? title)?.after(intro)
  return { head, intro }
}

/**
 * The lesson as pages: one chapter on screen, the rest laid out sideways (CSS in study.css, `.study-main[data-step]`).
 * This hook only toggles state on the trusted lesson markup (current / leaving / offset), and moves between chapters from
 * the stepper, keys, swipes, deep links and in-page anchors. Everything it adds is removed on cleanup.
 */
export function useStepReader(rootRef: RefObject<HTMLElement | null>, ready: boolean, courseId: string, calm: boolean) {
  const [chapters, setChapters] = useState<StepChapter[]>([])
  const [index, setIndex] = useState(0)
  const [resume, setResume] = useState<StepChapter | null>(null)
  const [heroMeta, setHeroMeta] = useState<HTMLElement | null>(null)
  const calmRef = useRef(calm)
  const indexRef = useRef(0)
  const listRef = useRef<StepChapter[]>([])
  const mainRef = useRef<HTMLElement | null>(null)
  const timer = useRef(0)

  useEffect(() => { calmRef.current = calm; mainRef.current?.toggleAttribute('data-calm', calm) }, [calm])

  const apply = useCallback((target: number, animate: boolean) => {
    const main = mainRef.current
    const list = listRef.current
    if (!main) return
    const previous = indexRef.current
    window.clearTimeout(timer.current)
    const slide = animate && !calmRef.current && previous !== target
    main.toggleAttribute('data-settled', !slide)
    list.forEach((chapter, k) => {
      chapter.el.style.setProperty('--d', String(k - target))
      chapter.el.classList.toggle('is-current', k === target)
      chapter.el.classList.toggle('is-leaving', slide && k === previous)
    })
    if (slide) {
      timer.current = window.setTimeout(() => {
        main.setAttribute('data-settled', '')
        list.forEach((chapter) => chapter.el.classList.remove('is-leaving'))
      }, SLIDE_MS + 40)
    }
    indexRef.current = target
    setIndex(target)
  }, [])

  const chapterOfHash = useCallback((hash: string) => (rootRef.current ? locate(rootRef.current, listRef.current, hash) : -1), [rootRef])

  const go = useCallback((target: number, options: GoOptions = {}) => {
    const list = listRef.current
    const chapter = list[target]
    if (!chapter) return
    if (target !== indexRef.current) apply(target, !options.instant)
    try { localStorage.setItem(positionKey(courseId), chapter.id) } catch { /* Storage blocked. */ }
    const anchor = options.anchor ? document.getElementById(options.anchor) : null
    if (options.user || anchor) {
      const hash = `#${anchor ? options.anchor : chapter.id}`
      if (location.hash !== hash) history.replaceState(history.state, '', `${location.pathname}${location.search}${hash}`)
    }
    if (anchor) anchor.scrollIntoView({ behavior: 'instant' as ScrollBehavior })
    else if (options.user) {
      if (target === 0) window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
      else chapter.el.scrollIntoView({ behavior: 'instant' as ScrollBehavior })
    }
    if (options.user) {
      const heading = chapter.el.querySelector<HTMLElement>('h2')
      if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }) }
    }
  }, [apply, courseId])

  /** Shows the chapter that holds `hash` without scrolling; returns its index or -1. */
  const reveal = useCallback((hash: string) => {
    const at = chapterOfHash(hash)
    if (at >= 0 && at !== indexRef.current) apply(at, false)
    return at
  }, [apply, chapterOfHash])

  // Markup is ready: find the chapters, build their end slots, pick the first page (deep link first), before anything paints.
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!ready || !root) return
    const main = root.querySelector<HTMLElement>('.study-main')
    const sections = Array.from(root.querySelectorAll<HTMLElement>('.study-main > section.part[id]'))
    if (!main || !sections.length) return
    const titles = new Map(Array.from(root.querySelectorAll<HTMLAnchorElement>('nav.toc li:not(.sub) a[href^="#"]')).map((a) => [a.getAttribute('href')!.slice(1), (a.textContent ?? '').trim()]))
    const cleanups: Array<() => void> = []
    const list: StepChapter[] = sections.map((el) => {
      const end = document.createElement('div')
      end.className = 'step-end'
      const slot = (name: string) => { const node = document.createElement('div'); node.className = `step-slot step-slot-${name}`; end.appendChild(node); return node }
      const slots = { quiz: slot('quiz'), problems: slot('problems'), actions: slot('actions'), ...opener(el, cleanups) }
      const minutes = readingMinutes(el)
      const subs = Array.from(el.querySelectorAll<HTMLElement>('h3[id]')).map((h) => ({ id: h.id, title: headingText(h) }))
      el.appendChild(end)
      cleanups.push(() => end.remove())
      return { id: el.id, title: titles.get(el.id) ?? el.querySelector('h2')?.textContent?.trim() ?? el.id, el, slots, minutes, subs }
    })
    // The lesson's title block belongs to its first page.
    const hero = main.querySelector<HTMLElement>(':scope > header.hero')
    if (hero) {
      const before = hero.nextSibling
      sections[0].prepend(hero)
      cleanups.push(() => main.insertBefore(hero, before))
      const meta = document.createElement('div')
      meta.className = 'hero-meta-slot'
      const chips = hero.querySelector('.chips')
      if (chips) chips.before(meta)
      else hero.appendChild(meta)
      cleanups.push(() => meta.remove())
      setHeroMeta(meta)
    }
    main.setAttribute('data-step', '')
    main.toggleAttribute('data-calm', calmRef.current)
    cleanups.push(() => {
      window.clearTimeout(timer.current)
      main.removeAttribute('data-step'); main.removeAttribute('data-settled'); main.removeAttribute('data-calm')
      sections.forEach((el) => { el.classList.remove('is-current', 'is-leaving'); el.style.removeProperty('--d') })
    })
    mainRef.current = main
    listRef.current = list
    indexRef.current = 0

    const fromHash = locate(root, list, location.hash)
    apply(Math.max(0, fromHash), false)
    setChapters(list)

    // Only offered when the page opens without a deep link.
    try {
      const saved = localStorage.getItem(positionKey(courseId))
      const at = saved ? list.findIndex((chapter) => chapter.id === saved || chapter.el.querySelector(`[id="${CSS.escape(saved)}"]`)) : -1
      if (at > 0 && !location.hash && fromHash < 0) setResume(list[at])
    } catch { /* Storage blocked. */ }

    return () => {
      cleanups.forEach((fn) => fn())
      mainRef.current = null
      listRef.current = []
      setChapters([])
      setResume(null)
      setHeroMeta(null)
    }
  }, [rootRef, ready, courseId, apply])

  // Keys, swipes and in-page links.
  useEffect(() => {
    const root = rootRef.current
    if (!ready || !root || !chapters.length) return
    const step = (delta: number) => { const at = indexRef.current + delta; if (at >= 0 && at < listRef.current.length) go(at, { user: true }); return at >= 0 && at < listRef.current.length }

    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      const delta = e.key === ']' || e.key === 'ArrowRight' ? 1 : e.key === '[' || e.key === 'ArrowLeft' ? -1 : 0
      if (!delta || isTyping(e.target)) return
      const target = e.target instanceof Element ? e.target : null
      if (target?.closest('.pg-stage, .pg-full, .cm-editor')) return
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (e.shiftKey || target?.closest(ARROW_BLOCKERS))) return
      if (step(delta)) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)

    let start: { x: number; y: number; t: number } | null = null
    const onTouchStart = (e: TouchEvent) => {
      const touch = e.touches[0]
      const target = e.target instanceof Element ? e.target : null
      start = e.touches.length === 1 && touch && !target?.closest(SWIPE_BLOCKERS) && !scrollsSideways(target, root) ? { x: touch.clientX, y: touch.clientY, t: e.timeStamp } : null
    }
    const onTouchEnd = (e: TouchEvent) => {
      const from = start
      start = null
      const touch = e.changedTouches[0]
      if (!from || !touch || document.querySelector('dialog[open]')) return
      const dx = touch.clientX - from.x
      const dy = touch.clientY - from.y
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8 || e.timeStamp - from.t > 800) return
      step(dx < 0 ? 1 : -1)
    }
    const cancelTouch = () => { start = null }
    root.addEventListener('touchstart', onTouchStart, { passive: true })
    root.addEventListener('touchend', onTouchEnd, { passive: true })
    root.addEventListener('touchcancel', cancelTouch, { passive: true })

    // `<a href="#anchor">` inside the lesson: the target may sit in a chapter that is not on screen.
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const anchor = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]')
      const hash = anchor?.getAttribute('href')
      if (!anchor || !hash || hash === '#' || !root.contains(anchor)) return
      const at = chapterOfHash(hash)
      if (at < 0) return
      e.preventDefault()
      go(at, { anchor: decode(hash), instant: true })
    }
    root.addEventListener('click', onClick)
    const onHashChange = () => {
      const at = chapterOfHash(location.hash)
      if (at >= 0) go(at, { anchor: decode(location.hash), instant: true })
    }
    window.addEventListener('hashchange', onHashChange)
    return () => {
      window.removeEventListener('keydown', onKey)
      root.removeEventListener('touchstart', onTouchStart)
      root.removeEventListener('touchend', onTouchEnd)
      root.removeEventListener('touchcancel', cancelTouch)
      root.removeEventListener('click', onClick)
      window.removeEventListener('hashchange', onHashChange)
    }
  }, [rootRef, ready, chapters, go, chapterOfHash])

  return { chapters, heroMeta, index, go, reveal, chapterOf: chapterOfHash, resume, clearResume: useCallback(() => setResume(null), []) }
}
