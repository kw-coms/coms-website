import { useCallback, useContext, useEffect, useRef, type ContextType } from 'react'
import { UNSAFE_NavigationContext as NavigationContext } from 'react-router-dom'
import { confirmDialog } from '../components/common/ConfirmDialog'
import { memberSessionEpoch } from '../utils/memberSession'

type Navigator = ContextType<typeof NavigationContext>['navigator']
type Guard = { message: string; epoch: number; name: string; passed?: boolean }

/** A filter or an opened layer in the address keeps the form; another page or tab throws it away. */
const samePlace = (next: URL, here: URL) => next.pathname === here.pathname && next.searchParams.get('tab') === here.searchParams.get('tab')
const guards = new Set<Guard>()
let watched: Navigator | null = null
let asking: { held: Guard[]; question: AbortController } | null = null

// After a logout there is nobody left who could save.
const active = () => [...guards].filter((guard) => !guard.passed && guard.epoch === memberSessionEpoch())

async function ask(held: Guard[]) {
  const question = new AbortController()
  const mine = { held, question }
  asking = mine
  const leave = await confirmDialog({ message: held[0].message, confirmText: '떠나기', cancelText: '계속 작성', tone: 'danger' }, question.signal)
  // Cleared a moment later: the Back that closed the question must not raise it again.
  window.setTimeout(() => { if (asking === mine) asking = null }, 0)
  return leave
}

/** The form is saved or gone (a logout in another tab): a question that was only about it goes too. */
function drop(guard: Guard) {
  guards.delete(guard)
  if (asking && !asking.held.some((held) => guards.has(held))) asking.question.abort()
}

/**
 * Asks before something on this page is thrown away: every form, only the one called `which`, or those it picks by name.
 * True at once when nothing would be lost.
 */
export async function confirmLeave(which: string | ((name: string) => boolean) = () => true): Promise<boolean> {
  const held = active().filter((guard) => typeof which === 'string' ? guard.name === which : which(guard.name))
  if (!held.length) return true
  const leave = await ask(held)
  if (leave) {
    // Agreed to once: the move that follows right away must not ask again. A form that is still there after it
    // (the logout failed) is held as before.
    for (const guard of held) guard.passed = true
    window.setTimeout(() => { for (const guard of held) guard.passed = false }, 0)
  }
  return leave
}

// Where the page stood when it was last moved; read while a guard is up.
let here: URL
let index: number | undefined
function arrive() {
  here = new URL(window.location.href)
  index = window.history.state?.idx
}
const inTheWay = (next: URL) => samePlace(next, here) ? undefined : active()[0]

// BrowserRouter has no blocker, so its navigator is wrapped once.
function watch(navigator: Navigator) {
  arrive()
  if (watched === navigator) return
  watched = navigator
  for (const kind of ['push', 'replace'] as const) {
    const original = navigator[kind]
    navigator[kind] = (to, state, options) => {
      const run = () => {
        original.call(navigator, to, state, options)
        arrive()
      }
      const next = typeof to === 'string' ? to : `${to.pathname ?? here.pathname}${to.search ?? ''}`
      const guard = inTheWay(new URL(next, window.location.href))
      if (!guard) return run()
      void ask([guard]).then((leave) => { if (leave) run() })
    }
  }
}

// Back has already changed the address when it is heard. It is undone first, and done again after a yes.
let undoing: { guard: Guard; delta: number; answered: boolean } | null = null
let approved = false
function onBack(event: PopStateEvent) {
  if (undoing) {
    event.stopImmediatePropagation()
    const { guard, delta, answered } = undoing
    undoing = null
    if (asking || answered || !guards.has(guard)) return
    void ask([guard]).then((leave) => {
      if (!leave) return
      approved = true
      window.history.go(delta)
    })
    return
  }
  const guard = approved || !guards.size ? undefined : inTheWay(new URL(window.location.href))
  const delta = window.history.state?.idx - (index ?? NaN)
  approved = false
  if (!guard || !delta) return arrive()
  event.stopImmediatePropagation()
  // Back on an open question answers it with "stay": the page comes back and nothing is asked again.
  undoing = { guard, delta, answered: asking !== null }
  asking?.question.abort()
  window.history.go(-delta)
}
// Has to be heard before the router's own listener, which would take the page away first. Listeners are called in the order
// they were added, so this one is added as the module loads: the header imports it (through useEditorDraft) before the app mounts.
if (typeof window !== 'undefined') window.addEventListener('popstate', onBack)

/**
 * While `dirty`, asks before a link, Back, a reload or closing the tab throws away what was typed.
 * Returns `release`: call it when the text is saved and the page moves on by itself.
 */
export function useLeaveGuard(dirty: boolean, message = '저장하지 않은 내용이 있습니다. 떠나면 사라집니다.', name = '') {
  // Without a router around it (a component test) there are no links to hold, only the tab.
  const navigator = useContext(NavigationContext)?.navigator
  const own = useRef<Guard | null>(null)
  useEffect(() => {
    if (!dirty) return undefined
    if (navigator) watch(navigator)
    const guard = { message, epoch: memberSessionEpoch(), name }
    own.current = guard
    guards.add(guard)
    const warn = (event: BeforeUnloadEvent) => {
      if (!active().includes(guard)) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      drop(guard)
      window.removeEventListener('beforeunload', warn)
    }
  }, [dirty, message, name, navigator])
  return useCallback(() => { if (own.current) drop(own.current) }, [])
}
