import { useSyncExternalStore } from 'react'
import { getStoredAppearanceTheme } from './themeColors'

export type HomeLayout = 'scenes' | 'compact'

const STORAGE_KEY = 'kwcoms-home-layout:v1'
const CHANGE_EVENT = 'coms:home-layout-change'
// Remember the old implicit compact layout when a returning visitor had another theme.
const initialLayout: HomeLayout = getStoredAppearanceTheme() === 'cms' ? 'scenes' : 'compact'
let memoryLayout: HomeLayout = initialLayout
let storageWriteFailed = false

function getHomeLayout(): HomeLayout {
  if (storageWriteFailed) return memoryLayout
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored === 'scenes' || stored === 'compact' ? stored : initialLayout
  } catch {
    return memoryLayout
  }
}

function subscribe(notify: () => void) {
  window.addEventListener(CHANGE_EVENT, notify)
  window.addEventListener('storage', notify)
  return () => {
    window.removeEventListener(CHANGE_EVENT, notify)
    window.removeEventListener('storage', notify)
  }
}

export function setHomeLayout(layout: HomeLayout) {
  memoryLayout = layout
  try {
    localStorage.setItem(STORAGE_KEY, layout)
    storageWriteFailed = false
  } catch {
    storageWriteFailed = true
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

export const useHomeLayout = () => useSyncExternalStore(subscribe, getHomeLayout, () => 'scenes')
