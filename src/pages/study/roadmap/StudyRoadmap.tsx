import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { Check, Minus, Plus, X } from 'lucide-react'
import { hasCoursePractice } from '../practice/coursePracticeIds'
import {
  GUIDE_RADII, NODE_H, NODE_W, TRACK_H, TRACK_W, CENTER_R, ROADMAP_X_SCALE, allKeys, bounds, chainOf, childrenOf, courseIds, courses, depthOf, doneCount, edges, firstOpenChapter, isFinished,
  isNextUp, isStarted, isWalked, overallCounts, overallPercent, parentsOf, percentOf, pos, reasonOf, totalOf, trackOf, tracks, type RoadmapProgress, type RoadmapStatus,
} from './roadmapModel'
import { PHONE_QUERY, SHEET_QUERY, useMedia } from './useMedia'
import { alreadyRevealed, playReveal, PRE } from './revealMap'

const MIN_SCALE = 0.3
const MAX_SCALE = 2.6
/** When fitting, never shrink below this: smaller than ~10px text is not worth showing, so the map is panned instead. */
const MIN_FIT = 0.55
/** First view on a stage narrower than NARROW_STAGE: the names keep this size and the outer nodes are reached by dragging. */
const HOME_FLOOR = 0.4
const NARROW_STAGE = 860
/** The whole-map fit may shrink to whatever the container needs. */
const ALL_FIT = 0.2
const PANEL_W = 380
/** Height of the legend plate along the bottom of the stage, plus its gap. */
const INFO_H = 52
const lite = () => document.documentElement.dataset.perf === 'lite'
const reducedMotion = () => lite() || window.matchMedia('(prefers-reduced-motion: reduce)').matches
const circumference = (r: number) => 2 * Math.PI * r
const trackKey = (id: string) => `track:${id}`
const trackTitle = (id: string) => tracks.find((track) => track.id === id)?.title ?? ''
const trackFit = (id: string) => [trackKey(id), ...(tracks.find((track) => track.id === id)?.courses ?? [])]
/** Approximate width in em: Hangul is full width, and Latin glyphs are about half. */
const titleWidth = (text: string) => Array.from(text).reduce((width, ch) =>
  width + (ch === ' ' ? 0.26 : ch.charCodeAt(0) < 0x2e80 ? 0.52 : 0.97), 0)

function CourseTitle({ title, progress }: { title: string; progress: boolean }) {
  const inset = progress ? 54 : 24
  const x = -NODE_W / 2 + inset
  const width = NODE_W - inset - 8
  if (titleWidth(title) * 19 <= width) return <text className="rm-t" x={x} y={7}>{title}</text>

  // Keep the visible label intact so it matches the button's accessible name.
  const words = title.split(' ')
  const breaks = words.slice(1).map((_, index) => [
    words.slice(0, index + 1).join(' '), words.slice(index + 1).join(' '),
  ])
  const longest = (lines: string[]) => Math.max(...lines.map(titleWidth))
  const lines = breaks.reduce((best, pair) => longest(pair) < longest(best) ? pair : best, [title])
  const fontSize = Math.min(19, Math.floor(width / longest(lines)))
  return <text className="rm-t" x={x} y={lines.length === 1 ? 7 : -3} style={{ fontSize }}>
    {lines.map((line, index) => <tspan key={index} x={x} dy={index === 0 ? 0 : 20}>{line}{index === 0 && lines.length > 1 ? ' ' : ''}</tspan>)}
  </text>
}

function Ring({ cx, cy, r, percent, done }: { cx: number; cy: number; r: number; percent: number; done: boolean }) {
  const c = circumference(r)
  if (done) return <g aria-hidden="true"><circle className="rm-done-dot" cx={cx} cy={cy} r={r + 2} /><path className="rm-check" d={`M${cx - 6} ${cy + 0.5}l4.2 4.4 8-9`} /></g>
  return <g aria-hidden="true">
    <circle className="rm-rg-bg" cx={cx} cy={cy} r={r} />
    {percent > 0 && <circle className="rm-rg" cx={cx} cy={cy} r={r} strokeDasharray={`${((c * percent) / 100).toFixed(1)} ${c.toFixed(1)}`} transform={`rotate(-90 ${cx} ${cy})`} />}
  </g>
}

/** One line above the map about the progress state: guests get a login hint, a failed load gets a retry. While the account or the rows load, nothing is claimed. */
function Notice({ status, onRetry }: { status: RoadmapStatus; onRetry: () => void }) {
  if (status === 'guest') return <span className="rm-chip">로그인하면 내 진도가 표시돼요</span>
  if (status === 'loading') return <span className="rm-chip rm-chip--quiet" role="status">진도를 불러오는 중이에요</span>
  if (status === 'error') return <span className="rm-chip rm-chip--err" role="alert">내 진도를 불러오지 못했어요 <button type="button" onClick={onRetry}>다시 시도</button></span>
  return null
}

