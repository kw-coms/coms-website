import { useCallback, useSyncExternalStore } from 'react'

/** Read synchronously on the first client render, so a layout chosen by it never flashes the other one. */
export function useMediaQuery(query: string) {
  const subscribe = useCallback((notify: () => void) => {
    const mq = window.matchMedia(query)
    mq.addEventListener('change', notify)
    return () => mq.removeEventListener('change', notify)
  }, [query])
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false)
}

/** Phones: at most 640px wide. */
export const usePhone = () => useMediaQuery('(max-width: 640px)')
