import { useEffect } from 'react'

// Fixed things at the bottom of the screen that the "질문하기" button must stay clear of
// (see AskWidget). The widget does not watch the whole document for them: each component that
// renders one tells the widget when it appears or goes away.
export const ASK_OBSTACLES_EVENT = 'coms:ask-obstacles'
export const ASK_OBSTACLE_SELECTOR = '.appearance-actions, .scene-opening__ticker, .scene-rail, .coms-toast, .coms-perf-notice, .coms-channels-welcome, .rs-taskbar, .tm-status'

// On a phone the question button is in the top bar (GlobalNavigation), where it covers nothing.
export const ASK_OPEN_EVENT = 'coms:ask-open'
export const openAsk = () => { window.dispatchEvent(new window.Event(ASK_OPEN_EVENT)) }

export function useAskObstacle(present = true) {
  useEffect(() => {
    const notify = () => { window.dispatchEvent(new window.Event(ASK_OBSTACLES_EVENT)) }
    notify()
    return notify
  }, [present])
}
