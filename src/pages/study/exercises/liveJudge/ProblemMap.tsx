import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type FocusEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../../../contexts/useAuth'
import { useQuery } from '@tanstack/react-query'
import { JudgeTierBadge } from '../JudgeTierBadge'
import { listCtfChallenges, type CtfCategory, type CtfSummary } from '../../../../services/ctfApi'
import { CTF_CATEGORIES } from '../../../ctf/ctfLabels'
import { brightness, buildCtfCells, loadAlgorithmCells, type AlgorithmCell, type CtfCell, type MapCell } from './problemMapData'
import { useInView } from './useInView'
import { storeView, useFreshSolved, useMapView, type MapView } from './problemMapView'
import './problem-map.css'

type Tip = { cell: MapCell; prefix: string; left: number; top: number }

const Grid = memo(function Grid({ cells, dimmed, label, kind, solved, fresh, liveNumber }: { cells: MapCell[]; dimmed: boolean[]; label: string; kind: 'a' | 'c'; solved: ReadonlySet<string>; fresh: ReadonlySet<string>; liveNumber?: number }) {
  return (
    <div className="pm-grid" role="group" aria-label={label} data-kind={kind}>
      {cells.map((cell, i) => (
        <Link
          key={cell.key}
          to={cell.to}
          data-i={i}
          tabIndex={i === 0 ? 0 : -1}
          aria-label={cell.label}
          className={`pm-cell pm-l${brightness(cell.tier)}${liveNumber !== undefined && 'number' in cell && cell.number === liveNumber ? ' pm-live' : ''}${solved.has(cell.key) ? ' pm-done' : ''}${fresh.has(cell.key) ? ' pm-fresh' : ''}${dimmed[i] ? ' pm-off' : ''}`}
        />
      ))}
    </div>
  )
})

/** Chips that dim every cell outside one group. Pressing the active chip, or "전체", clears it. */
function Block<T extends MapCell>({ cells, groups, matches, kind, prefixOf, gridLabel, filterLabel, setTip, view, solved, fresh, liveNumber }: {
  cells: T[]
  groups: { name: string; count: number }[]
  matches: (cell: T, group: number) => boolean
  kind: 'a' | 'c'
  prefixOf: (cell: T) => string
  gridLabel: string
  filterLabel: string
  setTip: (tip: Tip | null) => void
  view: MapView
  solved: ReadonlySet<string>
  fresh: ReadonlySet<string>
  liveNumber?: number
}) {
  const [selected, setSelected] = useState(-1)
  // In the tilted view a hand on the board lays it flat so the cell under the pointer can be read and hit.
  const [touched, setTouched] = useState(false)
  const touchedNow = useRef(false)
  const flatSince = useRef(0)
  const showTimer = useRef(0)
  useEffect(() => () => window.clearTimeout(showTimer.current), [])
  const root = useRef<HTMLDivElement | null>(null)
  const dimmed = useMemo(() => cells.map((cell) => selected >= 0 && !matches(cell, selected)), [cells, selected, matches])
  const shown = dimmed.filter((off) => !off).length
  const current = useRef(0)

  const show = (el: HTMLElement) => {
    const cell = cells[Number(el.dataset.i)]
    if (!cell) return
    const r = el.getBoundingClientRect()
    setTip({ cell, prefix: prefixOf(cell), left: r.left + r.width / 2, top: r.top })
  }
  /** The board lies flat once per visit to the block; a tooltip waits for that, so it is not put on a cell that is still moving. */
  const lay = () => { if (!touchedNow.current) { touchedNow.current = true; flatSince.current = Date.now(); setTouched(true) } }
  const showWhenFlat = (el: HTMLElement) => {
    window.clearTimeout(showTimer.current)
    const wait = view === 'tilt' ? 650 - (Date.now() - flatSince.current) : 0
    if (wait > 0) showTimer.current = window.setTimeout(() => show(el), wait)
    else show(el)
  }
  const links = () => Array.from(root.current?.querySelectorAll<HTMLAnchorElement>('.pm-cell') ?? [])
  const go = (list: HTMLAnchorElement[], to: number) => {
    const next = Math.max(0, Math.min(list.length - 1, to))
    list[current.current].tabIndex = -1
    current.current = next
    list[next].tabIndex = 0
    list[next].focus()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const list = links()
    if (!list.length) return
    const top = list[0].offsetTop
    const columns = Math.max(1, list.findIndex((el) => el.offsetTop !== top) === -1 ? list.length : list.findIndex((el) => el.offsetTop !== top))
    const step = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns } as Record<string, number>)[event.key]
    if (step) { event.preventDefault(); go(list, current.current + step) }
    else if (event.key === 'Home') { event.preventDefault(); go(list, 0) }
    else if (event.key === 'End') { event.preventDefault(); go(list, list.length - 1) }
    else if (event.key === 'Escape') setTip(null)
  }
  const onFocus = (event: FocusEvent) => {
    // Keyboard focus lays the board flat too; the tooltip waits for it, so it is not placed on the leaning cell.
    lay()
    const el = event.target as HTMLElement
    if (!el.classList.contains('pm-cell')) return
    const list = links()
    list[current.current].tabIndex = -1
    current.current = list.indexOf(el as HTMLAnchorElement)
    el.tabIndex = 0
    showWhenFlat(el)
  }
  const onOver = (event: PointerEvent) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>('.pm-cell')
    if (el) showWhenFlat(el)
  }
  const leave = () => { window.clearTimeout(showTimer.current); setTip(null); touchedNow.current = false; setTouched(false) }

  return (
    <div className="pm-block" ref={root} data-kind={kind} data-view={view} data-flat={view === 'flat' || touched || undefined} style={{ '--n': cells.length } as CSSProperties}
      onKeyDown={onKeyDown} onFocus={onFocus} onBlur={(event) => { window.clearTimeout(showTimer.current); setTip(null); if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { touchedNow.current = false; setTouched(false) } }}
      onPointerEnter={lay} onPointerOver={onOver} onPointerLeave={leave}>
      <div className="pm-fchips" role="group" aria-label={filterLabel}>
        <button type="button" className="pm-chip" aria-pressed={selected < 0} onClick={() => setSelected(-1)}>전체</button>
        {groups.map((group, j) => (
          <button key={group.name} type="button" className="pm-chip" aria-pressed={selected === j} onClick={() => setSelected(selected === j ? -1 : j)}>
            {group.name}<small>{group.count}</small>
          </button>
        ))}
        <code className="pm-cnt">{selected < 0 ? `${cells.length}문제` : `${shown} / ${cells.length}문제`}</code>
      </div>
      <div className="pm-gridbox">
        <Grid cells={cells} dimmed={dimmed} label={gridLabel} kind={kind} solved={solved} fresh={fresh} liveNumber={liveNumber} />
      </div>
    </div>
  )
}

