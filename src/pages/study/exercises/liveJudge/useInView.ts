import { useEffect, useState, type RefObject } from 'react'

/** True once the element has come within `margin` of the viewport (and stays true). Without IntersectionObserver the element counts as seen. */
export function useInView(ref: RefObject<Element | null>, margin = '0px', threshold = 0): boolean {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (seen || !el) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setSeen(true); observer.disconnect() }
    }, { rootMargin: margin, threshold })
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, margin, threshold, seen])
  return seen
}
