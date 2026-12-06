import { useSyncExternalStore } from 'react'

export type SiteLayout = 'intro' | 'learn' | 'works'

const STORAGE_KEY = 'kwcoms-site-layout:v1'
const CHANGE_EVENT = 'coms:site-layout-change'
let memoryLayout: SiteLayout = 'intro'
let storageWriteFailed = false

function readLayout(): SiteLayout {
  if (storageWriteFailed) return memoryLayout
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored === 'learn' || stored === 'works' ? stored : 'intro'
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

export function setSiteLayout(layout: SiteLayout) {
  memoryLayout = layout
  try {
    localStorage.setItem(STORAGE_KEY, layout)
    storageWriteFailed = false
  } catch {
    storageWriteFailed = true
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

export const useSiteLayout = (): SiteLayout => useSyncExternalStore(subscribe, readLayout, () => 'intro')