function Tooltip({ tip }: { tip: Tip | null }) {
  if (!tip) return null
  const { cell } = tip
  // Keep the tooltip inside the viewport: centered over the cell, nudged by the browser width.
  const width = 300
  const left = Math.min(Math.max(8 + width / 2, tip.left), window.innerWidth - 8 - width / 2)
  const above = tip.top > 70
  return (
    <div className="pm-tip is-on" role="tooltip" style={{ left, top: above ? tip.top - 10 : tip.top + 36, transform: `translate(-50%, ${above ? '-100%' : '0'})` }}>
      <code>{tip.prefix}</code>{cell.title}
      <JudgeTierBadge problem={{ level: 1, difficultyTier: cell.tier }} />
    </div>
  )
}

function ViewToggle({ view }: { view: MapView }) {
  return (
    <div className="pm-view" role="group" aria-label="지도 보기 방식">
      {([['flat', '평면'], ['tilt', '입체']] as const).map(([value, label]) => (
        <button key={value} type="button" aria-pressed={view === value} onClick={() => storeView(value)}>{label}</button>
      ))}
    </div>
  )
}

type Props = {
  kind: 'algorithm' | 'ctf'
  /** Cell keys the member has solved (`a<number>` or `c<id>`). Absent for visitors. */
  solved?: ReadonlySet<string>
  /** True once `solved` is the member's real record, not a placeholder. */
  solvedReady?: boolean
  /** The problem the visitor's live judge runs; its cell is marked. */
  liveNumber?: number
}

const NONE: ReadonlySet<string> = new Set()

