import { useSyncExternalStore } from 'react'
import type { AppearanceTheme } from './themeColors'

export const OPEN_APPEARANCE_EVENT = 'coms:open-appearance'

// App.tsx writes the chosen preset to <html data-appearance-theme>; reading it here lets a page
// react to the theme without threading the state through every route.
function subscribe(notify: () => void) {
  const observer = new window.MutationObserver(notify)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-appearance-theme'] })
  return () => observer.disconnect()
}

export function useAppearanceTheme(): AppearanceTheme {
  return useSyncExternalStore(
    subscribe,
    () => (document.documentElement.dataset.appearanceTheme as AppearanceTheme | undefined) ?? 'standard',
    () => 'standard',
  )
}
