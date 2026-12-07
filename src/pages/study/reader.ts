import { useCallback, useEffect, useState, type RefObject } from 'react'

/** Reading comfort for the lesson body: text size (0 보통, 1 크게, 2 아주 크게) and line width, kept per browser. */
export type ReaderSettings = { size: 0 | 1 | 2; wide: boolean }
export type TocItem = { id: string; title: string; sub: boolean }

const SETTINGS_KEY = 'coms-study-reader'
const positionKey = (courseId: string) => `coms-study-pos:${courseId}`

function loadSettings(): ReaderSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
    return { size: saved.size === 1 || saved.size === 2 ? saved.size : 0, wide: saved.wide === true }
  } catch {
    return { size: 0, wide: false }
  }
}

export function useReaderSettings() {
  const [settings, setSettings] = useState(loadSettings)
  const update = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)) } catch { /* Storage blocked: the choice lasts for this visit. */ }
      return next
    })
  }, [])
  return [settings, update] as const
}

const navOffset = () => (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--apple-nav-height')) || 44) + 80
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor, dialog[open]')
}

/**
 * Reader aids layered over the lesson markup: scroll-spy (current section), resume point,
 * per-chapter previous/next links, "show all answers" on quizzes and [ / ] chapter keys. Everything injected is removed on cleanup.
 */
export function useReader(rootRef: RefObject<HTMLElement | null>, ready: boolean, courseId: string) {
  const [items, setItems] = useState<TocItem[]>([])
  const [current, setCurrent] = useState('')
  const [resume, setResume] = useState<TocItem | null>(null)

  useEffect(() => {
    const root = rootRef.current
    if (!ready || !root) return
    const toc = Array.from(root.querySelectorAll<HTMLAnchorElement>('nav.toc a[href^="#"]')).map((a) => ({
      id: a.getAttribute('href')!.slice(1), title: (a.textContent ?? '').trim(), sub: !!a.closest('li.sub'),
    })).filter((item) => document.getElementById(item.id))
    setItems(toc)
    const cleanups: Array<() => void> = []

    // Resume point: only offered when the page opens at the top without a deep link.
    try {
      const saved = localStorage.getItem(positionKey(courseId))
      const hit = toc.find((item) => item.id === saved)
      if (hit && !location.hash && window.scrollY < 300 && hit.id !== toc[0]?.id) setResume(hit)
    } catch { /* Storage blocked. */ }

    // Previous/next at the end of each chapter.
    const chapters = Array.from(root.querySelectorAll<HTMLElement>('section.part[id]'))
    const titleOf = (id: string) => toc.find((item) => item.id === id)?.title ?? id
    chapters.forEach((chapter, i) => {
      const nav = document.createElement('nav')
      nav.className = 'reader-pager'
      nav.setAttribute('aria-label', '장 이동')
      const link = (target: HTMLElement | undefined, cls: string, label: string) => {
        if (!target) return
        const a = document.createElement('a')
        a.className = cls
        a.href = `#${target.id}`
        const small = document.createElement('small')
        small.textContent = label
        const strong = document.createElement('strong')
        strong.textContent = titleOf(target.id)
        a.append(small, strong)
        nav.appendChild(a)
      }
      link(chapters[i - 1], 'prev', '← 이전 장')
      link(chapters[i + 1], 'next', '다음 장 →')
      if (!nav.childElementCount) return
      chapter.appendChild(nav)
      cleanups.push(() => nav.remove())
    })

    // "정답 모두 펼치기" on every quiz.
    root.querySelectorAll<HTMLElement>('.quiz').forEach((quiz) => {
      const answers = Array.from(quiz.querySelectorAll('details'))
      if (answers.length < 2) return
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'reader-quiz-all'
      const sync = () => { button.textContent = answers.every((d) => d.open) ? '정답 모두 접기' : '정답 모두 펼치기' }
      button.addEventListener('click', () => {
        const open = !answers.every((d) => d.open)
        answers.forEach((d) => { d.open = open })
        sync()
      })
      quiz.addEventListener('toggle', sync, true)
      sync()
      answers[0].before(button)
      cleanups.push(() => { quiz.removeEventListener('toggle', sync, true); button.remove() })
    })

    // Scroll-spy and saved position.
    let frame = 0
    let saveTimer = 0
    let last = ''
    const measure = () => {
      frame = 0
      const line = navOffset()
      let id = ''
      for (const item of toc) {
        const el = document.getElementById(item.id)
        if (el && el.getBoundingClientRect().top <= line) id = item.id
      }
      if (id === last) return
      last = id
      setCurrent(id)
      window.clearTimeout(saveTimer)
      saveTimer = window.setTimeout(() => {
        try { if (id) localStorage.setItem(positionKey(courseId), id) } catch { /* Storage blocked. */ }
      }, 500)
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(measure) }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    measure()
    cleanups.push(() => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      cancelAnimationFrame(frame)
      window.clearTimeout(saveTimer)
    })

    // [ and ] move between chapters.
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== '[' && e.key !== ']') || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return
      const line = navOffset()
      let index = -1
      chapters.forEach((c, i) => { if (c.getBoundingClientRect().top <= line) index = i })
      // Inside a chapter, "[" first returns to its start.
      const startOfCurrent = index >= 0 && chapters[index].getBoundingClientRect().top < -4
      const target = e.key === ']' ? chapters[index + 1] : (startOfCurrent ? chapters[index] : chapters[index - 1])
      if (!target) return
      e.preventDefault()
      target.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth' })
    }
    window.addEventListener('keydown', onKey)
    cleanups.push(() => window.removeEventListener('keydown', onKey))

    return () => {
      cleanups.forEach((fn) => fn())
      setResume(null)
    }
  }, [rootRef, ready, courseId])

  // Keep the active link of the side TOC in view while the page scrolls.
  useEffect(() => {
    const root = rootRef.current
    const nav = root?.querySelector<HTMLElement>('nav.toc')
    const link = current ? nav?.querySelector<HTMLElement>(`a[href="#${CSS.escape(current)}"]`) : null
    if (!nav || !link || getComputedStyle(nav).position !== 'sticky') return
    const n = nav.getBoundingClientRect()
    const l = link.getBoundingClientRect()
    if (l.top < n.top + 40 || l.bottom > n.bottom - 40) nav.scrollTop += l.top - n.top - n.height / 2
  }, [rootRef, current])

  return { items, current, resume, clearResume: () => setResume(null) }
}