interface PanelProps { id: string; progress: RoadmapProgress; onClose: () => void; onGo: (id: string) => void; sheet: boolean }
function CoursePanel({ id, progress, onClose, onGo, sheet }: PanelProps) {
  const course = courses[id]
  const done = doneCount(progress, id)
  const total = totalOf(id)
  const percent = percentOf(progress, id)
  const closeRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }) }, [id])
  // A sheet is a real modal dialog: focus stays inside, the page behind is inert, Esc closes it.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!sheet || !dialog) return
    if (!dialog.open) dialog.showModal()
    return () => { if (dialog.open) dialog.close() }
  }, [sheet])
  // Whenever the course changes (also inside the sheet) focus moves to the new content, so it never falls back to the page.
  useEffect(() => { closeRef.current?.focus({ preventScroll: true }) }, [id, sheet])
  const before = parentsOf(id)
  const after = childrenOf(id)
  const started = isStarted(progress, id)
  const finished = isFinished(progress, id)
  const resume = progress && started && !finished ? firstOpenChapter(progress, id) : undefined
  const label = !progress || !started ? '시작하기' : finished ? '다시 보기' : '이어서 하기'
  const relation = (from: string, to: string, other: string) => <li key={other}>
    <button type="button" className="rm-chip-btn" onClick={() => onGo(other)}>{courses[other].title}</button>
    <span className="rm-why">{reasonOf(from, to)}</span>
  </li>
  const content = (
    <>
      <div className="rm-panel-in" ref={bodyRef}>
        <button ref={closeRef} type="button" className="rm-x" aria-label="닫기" onClick={onClose}><X size={18} aria-hidden="true" /></button>
        <p className="rm-eyebrow">{trackTitle(course.trackId)} 분야</p>
        <h3 id="rm-panel-title">{course.title}</h3>
        <p className="rm-sub">{course.subtitle}</p>
        {progress && <div className="rm-prog">
          <div className="rm-prog-row"><span>내 진도</span><b>{done}/{total}장 · {percent}%</b></div>
          <div className="rm-bar" role="progressbar" aria-label={`${course.title} 진도`} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${percent}%` }} /></div>
        </div>}
        <p className="rm-desc">{course.description}</p>
        <h4>추천 순서</h4>
        <p className="rm-rel-h">먼저 보면 좋은 과정</p>
        {before.length ? <ul className="rm-rels">{before.map((p) => relation(p, id, p))}</ul> : <p className="rm-none">바로 시작해도 돼요</p>}
        <p className="rm-rel-h">이어서 볼 과정</p>
        {after.length ? <ul className="rm-rels">{after.map((n) => relation(id, n, n))}</ul> : <p className="rm-none">이 과정이 마지막이에요</p>}
        <h4>강의 {total}개</h4>
        <ol className="rm-chs">{course.chapters.map((chapter) => {
          const on = Boolean(progress?.[id]?.includes(chapter.id))
          return <li key={chapter.id} className={on ? 'on' : undefined}>
            <Link className="rm-ch" to={`/study/${id}#${chapter.id}`}>
              <span className="rm-mark" aria-hidden="true">{on && <Check size={12} strokeWidth={3} />}</span>
              <span>{chapter.title}</span>
              {on && <span className="sr-only"> (완료)</span>}
            </Link>
          </li>
        })}</ol>
      </div>
      <div className="rm-panel-foot">
        <Link className="ui-btn ui-btn--primary ui-btn--block" to={resume ? `/study/${id}#${resume.id}` : `/study/${id}`}>{label}</Link>
        {hasCoursePractice(id) && <Link className="ui-btn ui-btn--secondary ui-btn--block" to={`/study/${id}/practice`}>실습 문제</Link>}
        <Link className="ui-btn ui-btn--secondary ui-btn--block" to={`/study/units/${id}`}>Unit 상세</Link>
      </div>
    </>
  )
  if (sheet) {
    return <dialog ref={dialogRef} className="rm-panel rm-panel--sheet" aria-labelledby="rm-panel-title" data-testid="roadmap-panel"
      onCancel={(event) => { event.preventDefault(); onClose() }} onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>{content}</dialog>
  }
  return <aside className="rm-panel" role="dialog" aria-modal="false" aria-labelledby="rm-panel-title" data-testid="roadmap-panel">{content}</aside>
}

interface Props { status: RoadmapStatus; progress: RoadmapProgress; onRetry: () => void }

