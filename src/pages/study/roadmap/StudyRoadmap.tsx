import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { Check, Minus, Plus, X } from 'lucide-react'
import { hasCoursePractice } from '../practice/coursePracticeIds'
import {
  GUIDE_RADII, NODE_H, NODE_W, TRACK_H, TRACK_W, CENTER_R, allKeys, bounds, chainOf, childrenOf, courseIds, courses, depthOf, doneCount, edges, isNextUp,
  overallPercent, parentsOf, percentOf, pos, totalOf, trackOf, tracks, type RoadmapProgress,
} from './roadmapModel'
import './roadmap.css'

const MOBILE_QUERY = '(max-width: 760px)'
const useMobile = () => {
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(MOBILE_QUERY).matches)
  useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY)
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return mobile
}
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const circumference = (r: number) => 2 * Math.PI * r
const trackKey = (id: string) => `track:${id}`

function Ring({ cx, cy, r, percent, done }: { cx: number; cy: number; r: number; percent: number; done: boolean }) {
  const c = circumference(r)
  if (done) return <g aria-hidden="true"><circle className="rm-done-dot" cx={cx} cy={cy} r={r + 2} /><path className="rm-check" d={`M${cx - 6} ${cy + 0.5}l4.2 4.4 8-9`} /></g>
  return <g aria-hidden="true">
    <circle className="rm-rg-bg" cx={cx} cy={cy} r={r} />
    {percent > 0 && <circle className="rm-rg" cx={cx} cy={cy} r={r} strokeDasharray={`${((c * percent) / 100).toFixed(1)} ${c.toFixed(1)}`} transform={`rotate(-90 ${cx} ${cy})`} />}
  </g>
}

