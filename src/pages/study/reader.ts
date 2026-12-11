import { useCallback, useEffect, useState, type RefObject } from 'react'

/** Reading comfort for the lesson body: text size (0 보통, 1 크게, 2 아주 크게) and line width, kept per browser. */
export type ReaderSettings = { size: 0 | 1 | 2; wide: boolean }
export type TocItem = { id: string; title: string; sub: boolean }

const SETTINGS_KEY = 'coms-study-reader'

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

export function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor, dialog[open]')
}

/**
 * Reader aids layered over the lesson markup: the list of chapters and sections for the 목차 sheet, and
 * "show all answers" on quizzes. Chapter paging lives in stepReader.ts. Everything injected is removed on cleanup.
 */
export function useReader(rootRef: RefObject<HTMLElement | null>, ready: boolean) {
  const [items, setItems] = useState<TocItem[]>([])

  useEffect(() => {
    const root = rootRef.current
    if (!ready || !root) return
    setItems(Array.from(root.querySelectorAll<HTMLAnchorElement>('nav.toc a[href^="#"]')).map((a) => ({
      id: a.getAttribute('href')!.slice(1), title: (a.textContent ?? '').trim(), sub: !!a.closest('li.sub'),
    })).filter((item) => document.getElementById(item.id)))
    const cleanups: Array<() => void> = []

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
    return () => cleanups.forEach((fn) => fn())
  }, [rootRef, ready])

  return { items }
}