/** The radial roadmap (desktop) or a vertical tree (phones). Courses only link to other study courses. */
export default function StudyRoadmap({ status, progress, onRetry }: Props) {
  const phone = useMedia(PHONE_QUERY)
  const sheet = useMedia(SHEET_QUERY)
  const [focusTrack, setFocusTrack] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const stageRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const vpRef = useRef<SVGGElement>(null)
  const view = useRef({ x: 0, y: 0, k: 1 })
  const fitted = useRef(false)
const fitK = useRef(1)
  /** False until the visitor moves or zooms the map: until then a resize recentres the first view instead of fitting everything. */
  const touched = useRef(false)
  const [hint, setHint] = useState(false)
  const hinted = useRef(false)
  /** The drag and zoom hint shows for two seconds the first time the pointer enters the stage; it stays in the page for assistive tech. */
  const hintTimer = useRef(0)
  const showHint = () => { if (hinted.current) return; hinted.current = true; setHint(true); hintTimer.current = window.setTimeout(() => setHint(false), 2000) }
  useEffect(() => () => window.clearTimeout(hintTimer.current), [])
  const lastFocus = useRef<Element | null>(null)
  const restoring = useRef(false)
  const overall = overallPercent(progress)
  const counts = overallCounts(progress)
  const anyNext = Boolean(progress) && courseIds.some((id) => isNextUp(progress, id))
  const anyWalked = Boolean(progress) && courseIds.some((id) => isStarted(progress, id))

  const apply = useCallback((animate?: boolean) => {
    const vp = vpRef.current
    if (!vp) return
    vp.classList.toggle('rm-anim', Boolean(animate) && !reducedMotion())
    vp.style.transform = `translate(${view.current.x}px,${view.current.y}px) scale(${view.current.k})`
    svgRef.current?.classList.toggle('rm-zoomed', view.current.k > fitK.current * 1.02)
  }, [])
  // The svg rectangle is cached for a moment so wheel and pinch gestures do not force a layout read per event.
  const rectCache = useRef<{ rect: DOMRect; at: number } | null>(null)
  const getRect = () => {
    const now = performance.now()
    if (!rectCache.current || now - rectCache.current.at > 300) rectCache.current = { rect: svgRef.current!.getBoundingClientRect(), at: now }
    return rectCache.current.rect
  }
  const fit = useCallback((keys: string[], animate: boolean, pad = 26, rightPad = 0, minK = ALL_FIT) => {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect || !rect.width) return
    const b = bounds(keys, true)
    const bw = b.x1 - b.x0
    const bh = b.y1 - b.y0
    const aw = rect.width - pad * 2 - rightPad
    const ah = rect.height - pad * 2 - 40
    const k = Math.max(minK, Math.min(aw / bw, ah / bh, 1.4))
    view.current = { k, x: pad + (aw - bw * k) / 2 - b.x0 * k, y: pad + 6 + (ah - bh * k) / 2 - b.y0 * k }
    fitted.current = true
    fitK.current = k
    apply(animate)
  }, [apply])
  const zoomAt = useCallback((factor: number, cx: number, cy: number, animate?: boolean) => {
    touched.current = true
    const v = view.current
    const k = Math.max(MIN_SCALE, Math.min(MAX_SCALE, v.k * factor))
    const f = k / v.k
    view.current = { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f }
    apply(animate)
  }, [apply])
  // Gestures write the transform at most once per frame.
  const frame = useRef(0)
  const queued = useRef({ factor: 1, cx: 0, cy: 0 })
  const schedule = useCallback(() => {
    if (frame.current) return
    frame.current = window.requestAnimationFrame(() => {
      frame.current = 0
      const q = queued.current
      queued.current = { factor: 1, cx: 0, cy: 0 }
      if (q.factor !== 1) zoomAt(q.factor, q.cx, q.cy)
      else apply()
    })
  }, [apply, zoomAt])
  const queueZoom = useCallback((factor: number, cx: number, cy: number) => {
    queued.current = { factor: queued.current.factor * factor, cx, cy }
    schedule()
  }, [schedule])
  useEffect(() => () => window.cancelAnimationFrame(frame.current), [])
  const centre = () => { const r = svgRef.current!.getBoundingClientRect(); return [r.width / 2, r.height / 2] as const }

  /** First view: the centre node in the middle of the stage at a readable size; the rest is reached by dragging and zooming. */
  const home = useCallback((animate: boolean) => {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect || !rect.width) return
    const b = bounds(allKeys)
    // Centre on the middle of the nodes, not on the hub: a lopsided layout must not leave one side empty.
    const mx = (b.x0 + b.x1) / 2
    const my = (b.y0 + b.y1) / 2
    const halfW = (b.x1 - b.x0) / 2
    const halfH = (b.y1 - b.y0) / 2
    // Leave room for the nodes' focus outlines at the top and the legend plate at the bottom.
    const topInset = 8
    const usable = rect.height - INFO_H - topInset
    // From a tablet on its side upwards the whole map is in the first view, also on a low stage.
    const k = Math.max(rect.width < NARROW_STAGE ? HOME_FLOOR : ALL_FIT, Math.min((rect.width / 2 - 12) / halfW, (usable / 2 - 8) / halfH, 1.4))
    view.current = { k, x: rect.width / 2 - mx * k, y: topInset + usable / 2 - my * k }
    fitted.current = true
    fitK.current = k
    apply(animate)
  }, [apply])
  const rightPad = sheet ? 0 : PANEL_W
  const refit = useCallback((animate: boolean) => {
    if (selected) fit([...chainOf(selected)], animate, 60, rightPad, MIN_FIT)
    else if (focusTrack) fit(trackFit(focusTrack), animate, 50)
    else if (!touched.current) home(animate)
    else fit(allKeys, animate)
  }, [fit, home, focusTrack, selected, rightPad])
  // The stage ends inside the first screen: its height is what is left below the stage's own top (the page header above it varies).
  // Not under 440 (or the whole map would only fit at a size nobody can read; a theme with a tall header scrolls a little instead),
  // except on a screen that is itself low, where part of the page must stay free to scroll by.
  useLayoutEffect(() => {
    const stage = stageRef.current
    if (phone || !stage) return
    const size = () => {
      const top = stage.getBoundingClientRect().top + window.scrollY
      const h = Math.round(Math.min(760, Math.max(280, Math.min(440, window.innerHeight - 120), window.innerHeight - top - 16)))
      if (stage.style.height !== `${h}px`) stage.style.height = `${h}px`
    }
    size()
    window.addEventListener('resize', size)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(size)
    observer?.observe(document.documentElement)
    return () => { window.removeEventListener('resize', size); observer?.disconnect() }
  }, [phone])
  // First sight of the map in this session: hold it hidden (visually) until it scrolls into view, then unfold it once.
  useLayoutEffect(() => {
    const stage = stageRef.current
    const vp = vpRef.current
    if (phone || !stage || !vp || alreadyRevealed() || reducedMotion() || typeof IntersectionObserver === 'undefined') return
    let finish: (() => void) | null = null
    const root = stage.closest('.rm') ?? stage
    // Before the reveal starts there is nothing to end: just show the map, so a focused node is never invisible.
    const skip = () => { if (finish) finish(); else { observer.disconnect(); vp.classList.remove(PRE) } }
    const types = ['pointerdown', 'wheel', 'keydown', 'focusin']
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      if (document.hidden) { vp.classList.remove(PRE); return }
      finish = playReveal(vp)
    }, { threshold: 0.25 })
    for (const type of types) root.addEventListener(type, skip, { once: true, passive: true })
    vp.classList.add(PRE)
    observer.observe(stage)
    return () => {
      observer.disconnect()
      finish?.()
      vp.classList.remove(PRE)
      for (const type of types) root.removeEventListener(type, skip)
    }
  }, [phone])
  const refitRef = useRef(refit)
  useLayoutEffect(() => { refitRef.current = refit })
  useLayoutEffect(() => { if (!phone) refit(false) }, [phone]) // eslint-disable-line react-hooks/exhaustive-deps
  // One observer for the life of the stage; it refits only when the stage really changes size.
  useEffect(() => {
    const stage = stageRef.current
    if (phone || !stage || typeof ResizeObserver === 'undefined') return
    let w = 0
    let h = 0
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (w && Math.abs(width - w) < 1 && Math.abs(height - h) < 1) return
      w = width
      h = height
      rectCache.current = null
      refitRef.current(false)
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [phone])
  // Plain wheel scrolls the page. Ctrl/Cmd + wheel (and a trackpad pinch, which arrives as ctrl + wheel) zooms the map.
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const r = getRect()
      queueZoom(Math.exp(-event.deltaY * 0.01), event.clientX - r.left, event.clientY - r.top)
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [phone, queueZoom])

  const restoreFocus = useCallback(() => {
    const target = lastFocus.current
    if (!(target instanceof HTMLElement || target instanceof SVGElement) || !target.isConnected) return
    restoring.current = true
    ;(target as HTMLElement).focus({ preventScroll: true })
    window.requestAnimationFrame(() => { restoring.current = false })
  }, [])
  const clearAll = useCallback(() => {
    setFocusTrack(null)
    setSelected(null)
    setAnnouncement('전체 지도를 보여 줍니다')
    touched.current = true
    window.requestAnimationFrame(() => fit(allKeys, true))
  }, [fit])
  const closePanel = useCallback(() => {
    // Back to the node that opened the panel: its track gets the view, and it gets focus again.
    const origin = lastFocus.current?.getAttribute('data-rm-key')
    const originTrack = origin && trackOf[origin] ? trackOf[origin] : focusTrack
    setSelected(null)
    setAnnouncement('')
    if (originTrack !== focusTrack) setFocusTrack(originTrack)
    window.requestAnimationFrame(() => {
      restoreFocus()
      if (!phone) fit(originTrack ? trackFit(originTrack) : allKeys, true, originTrack ? 50 : 26)
    })
  }, [fit, focusTrack, phone, restoreFocus])
  const openCourse = useCallback((id: string) => {
    setSelected(id)
    setFocusTrack(trackOf[id])
    setAnnouncement(`${courses[id].title} 상세를 열었습니다`)
    if (!phone) fit([...chainOf(id)], true, 60, rightPad, MIN_FIT)
  }, [fit, phone, rightPad])
  const activate = useCallback((key: string) => {
    if (key === 'center') return clearAll()
    if (key.startsWith('track:')) {
      const id = key.slice(6)
      if (focusTrack === id && !selected) return clearAll()
      setFocusTrack(id)
      setSelected(null)
      setAnnouncement(`${trackTitle(id)} 분야만 강조했습니다`)
      fit(trackFit(id), true, 50)
      return
    }
    if (!selected) lastFocus.current = svgRef.current?.querySelector(`[data-rm-key="${key}"]`) ?? lastFocus.current
    openCourse(key)
  }, [clearAll, fit, focusTrack, selected, openCourse])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || (sheet && selected)) return // an open sheet is a native dialog: it handles Esc itself
      if (selected) closePanel()
      else if (focusTrack) clearAll()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [selected, focusTrack, closePanel, clearAll, sheet])

  // Pointer: drag to pan, two fingers to pinch. Nodes open from one click path, so assistive technology that sends a plain click works too.
  const pointers = useRef(new Map<number, [number, number]>())
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null)
  const pinch = useRef<{ d: number; k: number } | null>(null)
  const moved = useRef(0)
  const suppressClick = useRef(false)
  const [panning, setPanning] = useState(false)
  const startPinch = () => {
    const [a, b] = [...pointers.current.values()]
    const d = Math.hypot(a[0] - b[0], a[1] - b[1])
    pinch.current = d >= 12 ? { d, k: view.current.k } : null
    moved.current = 99
  }
  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    pointers.current.set(event.pointerId, [event.clientX, event.clientY])
    vpRef.current?.classList.remove('rm-anim')
    touched.current = true
    rectCache.current = null
    if (pointers.current.size === 1) { drag.current = { x: event.clientX, y: event.clientY, vx: view.current.x, vy: view.current.y }; moved.current = 0 }
    if (pointers.current.size === 2) startPinch()
  }
  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(event.pointerId)) return
    // A mouse that is no longer pressed (released outside the map) ends the gesture instead of dragging on.
    if (event.pointerType === 'mouse' && event.buttons === 0) { onPointerEnd({ pointerId: event.pointerId, type: 'pointercancel' }); return }
    pointers.current.set(event.pointerId, [event.clientX, event.clientY])
    if (pointers.current.size === 2) {
      if (!pinch.current) return
      const [a, b] = [...pointers.current.values()]
      const d = Math.hypot(a[0] - b[0], a[1] - b[1])
      if (d < 12) return
      const r = getRect()
      const k = Math.max(MIN_SCALE, Math.min(MAX_SCALE, (pinch.current.k * d) / pinch.current.d))
      queueZoom(k / (view.current.k * queued.current.factor), (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top)
      return
    }
    const g = drag.current
    if (!g || pointers.current.size !== 1) return
    const dx = event.clientX - g.x
    const dy = event.clientY - g.y
    const before = moved.current
    moved.current = Math.max(before, Math.hypot(dx, dy))
    if (moved.current > 5) {
      // Only a real drag captures the pointer, so a plain tap still reaches the node it landed on.
      if (before <= 5) { try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* the pointer is already gone */ } setPanning(true) }
      view.current.x = g.vx + dx
      view.current.y = g.vy + dy
      schedule()
    }
  }
  const onPointerEnd = (event: { pointerId: number; type: string }) => {
    if (!pointers.current.delete(event.pointerId)) return
    if (pointers.current.size < 2) pinch.current = null
    if (pointers.current.size === 1) {
      const [rest] = [...pointers.current.values()]
      drag.current = { x: rest[0], y: rest[1], vx: view.current.x, vy: view.current.y }
      return
    }
    if (pointers.current.size) return
    setPanning(false)
    // The click that follows a drag must not open whatever the finger ended on.
    if (moved.current > 5 && event.type === 'pointerup') { suppressClick.current = true; window.setTimeout(() => { suppressClick.current = false }, 0) }
    drag.current = null
  }
  // The release can happen outside the svg (drag past the edge), so the window closes the gesture too.
  const endRef = useRef(onPointerEnd)
  useLayoutEffect(() => { endRef.current = onPointerEnd })
  useEffect(() => {
    const end = (event: PointerEvent) => endRef.current(event)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => { window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end) }
  }, [])
  const onClick = (event: ReactMouseEvent<SVGSVGElement>) => {
    if (suppressClick.current) return
    const node = (event.target as Element).closest?.('[data-rm-key]')
    if (node) activate(node.getAttribute('data-rm-key')!)
    else if (selected) closePanel()
    else if (focusTrack) clearAll()
  }
  const onKeyDown = (event: ReactKeyboardEvent<SVGSVGElement>) => {
    const node = (event.target as Element).closest?.('[data-rm-key]')
    if (node && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); activate(node.getAttribute('data-rm-key')!) }
  }
  // Tabbing to a node that sits outside the view slides it in (not while focus is being handed back, which refits on its own).
  const onFocus = (event: FocusEvent<SVGSVGElement>) => {
    const node = (event.target as Element).closest?.('[data-rm-key]')
    const svg = svgRef.current
    if (!node || !svg || drag.current || restoring.current) return
    const r = svg.getBoundingClientRect()
    const b = node.getBoundingClientRect()
    const pad = 60
    const right = selected && !sheet ? PANEL_W : 0
    let dx = 0
    let dy = 0
    if (b.left < r.left + pad) dx = r.left + pad - b.left
    else if (b.right > r.right - pad - right) dx = r.right - pad - right - b.right
    if (b.top < r.top + pad) dy = r.top + pad - b.top
    else if (b.bottom > r.bottom - pad) dy = r.bottom - pad - b.bottom
    if (dx || dy) { touched.current = true; view.current.x += dx; view.current.y += dy; apply(true) }
  }

  const chain = useMemo(() => (selected ? chainOf(selected) : null), [selected])
  const dimmedTrack = (id: string) => (chain ? ![...chain].some((c) => trackOf[c] === id) : focusTrack ? focusTrack !== id : false)
  const dimmedCourse = (id: string) => (chain ? !chain.has(id) : focusTrack ? trackOf[id] !== focusTrack : false)
  const walked = (edge: (typeof edges)[number]) => {
    if (!progress) return false
    if (edge.kind === 'hub') return tracks.find((t) => t.id === edge.track)!.courses.some((c) => isStarted(progress, c))
    if (edge.kind === 'root') return isStarted(progress, edge.to)
    return isWalked(progress, edge.from, edge.to)
  }

  const panel = selected ? <CoursePanel id={selected} progress={progress} sheet={sheet} onClose={closePanel} onGo={(id) => (phone || sheet ? openCourse(id) : activate(id))} /> : null
  const live = <p className="sr-only" role="status" aria-live="polite">{announcement}</p>

  if (phone) {
    return (
      <div className="rm rm-tree" data-testid="roadmap-tree">
        <div className="rm-toolbar"><Notice status={status} onRetry={onRetry} /></div>
        <p className="rm-tree-total">COM's 스터디 시작하기{progress && <b> 전체 {overall}%</b>}</p>
        {tracks.map((track) => <section key={track.id} className="rm-trk" aria-labelledby={`rm-trk-${track.id}`}>
          <h3 id={`rm-trk-${track.id}`} className="rm-trk-h">{track.title}<small>과정 {track.courses.length}개</small></h3>
          <ol>{track.courses.slice().sort((a, b) => depthOf[a] - depthOf[b] || track.courses.indexOf(a) - track.courses.indexOf(b)).map((id) => {
            const percent = percentOf(progress, id)
            const before = parentsOf(id).map((p) => courses[p].title).join(' · ')
            const next = isNextUp(progress, id)
            return <li key={id} data-depth={depthOf[id]}>
              <button type="button" className={`rm-row${next ? ' rm-row--next' : ''}`} aria-haspopup="dialog" aria-expanded={selected === id} onClick={(event) => { lastFocus.current = event.currentTarget; openCourse(id) }}>
                {progress && <svg className="rm-row-ring" viewBox="0 0 34 34" aria-hidden="true">
                  <circle cx="17" cy="17" r="14" className="rm-rg-bg" />
                  {isFinished(progress, id) ? <><circle cx="17" cy="17" r="16" className="rm-done-dot" /><path d="M10 17.5l5 5 9-10" className="rm-check" /></> : percent > 0 && <circle cx="17" cy="17" r="14" className="rm-rg" strokeDasharray={`${((circumference(14) * percent) / 100).toFixed(1)} ${circumference(14).toFixed(1)}`} transform="rotate(-90 17 17)" />}
                </svg>}
                <span className="rm-row-t"><b>{courses[id].title}</b><span>{progress ? `${doneCount(progress, id)}/${totalOf(id)}장` : `${totalOf(id)}장`}{before ? ` · 먼저 ${before}` : ''}</span></span>
                {next && <span className="rm-next-tag">다음 추천</span>}
                {progress && <span className="rm-row-pc">{isFinished(progress, id) ? '완료' : `${percent}%`}</span>}
              </button>
            </li>
          })}</ol>
        </section>)}
        {live}
        {panel}
      </div>
    )
  }

  return (
    <div className="rm">
      <div className="rm-stage" ref={stageRef} onPointerEnter={showHint} onFocus={showHint} aria-describedby="rm-hint-text" role="group" aria-label="스터디 로드맵 지도. Tab 키로 이동하고 Enter 키로 엽니다.">
        <svg ref={svgRef} className={panning ? 'rm-svg rm-panning' : 'rm-svg'} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onClick={onClick} onKeyDown={onKeyDown} onFocus={onFocus}>
          <defs>
            <marker id="rm-ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path className="rm-mk" d="M0 1 L9 5 L0 9z" /></marker>
            <marker id="rm-ah-walk" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path className="rm-mk-walk" d="M0 1 L9 5 L0 9z" /></marker>
            <marker id="rm-ah-hot" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path className="rm-mk-hot" d="M0 1 L9 5 L0 9z" /></marker>
          </defs>
          <g ref={vpRef} className="rm-vp">
            <g aria-hidden="true">{GUIDE_RADII.map((r) => <ellipse key={r} className="rm-guide" rx={r * ROADMAP_X_SCALE} ry={r} />)}</g>
            <g aria-hidden="true">{edges.map((edge) => {
              const hot = Boolean(chain && edge.kind === 'course' && chain.has(edge.from) && chain.has(edge.to))
              const dim = chain ? !hot : focusTrack ? !(edge.track === focusTrack || (edge.cross && trackOf[edge.from] === focusTrack)) : false
              const isWalked = walked(edge)
              return <path key={edge.key} data-edge={edge.key} d={edge.d} className={['rm-edge', edge.kind === 'hub' && 'rm-edge--hub', edge.cross && 'rm-edge--cross', isWalked && 'rm-edge--walked', hot && 'rm-edge--hot', dim && 'rm-dim'].filter(Boolean).join(' ')} markerEnd={edge.kind === 'hub' ? undefined : hot ? 'url(#rm-ah-hot)' : isWalked ? 'url(#rm-ah-walk)' : 'url(#rm-ah)'} />
            })}</g>
            <g>
              <g className="rm-node rm-center" tabIndex={0} role="button" aria-label={`${progress ? `전체 보기 ${overall}% ${counts.done}/${counts.total}장` : "COM's 스터디 전체 보기"}. 선택한 분야와 과정을 해제하고 전체 지도로 돌아갑니다`} data-rm-key="center">
                <circle className="rm-body" r={CENTER_R} />
                {progress && <><circle className="rm-center-ring" r={CENTER_R + 10} /><circle className="rm-center-prog" r={CENTER_R + 10} strokeDasharray={`${((circumference(CENTER_R + 10) * overall) / 100).toFixed(1)} ${circumference(CENTER_R + 10).toFixed(1)}`} transform="rotate(-90)" /></>}
                <circle className="rm-fr" r={CENTER_R + 20} />
                {progress ? <>
                  <text className="rm-t rm-t-b" y={-26}>전체 보기{' '}</text>
                  <text className="rm-big" y={8}>{overall}%{' '}</text>
                  <text className="rm-t rm-t-s" y={30}>{counts.done}/{counts.total}장</text>
                </> : <>
                  <text className="rm-t rm-t-s" y={-6}>COM's 스터디{' '}</text>
                  <text className="rm-t rm-t-b" y={18}>전체 보기</text>
                </>}
              </g>
              {tracks.map((track) => {
                const key = trackKey(track.id)
                const p = pos[key]
                const total = track.courses.reduce((sum, id) => sum + totalOf(id), 0)
                const done = track.courses.reduce((sum, id) => sum + doneCount(progress, id), 0)
                const percent = total ? Math.min(done >= total ? 100 : 99, Math.round((done / total) * 100)) : 0
                return [
                  <g key={key} className={['rm-node', 'rm-track', focusTrack === track.id && !selected && 'rm-sel', dimmedTrack(track.id) && 'rm-dim'].filter(Boolean).join(' ')} tabIndex={0} role="button" aria-pressed={focusTrack === track.id && !selected} aria-label={`${track.title} 분야, 과정 ${track.courses.length}개${progress ? `, ${percent}퍼센트` : ''}. 선택하면 이 분야만 강조합니다`} data-rm-key={key} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`}>
                    <rect className="rm-body" x={-TRACK_W / 2} y={-TRACK_H / 2} width={TRACK_W} height={TRACK_H} />
                    <rect className="rm-fr" x={-TRACK_W / 2 - 6} y={-TRACK_H / 2 - 6} width={TRACK_W + 12} height={TRACK_H + 12} />
                    <text className="rm-t" x={-74} y={7}>{track.title}</text>
                    {progress && <Ring cx={72} cy={0} r={11} percent={percent} done={false} />}
                  </g>,
                  ...track.courses.map((id) => {
                    const q = pos[id]
                    const coursePercent = percentOf(progress, id)
                    const next = isNextUp(progress, id)
                    const finished = isFinished(progress, id)
                    const before = parentsOf(id).map((parent) => courses[parent].title)
                    // The "next up" badge sits on the outer top corner, away from the arrows that arrive from the centre.
                    const badgeX = q.x >= 0 ? NODE_W / 2 - 36 : -NODE_W / 2 + 36
                    return <g key={id} className={['rm-node', 'rm-course', finished && 'rm-finished', next && 'rm-next', selected === id && 'rm-sel', dimmedCourse(id) && 'rm-dim'].filter(Boolean).join(' ')} tabIndex={0} role="button" aria-haspopup="dialog" aria-expanded={selected === id}
                      aria-label={`${courses[id].title}, ${track.title} 분야${progress ? `, ${doneCount(progress, id)}/${totalOf(id)}장 완료` : ''}${next ? ', 다음 추천' : ''}${before.length ? `, 먼저 ${before.join('·')}` : ', 바로 시작 가능'}. Enter로 자세히 보기`} data-rm-key={id} transform={`translate(${q.x.toFixed(1)} ${q.y.toFixed(1)})`}>
                      <title>{courses[id].title}</title>
                      <rect className="rm-body" x={-NODE_W / 2} y={-NODE_H / 2} width={NODE_W} height={NODE_H} />
                      <rect className="rm-fr" x={-NODE_W / 2 - 6} y={-NODE_H / 2 - 6} width={NODE_W + 12} height={NODE_H + 12} />
                      {progress && <Ring cx={-NODE_W / 2 + 28} cy={0} r={13} percent={coursePercent} done={finished} />}
                      <CourseTitle title={courses[id].title} progress={Boolean(progress)} />
                      {next && <g className="rm-badge" aria-hidden="true" transform={`translate(${badgeX} ${-NODE_H / 2 - 4})`}><rect x={-33} y={-11} width={66} height={22} rx={11} /><text y={5}>다음 추천</text></g>}
                    </g>
                  }),
                ]
              })}
            </g>
          </g>
        </svg>
        <div className={!sheet && selected ? 'rm-zoom rm-zoom--shift' : 'rm-zoom'} role="group" aria-label="지도 크기">
          <button type="button" aria-label="축소" onClick={() => zoomAt(1 / 1.3, ...centre(), true)}><Minus size={18} aria-hidden="true" /></button>
          <button type="button" aria-label="확대" onClick={() => zoomAt(1.3, ...centre(), true)}><Plus size={18} aria-hidden="true" /></button>
          <button type="button" className="rm-fit" aria-label="전체 보기" onClick={clearAll}>전체</button>
        </div>
        <div className="rm-info">
          <Notice status={status} onRetry={onRetry} />
          <div className="rm-legend" aria-hidden="true">
            {progress && <span><i className="rm-lg-ring" />진도</span>}
            <span><i className="rm-lg-solid" />같은 분야 순서</span>
            <span><i className="rm-lg-dash" />다른 분야로 이어지는 길</span>
            {anyWalked && <span><i className="rm-lg-walk" />들은 길</span>}
            <span><i className="rm-lg-hot" />선택한 길</span>
            {anyNext && <span><i className="rm-lg-next" />다음 추천</span>}
          </div>
        </div>
        <span id="rm-hint-text" className={hint ? 'rm-hint rm-hint--on' : 'rm-hint'}>드래그로 이동 · Ctrl(⌘)+휠 또는 두 손가락으로 확대</span>
        {!sheet && panel}
      </div>
      {live}
      {sheet && panel}
    </div>
  )
}