export default function ProblemMap({ kind, solved = NONE, solvedReady = false, liveNumber }: Props) {
  const { user } = useAuth()
  const member = Boolean(user)
  const section = useRef<HTMLElement | null>(null)
  const near = useInView(section, '400px 0px')
  const { view, forcedFlat } = useMapView(member)
  const algorithms = useQuery({ queryKey: ['problem-map', 'algorithms'], queryFn: loadAlgorithmCells, enabled: near && kind === 'algorithm', staleTime: Infinity })
  const ctf = useQuery<CtfSummary[]>({ queryKey: ['ctf', 'challenges'], queryFn: listCtfChallenges, enabled: near && kind === 'ctf' })
  const [tip, setTip] = useState<Tip | null>(null)
  const hideTip = useCallback((next: Tip | null) => setTip(next), [])
  useEffect(() => {
    const hide = () => setTip(null)
    window.addEventListener('scroll', hide, { passive: true })
    return () => window.removeEventListener('scroll', hide)
  }, [])
  const ctfCells = useMemo(() => (ctf.data ? buildCtfCells(ctf.data) : []), [ctf.data])
  const ctfGroups = useMemo(() => {
    const present = (Object.keys(CTF_CATEGORIES) as CtfCategory[]).filter((key) => ctfCells.some((cell) => cell.category === key))
    return { keys: present, groups: present.map((key) => ({ name: CTF_CATEGORIES[key], count: ctfCells.filter((cell) => cell.category === key).length })) }
  }, [ctfCells])
  const algorithmGroups = useMemo(() => (algorithms.data
    ? algorithms.data.topics.map((name, t) => ({ name, count: algorithms.data.cells.filter((cell) => cell.topics.includes(t)).length }))
    : []), [algorithms.data])
  const matchAlgorithm = useCallback((cell: AlgorithmCell, group: number) => cell.topics.includes(group), [])
  const matchCtf = useCallback((cell: CtfCell, group: number) => cell.category === ctfGroups.keys[group], [ctfGroups])
  const loaded = kind === 'algorithm' ? Boolean(algorithms.data) : ctfCells.length > 0
  const fresh = useFreshSolved(kind, user ? String(user.studentId) : null, solved, member && solvedReady && loaded)
  const failed = kind === 'algorithm' ? algorithms.isError : ctf.isError
  const lit = loaded ? (kind === 'algorithm' ? algorithms.data!.cells : ctfCells).filter((cell) => solved.has(cell.key)).length : 0

  return (
    <section ref={section} id="problem-map" className="pm" data-kind={kind} aria-labelledby="pm-title">
      <div className="pm-head">
        <h2 id="pm-title">문제 지도</h2>
        <p className="pm-legend">
          <span>쉬움</span>
          <span className="pm-sw" aria-hidden="true"><i className="pm-l0" /><i className="pm-l1" /><i className="pm-l2" /><i className="pm-l3" /><i className="pm-l4" /></span>
          <span>어려움</span>
          {member && solvedReady && <span className="pm-key"><i className="pm-done" aria-hidden="true" />푼 문제 <code>{lit}</code></span>}
          {liveNumber !== undefined && !member && <span className="pm-key"><i className="pm-live" aria-hidden="true" />위에서 채점한 {liveNumber}번</span>}
        </p>
        {!forcedFlat && <ViewToggle view={view} />}
      </div>
      <div className="pm-maps" aria-busy={near && !loaded && !failed}>
        {kind === 'algorithm' && algorithms.data && (
          <Block<AlgorithmCell>
            cells={algorithms.data.cells} groups={algorithmGroups} matches={matchAlgorithm} kind="a" view={view} solved={solved} fresh={fresh} liveNumber={liveNumber}
            prefixOf={(cell) => String(cell.number)} gridLabel="알고리즘 문제 지도" filterLabel="지도 필터" setTip={hideTip}
          />
        )}
        {kind === 'ctf' && ctfCells.length > 0 && (
          <Block<CtfCell>
            cells={ctfCells} groups={ctfGroups.groups} matches={matchCtf} kind="c" view={view} solved={solved} fresh={fresh}
            prefixOf={(cell) => CTF_CATEGORIES[cell.category]} gridLabel="CTF 문제 지도" filterLabel="지도 필터" setTip={hideTip}
          />
        )}
        {failed && <p className="pm-fail">문제 지도를 불러오지 못했습니다. 새로 고침해 주세요.</p>}
        {!loaded && !failed && <div className="pm-skeleton" aria-hidden="true" />}
      </div>
      <Tooltip tip={tip} />
    </section>
  )
}