function CoursePanel({ id, progress, onClose, onGo, mobile }: { id: string; progress: RoadmapProgress; onClose: () => void; onGo: (id: string) => void; mobile: boolean }) {
  const course = courses[id]
  const done = doneCount(progress, id)
  const total = totalOf(id)
  const percent = percentOf(progress, id)
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { closeRef.current?.focus({ preventScroll: true }) }, [id])
  const before = parentsOf(id)
  const after = childrenOf(id)
  const track = tracks.find((t) => t.id === course.trackId)
  const label = !progress || done === 0 ? '시작하기' : done >= total ? '다시 보기' : '이어서 하기'
  const link = (other: string) => <button key={other} type="button" className="rm-chip-btn" onClick={() => onGo(other)}>{courses[other].title}</button>
  return (
    <aside className={`rm-panel${mobile ? ' rm-panel--sheet' : ''}`} role="dialog" aria-modal="false" aria-labelledby="rm-panel-title" data-testid="roadmap-panel">
      <div className="rm-panel-in">
        <button ref={closeRef} type="button" className="rm-x" aria-label="닫기" onClick={onClose}><X size={18} aria-hidden="true" /></button>
        <p className="rm-eyebrow">{track?.title} 분야</p>
        <h3 id="rm-panel-title">{course.title}</h3>
        <p className="rm-sub">{course.subtitle}</p>
        {progress && <div className="rm-prog">
          <div className="rm-prog-row"><span>내 진도</span><b>{done}/{total}장 · {percent}%</b></div>
          <div className="rm-bar" role="progressbar" aria-label={`${course.title} 진도`} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${percent}%` }} /></div>
        </div>}
        <p className="rm-desc">{course.description}</p>
        <h4>추천 순서</h4>
        <div className="rm-rel"><em>먼저</em>{before.length ? before.map(link) : <em>바로 시작해도 돼요</em>}</div>
        <div className="rm-rel"><em>다음</em>{after.length ? after.map(link) : <em>이 과정이 마지막이에요</em>}</div>
        <h4>강의 {total}개</h4>
        <ol className="rm-chs">{course.chapters.map((chapter) => <li key={chapter.id} className={progress?.[id]?.includes(chapter.id) ? 'on' : undefined}><span className="rm-mark" aria-hidden="true">{progress?.[id]?.includes(chapter.id) && <Check size={12} strokeWidth={3} />}</span><span>{chapter.title}</span></li>)}</ol>
      </div>
      <div className="rm-panel-foot">
        <Link className="ui-btn ui-btn--primary ui-btn--block" to={`/study/${id}`}>{label}</Link>
        {hasCoursePractice(id) && <Link className="ui-btn ui-btn--secondary ui-btn--block" to={`/study/${id}/practice`}>실습 문제</Link>}
      </div>
    </aside>
  )
}

/** The radial roadmap (desktop) or a vertical tree (phones). Courses only link to other study courses. */
export default function StudyRoadmap({ progress }: { progress: RoadmapProgress }) {
  const mobile = useMobile()
  const [focusTrack, setFocusTrack] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const vpRef = useRef<SVGGElement>(null)
  const view = useRef({ x: 0, y: 0, k: 1 })
  const lastFocus = useRef<Element | null>(null)
  const overall = overallPercent(progress)

  const apply = useCallback((animate?: boolean) => {
    const vp = vpRef.current
    if (!vp) return
    vp.classList.toggle('rm-anim', Boolean(animate) && !reducedMotion())
    vp.style.transform = `translate(${view.current.x}px,${view.current.y}px) scale(${view.current.k})`
  }, [])
  const fit = useCallback((keys: string[], animate: boolean, pad = 26, rightPad = 0) => {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect || !rect.width) return
    const b = bounds(keys)
    const bw = b.x1 - b.x0
    const bh = b.y1 - b.y0
    const aw = rect.width - pad * 2 - rightPad
    const ah = rect.height - pad * 2 - 40
    const k = Math.min(aw / bw, ah / bh, 1.4)
    view.current = { k, x: pad + (aw - bw * k) / 2 - b.x0 * k, y: pad + 6 + (ah - bh * k) / 2 - b.y0 * k }
    apply(animate)
  }, [apply])
  const zoomAt = useCallback((factor: number, cx: number, cy: number, animate?: boolean) => {
    const v = view.current
    const k = Math.max(0.3, Math.min(2.6, v.k * factor))
    const f = k / v.k
    view.current = { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f }
    apply(animate)
  }, [apply])
  const centre = () => { const r = svgRef.current!.getBoundingClientRect(); return [r.width / 2, r.height / 2] as const }

  const refit = useCallback((animate: boolean) => {
    if (selected) fit([...chainOf(selected)], animate, 60, 380)
    else if (focusTrack) fit([trackKey(focusTrack), ...(tracks.find((t) => t.id === focusTrack)?.courses ?? [])], animate, 50)
    else fit(allKeys, animate)
  }, [fit, focusTrack, selected])
  useLayoutEffect(() => { if (!mobile) refit(false) }, [mobile]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const stage = stageRef.current
    if (mobile || !stage || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => refit(false))
    observer.observe(stage)
    return () => observer.disconnect()
  }, [mobile, refit])
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const r = svg.getBoundingClientRect()
      zoomAt(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0016)), event.clientX - r.left, event.clientY - r.top)
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [mobile, zoomAt])

  const clearAll = useCallback(() => { setFocusTrack(null); setSelected(null); window.requestAnimationFrame(() => fit(allKeys, true)) }, [fit])
  const closePanel = useCallback(() => {
    setSelected(null)
    const target = lastFocus.current
    if (target instanceof HTMLElement || target instanceof SVGElement) window.requestAnimationFrame(() => (target as HTMLElement).focus({ preventScroll: true }))
    window.requestAnimationFrame(() => (focusTrack ? fit([trackKey(focusTrack), ...(tracks.find((t) => t.id === focusTrack)?.courses ?? [])], true, 50) : fit(allKeys, true)))
  }, [fit, focusTrack])
  const activate = useCallback((key: string) => {
    if (key === 'center') return clearAll()
    if (key.startsWith('track:')) {
      const id = key.slice(6)
      if (focusTrack === id && !selected) return clearAll()
      setFocusTrack(id)
      setSelected(null)
      fit([key, ...(tracks.find((t) => t.id === id)?.courses ?? [])], true, 50)
      return
    }
    lastFocus.current = svgRef.current?.querySelector(`[data-rm-key="${key}"]`) ?? lastFocus.current
    setSelected(key)
    setFocusTrack(trackOf[key])
    fit([...chainOf(key)], true, 60, 380)
  }, [clearAll, fit, focusTrack, selected])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (selected) closePanel()
      else if (focusTrack) clearAll()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [selected, focusTrack, closePanel, clearAll])

  // Pointer: drag to pan, two fingers to pinch, a still tap activates the node under the finger.
  const pointers = useRef(new Map<number, [number, number]>())
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; target: EventTarget } | null>(null)
  const pinch = useRef<{ d: number; k: number } | null>(null)
  const moved = useRef(0)
  const [panning, setPanning] = useState(false)
  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, [event.clientX, event.clientY])
    vpRef.current?.classList.remove('rm-anim')
    if (pointers.current.size === 1) { drag.current = { x: event.clientX, y: event.clientY, vx: view.current.x, vy: view.current.y, target: event.target }; moved.current = 0 }
    if (pointers.current.size === 2) { const [a, b] = [...pointers.current.values()]; pinch.current = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: view.current.k }; moved.current = 99 }
  }
  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(event.pointerId)) return
    pointers.current.set(event.pointerId, [event.clientX, event.clientY])
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()]
      const d = Math.hypot(a[0] - b[0], a[1] - b[1])
      const r = event.currentTarget.getBoundingClientRect()
      zoomAt(Math.max(0.3, Math.min(2.6, (pinch.current.k * d) / pinch.current.d)) / view.current.k, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top)
      return
    }
    const g = drag.current
    if (!g) return
    const dx = event.clientX - g.x
    const dy = event.clientY - g.y
    moved.current = Math.max(moved.current, Math.hypot(dx, dy))
    if (moved.current > 5) { setPanning(true); view.current.x = g.vx + dx; view.current.y = g.vy + dy; apply() }
  }
  const onPointerEnd = (event: ReactPointerEvent<SVGSVGElement>) => {
    const tap = moved.current <= 5
    const target = drag.current?.target
    pointers.current.delete(event.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    if (pointers.current.size) return
    setPanning(false)
    if (drag.current && tap && event.type === 'pointerup') {
      const node = target instanceof Element ? target.closest('[data-rm-key]') : null
      if (node) activate(node.getAttribute('data-rm-key')!)
      else if (selected) closePanel()
      else if (focusTrack) clearAll()
    }
    drag.current = null
  }
  const onKeyDown = (event: React.KeyboardEvent<SVGSVGElement>) => {
    const node = (event.target as Element).closest?.('[data-rm-key]')
    if (node && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); activate(node.getAttribute('data-rm-key')!) }
  }
  // Tabbing to a node that sits outside the view slides it in.
  const onFocus = (event: React.FocusEvent<SVGSVGElement>) => {
    const node = (event.target as Element).closest?.('[data-rm-key]')
    const svg = svgRef.current
    if (!node || !svg || drag.current) return
    const r = svg.getBoundingClientRect()
    const b = node.getBoundingClientRect()
    const pad = 60
    const right = selected ? 380 : 0
    let dx = 0
    let dy = 0
    if (b.left < r.left + pad) dx = r.left + pad - b.left
    else if (b.right > r.right - pad - right) dx = r.right - pad - right - b.right
    if (b.top < r.top + pad) dy = r.top + pad - b.top
    else if (b.bottom > r.bottom - pad) dy = r.bottom - pad - b.bottom
    if (dx || dy) { view.current.x += dx; view.current.y += dy; apply(true) }
  }

  const chain = useMemo(() => (selected ? chainOf(selected) : null), [selected])
  const dimmedTrack = (id: string) => (chain ? ![...chain].some((c) => trackOf[c] === id) : focusTrack ? focusTrack !== id : false)
  const dimmedCourse = (id: string) => (chain ? !chain.has(id) : focusTrack ? trackOf[id] !== focusTrack : false)
  const walked = (edge: (typeof edges)[number]) => {
    if (!progress) return false
    if (edge.kind === 'hub') return tracks.find((t) => t.id === edge.track)!.courses.some((c) => doneCount(progress, c) > 0)
    if (edge.kind === 'root') return percentOf(progress, edge.to) > 0
    return percentOf(progress, edge.from) === 100
  }

  const panel = selected ? <CoursePanel id={selected} progress={progress} mobile={mobile} onClose={closePanel} onGo={(id) => { if (mobile) setSelected(id); else activate(id) }} /> : null

  if (mobile) {
    return (
      <div className="rm rm-tree" data-testid="roadmap-tree">
        <p className="rm-tree-total">COM's 스터디 시작하기{progress && <b> 전체 {overall}%</b>}</p>
        {tracks.map((track) => <section key={track.id} className="rm-trk" aria-labelledby={`rm-trk-${track.id}`}>
          <h3 id={`rm-trk-${track.id}`} className="rm-trk-h">{track.title}<small>과정 {track.courses.length}개</small></h3>
          <ol>{track.courses.slice().sort((a, b) => depthOf[a] - depthOf[b] || track.courses.indexOf(a) - track.courses.indexOf(b)).map((id) => {
            const percent = percentOf(progress, id)
            const before = parentsOf(id).map((p) => courses[p].title).join(' · ')
            const next = isNextUp(progress, id)
            return <li key={id} data-depth={depthOf[id]}>
              <button type="button" className={`rm-row${next ? ' rm-row--next' : ''}`} onClick={(event) => { lastFocus.current = event.currentTarget; setSelected(id) }}>
                <svg className="rm-row-ring" viewBox="0 0 34 34" aria-hidden="true">
                  <circle cx="17" cy="17" r="14" className="rm-rg-bg" />
                  {percent === 100 ? <><circle cx="17" cy="17" r="16" className="rm-done-dot" /><path d="M10 17.5l5 5 9-10" className="rm-check" /></> : percent > 0 && <circle cx="17" cy="17" r="14" className="rm-rg" strokeDasharray={`${((circumference(14) * percent) / 100).toFixed(1)} ${circumference(14).toFixed(1)}`} transform="rotate(-90 17 17)" />}
                </svg>
                <span className="rm-row-t"><b>{courses[id].title}</b><span>{progress ? `${doneCount(progress, id)}/${totalOf(id)}장` : `${totalOf(id)}장`}{before ? ` · 먼저 ${before}` : ''}</span></span>
                {next && <span className="rm-next-tag">다음 추천</span>}
                {progress && <span className="rm-row-pc">{percent === 100 ? '완료' : `${percent}%`}</span>}
              </button>
            </li>
          })}</ol>
        </section>)}
        {selected && <div className="rm-sheet-bg" onClick={closePanel} aria-hidden="true" />}
        {panel}
      </div>
    )
  }

  return (
    <div className="rm" ref={stageRef}>
      <div className="rm-stage" role="group" aria-label="스터디 로드맵 지도. Tab 키로 이동하고 Enter 키로 엽니다.">
        <svg ref={svgRef} className={panning ? 'rm-svg rm-panning' : 'rm-svg'} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onKeyDown={onKeyDown} onFocus={onFocus}>
          <defs>
            <marker id="rm-ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path className="rm-mk" d="M0 1 L9 5 L0 9z" /></marker>
            <marker id="rm-ah-hot" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path className="rm-mk-hot" d="M0 1 L9 5 L0 9z" /></marker>
          </defs>
          <g ref={vpRef} className="rm-vp">
            <g aria-hidden="true">{GUIDE_RADII.map((r) => <ellipse key={r} className="rm-guide" rx={r * 1.55} ry={r} />)}</g>
            <g aria-hidden="true">{edges.map((edge) => {
              const hot = Boolean(chain && edge.kind === 'course' && chain.has(edge.from) && chain.has(edge.to))
              const dim = chain ? !hot : focusTrack ? !(edge.track === focusTrack || (edge.cross && trackOf[edge.from] === focusTrack)) : false
              const isWalked = walked(edge)
              return <path key={edge.key} d={edge.d} className={['rm-edge', edge.kind === 'hub' && 'rm-edge--hub', edge.cross && 'rm-edge--cross', isWalked && 'rm-edge--walked', hot && 'rm-edge--hot', dim && 'rm-dim'].filter(Boolean).join(' ')} markerEnd={edge.kind === 'hub' ? undefined : hot || isWalked ? 'url(#rm-ah-hot)' : 'url(#rm-ah)'} />
            })}</g>
            <g>
              <g className="rm-node rm-center" tabIndex={0} role="button" aria-label={`COM's 스터디 시작하기${progress ? `, 전체 ${overall}퍼센트` : ''}. 전체 보기로 돌아갑니다`} data-rm-key="center" transform="translate(0 0)">
                <circle className="rm-body" r={CENTER_R} />
                {progress && <><circle className="rm-center-ring" r={CENTER_R + 10} /><circle className="rm-center-prog" r={CENTER_R + 10} strokeDasharray={`${((circumference(CENTER_R + 10) * overall) / 100).toFixed(1)} ${circumference(CENTER_R + 10).toFixed(1)}`} transform="rotate(-90)" /></>}
                <circle className="rm-fr" r={CENTER_R + 20} />
                <text className="rm-t" y={progress ? -22 : -12}>COM's</text>
                <text className="rm-t" y={progress ? -3 : 8}>스터디 시작하기</text>
                {progress && <text className="rm-big" y={31}>{overall}%</text>}
              </g>
              {tracks.map((track) => {
                const key = trackKey(track.id)
                const p = pos[key]
                const total = track.courses.reduce((sum, id) => sum + totalOf(id), 0)
                const done = track.courses.reduce((sum, id) => sum + doneCount(progress, id), 0)
                const percent = total ? Math.round((done / total) * 100) : 0
                return <g key={key} className={['rm-node', 'rm-track', focusTrack === track.id && !selected && 'rm-sel', dimmedTrack(track.id) && 'rm-dim'].filter(Boolean).join(' ')} tabIndex={0} role="button" aria-pressed={focusTrack === track.id} aria-label={`${track.title} 분야, 과정 ${track.courses.length}개${progress ? `, ${percent}퍼센트` : ''}. 선택하면 이 분야만 강조합니다`} data-rm-key={key} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`}>
                  <rect className="rm-body" x={-TRACK_W / 2} y={-TRACK_H / 2} width={TRACK_W} height={TRACK_H} />
                  <rect className="rm-fr" x={-TRACK_W / 2 - 6} y={-TRACK_H / 2 - 6} width={TRACK_W + 12} height={TRACK_H + 12} />
                  <text className="rm-t" x={-74} y={7}>{track.title}</text>
                  {progress && <Ring cx={72} cy={0} r={11} percent={percent} done={false} />}
                </g>
              })}
              {courseIds.map((id) => {
                const p = pos[id]
                const percent = percentOf(progress, id)
                const next = isNextUp(progress, id)
                const finished = Boolean(progress) && percent === 100
                return <g key={id} className={['rm-node', 'rm-course', finished && 'rm-finished', next && 'rm-next', selected === id && 'rm-sel', dimmedCourse(id) && 'rm-dim'].filter(Boolean).join(' ')} tabIndex={0} role="button" aria-label={`${courses[id].title}${progress ? `, ${doneCount(progress, id)}/${totalOf(id)}장 완료` : ''}${next ? ', 다음 추천' : ''}. Enter로 자세히 보기`} data-rm-key={id} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`}>
                  <rect className="rm-body" x={-NODE_W / 2} y={-NODE_H / 2} width={NODE_W} height={NODE_H} />
                  <rect className="rm-fr" x={-NODE_W / 2 - 6} y={-NODE_H / 2 - 6} width={NODE_W + 12} height={NODE_H + 12} />
                  <Ring cx={-NODE_W / 2 + 28} cy={0} r={13} percent={percent} done={finished} />
                  <text className="rm-t" x={-NODE_W / 2 + 54} y={7}>{courses[id].title}</text>
                  {next && <g className="rm-badge" transform={`translate(${NODE_W / 2 - 40} ${-NODE_H / 2})`}><rect x={-33} y={-11} width={66} height={22} rx={11} /><text y={5}>다음 추천</text></g>}
                </g>
              })}
            </g>
          </g>
        </svg>
        {progress ? null : <span className="rm-chip">로그인하면 내 진도가 표시돼요</span>}
        <span className="rm-hint">드래그로 이동 · 휠로 확대</span>
        <div className="rm-legend" aria-hidden="true">
          {progress && <span><i className="rm-lg-ring" />진도</span>}
          <span><i className="rm-lg-solid" />같은 분야 순서</span>
          <span><i className="rm-lg-dash" />다른 분야로 이어지는 길</span>
          {progress && <span><i className="rm-lg-hot" />들은 길 · 선택한 길</span>}
          {progress && <span><i className="rm-lg-next" />다음 추천</span>}
        </div>
        <div className="rm-zoom">
          <button type="button" aria-label="확대" onClick={() => zoomAt(1.3, ...centre(), true)}><Plus size={18} aria-hidden="true" /></button>
          <button type="button" aria-label="축소" onClick={() => zoomAt(1 / 1.3, ...centre(), true)}><Minus size={18} aria-hidden="true" /></button>
          <button type="button" className="rm-fit" aria-label="전체 보기" onClick={clearAll}>전체</button>
        </div>
        {panel}
      </div>
    </div>
  )
}
