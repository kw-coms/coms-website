import { useSyncExternalStore } from 'react'

// Phones: at most 640px wide. Read synchronously on the first client render, so a layout chosen by it never flashes the other one.
const PHONE_QUERY = '(max-width: 640px)'
const subscribe = (notify: () => void) => {
  const mq = window.matchMedia(PHONE_QUERY)
  mq.addEventListener('change', notify)
  return () => mq.removeEventListener('change', notify)
}
const isPhone = () => window.matchMedia(PHONE_QUERY).matches

export function usePhone() {
  return useSyncExternalStore(subscribe, isPhone, () => false)
}
