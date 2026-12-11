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

/** Callouts say what they are in words and with a shape, so colour is never the only cue. Icon paths are lucide's info, lightbulb and triangle-alert. */
const CALLOUTS: Record<string, { label: string; icon: string }> = {
  note: { label: '참고', icon: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>' },
  tip: { label: '팁', icon: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>' },
  warn: { label: '주의', icon: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>' },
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

    root.querySelectorAll<HTMLElement>('div.note, div.tip, div.warn').forEach((box) => {
      const kind = CALLOUTS[box.classList.contains('warn') ? 'warn' : box.classList.contains('tip') ? 'tip' : 'note']
      const tag = document.createElement('span')
      tag.className = 'callout-label'
      tag.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${kind.icon}</svg>`
      tag.append(kind.label)
      box.prepend(tag)
      cleanups.push(() => tag.remove())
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
    return () => cleanups.forEach((fn) => fn())
  }, [rootRef, ready])

  return { items }
}
