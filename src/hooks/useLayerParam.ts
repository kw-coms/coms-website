import { useEffect, useRef } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'

/**
 * The item a full-screen layer shows, kept in the address (?photo=12). Opening it adds a history entry, so the
 * phone's Back closes the layer instead of leaving the page, and a reload shows it again.
 */
export function useLayerParam(name: string) {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const value = Number(params.get(name)) || null
  // Only an entry this page added is stepped back over; a layer opened by its address is taken off the address.
  const ownEntry = (location.state as { layer?: string } | null)?.layer === name
  // Closing twice before the address answers (a held Escape) must not step back twice.
  const closing = useRef(false)
  useEffect(() => { if (value === null) closing.current = false }, [value])

  const write = (next: number | null, options: { replace?: boolean; state?: unknown }) => setParams((previous) => {
    const changed = new URLSearchParams(previous)
    if (next === null) changed.delete(name)
    else changed.set(name, String(next))
    return changed
  }, options)
  return {
    value,
    /** The item the address names right now: two quick key presses come before the page has drawn the first. */
    latest: () => Number(new URLSearchParams(window.location.search).get(name)) || null,
    open: (id: number) => write(id, { state: { ...(location.state as object | null), layer: name } }),
    /** Another item in the open layer: the same history entry. */
    show: (id: number) => write(id, { replace: true, state: location.state }),
    close: () => {
      if (value === null || closing.current) return
      closing.current = true
      if (ownEntry) navigate(-1)
      else write(null, { replace: true, state: location.state })
    },
  }
}
