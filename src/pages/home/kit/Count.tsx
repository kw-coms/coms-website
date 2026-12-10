import { useEffect, useState } from 'react'

/**
 * A number that settles once, when its section is first seen. The final number is always in the page (a sizer that holds the
 * width, plus screen reader text), so nothing moves and the value is never absent. Class hooks: <p>-num, <p>-num__sizer,
 * <p>-num__live, <p>-sr, where <p> is `prefix` (default "fs"). Style them in the theme; the sizer must stay in flow.
 */
export function Count({ to, run, pad = 0, wait = false, prefix = 'fs' }: { to: number; run: boolean; pad?: number; wait?: boolean; prefix?: string }) {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (!run || wait) return
    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 700)
      setShown(Math.round(to * (1 - (1 - t) ** 3)))
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [to, run, wait])
  const text = (n: number) => String(n).padStart(pad, '0')
  return (
    <span className={`${prefix}-num`}>
      <span className={`${prefix}-num__sizer`} aria-hidden="true">{text(to)}</span>
      <span className={`${prefix}-num__live`} aria-hidden="true">{text(run ? shown : to)}</span>
      <span className={`${prefix}-sr`}>{text(to)}</span>
    </span>
  )
}

/** Digits inside a readout string count up like an instrument switching on; the text itself is never different. */
export function Settle({ text, run, prefix }: { text: string; run: boolean; prefix?: string }) {
  return <>{text.split(/(\d+)/).map((part, i) => (/^\d+$/.test(part) && part.length < 7 && !part.startsWith('0') ? <Count key={i} to={Number(part)} run={run} prefix={prefix} /> : part))}</>
}
