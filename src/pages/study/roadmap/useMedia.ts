import { useEffect, useState } from 'react'

/** True while the media query matches; follows changes. */
export function useMedia(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const list = window.matchMedia(query)
    const update = () => setMatches(list.matches)
    update()
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [query])
  return matches
}
/** Phones and upright tablets get a vertical tree instead of the pan/zoom map: the whole map only fits their width with names of 5 to 6px. */
export const PHONE_QUERY = '(max-width: 760px), (max-width: 900px) and (orientation: portrait)'
/** Up to this width the course panel is a modal bottom sheet instead of a side panel on top of the map. */
export const SHEET_QUERY = '(max-width: 1024px)'
