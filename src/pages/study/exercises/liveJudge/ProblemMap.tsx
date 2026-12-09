import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type FocusEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../../../contexts/useAuth'
import { useQuery } from '@tanstack/react-query'
import { JudgeTierBadge } from '../JudgeTierBadge'
import { listCtfChallenges, type CtfCategory, type CtfSummary } from '../../../../services/ctfApi'
import { CTF_CATEGORIES } from '../../../ctf/ctfLabels'
import { brightness, buildAlgorithmCells, buildCtfCells, type AlgorithmCell, type CtfCell, type MapCell } from './problemMapData'
import MapFold from './MapFold'
import { useInView } from './useInView'
import { storeView, useFreshSolved, useMapView, type MapView } from './problemMapView'
import './problem-map.css'

type Tip = { cell: MapCell; prefix: string; left: number; top: number }
/** A run of neighbouring cells that belong together (a CTF field, a thousand of problem numbers), with its label. */
type Band = { key: string; label: string; from: number; to: number }

const Grid = memo(function Grid({ cells, bands, dimmed, label, kind, solved, fresh, liveNumber, onOpen }: {
  cells: MapCell[]; bands: Band[]; dimmed: boolean[]; label: string; kind: 'a' | 'c'; solved: ReadonlySet<string>; fresh: ReadonlySet<string>; liveNumber?: number
  onOpen: (event: MouseEvent) => void
}) {
  return (
    // One handler for the whole board: 712 plain anchors that re-render for free, instead of 712 router links.
    <div className="pm-grid" role="group" aria-label={label} data-kind={kind} onClick={onOpen}>
      {bands.map((band) => (
        // A band carries the column rise (--t) for its cells, so a rising board restyles a couple dozen bands per frame and each cell
        // only when its band takes a step, not every moving cell on every frame. --b is where the band starts along the reading order.
        <div key={band.key} className="pm-band" role="group" aria-label={`${band.label}, ${band.to - band.from}문제`} style={{ '--b': band.from / cells.length } as CSSProperties}>
          <span className="pm-bl" aria-hidden="true">{band.label}</span>
          {cells.slice(band.from, band.to).map((cell, k) => {
            const i = band.from + k
            const live = liveNumber !== undefined && 'number' in cell && cell.number === liveNumber
            const done = solved.has(cell.key)
            return (
              <a
                key={cell.key}
                href={cell.to}
                data-i={i}
                tabIndex={i === 0 ? 0 : -1}
                aria-label={`${cell.label}${done ? ', 해결' : ''}${live ? ', 위에서 채점한 문제' : ''}`}
                className={`pm-cell pm-l${brightness(cell.tier)}${live ? ' pm-live' : ''}${done ? ' pm-done' : ''}${fresh.has(cell.key) ? ' pm-fresh' : ''}${dimmed[i] ? ' pm-off' : ''}`}
              />
            )
          })}
        </div>
      ))}
    </div>
  )
})

const rad = (degrees: number) => (degrees * Math.PI) / 180

/** Chips that dim every cell outside one group of the map (not of the list below). Pressing the active chip, or "전체", clears it. */
function Block<T extends MapCell>({ cells, bands, groups, matches, kind, prefixOf, gridLabel, filterLabel, setTip, view, solved, fresh, liveNumber, onOpen }: {
  cells: T[]
  bands: Band[]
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
  onOpen: (event: MouseEvent) => void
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
  // The columns rise when the board first comes into view, not while it is still off screen.
  const seen = useInView(root, '0px', 0.1)
  // The wave (a delay along the reading order) plays whenever the columns come up from a flat board: on first sight, when the
  // reader turns 입체 back on, and when a hand leaves the board (for 1.3 s each time). A filter change moves every column at once.
  // The mark lives on the DOM only (React does not render it), so the wave costs no extra render. Set before paint, so the
  // first frame that has data-seen, or no longer has data-flat, already carries the delays.
  useLayoutEffect(() => {
    const block = root.current
    if (!block || !seen || view !== 'tilt' || touched) return
    block.setAttribute('data-rising', '')
    const timer = window.setTimeout(() => block.removeAttribute('data-rising'), 1300)
    return () => { window.clearTimeout(timer); block.removeAttribute('data-rising') }
  }, [seen, view, touched])

  // The tilted board needs the height it really covers on screen. Its layout box stays the flat grid's, so laying it flat moves nothing.
  useEffect(() => {
    const block = root.current
    const box = block?.querySelector<HTMLElement>('.pm-gridbox')
    const grid = block?.querySelector<HTMLElement>('.pm-grid')
    if (view !== 'tilt' || !block || !box || !grid) return
    const fit = () => {
      const scale = parseFloat(getComputedStyle(box).getPropertyValue('--ps')) || 0.78
      const projected = scale * Math.cos(rad(50)) * (grid.offsetWidth * Math.sin(rad(35)) + grid.offsetHeight * Math.cos(rad(35)))
      box.style.setProperty('--pad', `${Math.max(10, Math.ceil((projected - grid.offsetHeight) / 2) + 22 + 34)}px`)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(grid)
    observer.observe(block)
    return () => observer.disconnect()
  }, [view, cells.length])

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
    const before = Math.min(current.current, list.length - 1)
    list[before].tabIndex = -1
    current.current = next
    list[next].tabIndex = 0
    list[next].focus()
  }
  /** The cell above or below: the nearest row in that direction, and in it the cell closest to the same column. */
  const vertical = (list: HTMLAnchorElement[], from: number, direction: 1 | -1) => {
    const here = list[from]
    let row = -1
    for (const el of list) {
      const dy = (el.offsetTop - here.offsetTop) * direction
      if (dy > 0 && (row === -1 || dy < row)) row = dy
    }
    if (row === -1) return from
    let best = from
    let distance = Infinity
    list.forEach((el, i) => {
      if ((el.offsetTop - here.offsetTop) * direction !== row) return
      const d = Math.abs(el.offsetLeft - here.offsetLeft)
      if (d < distance) { distance = d; best = i }
    })
    return best
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const list = links()
    if (!list.length) return
    const at = Math.min(current.current, list.length - 1)
    if (event.key === 'ArrowRight') { event.preventDefault(); go(list, at + 1) }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); go(list, at - 1) }
    else if (event.key === 'ArrowDown') { event.preventDefault(); go(list, vertical(list, at, 1)) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); go(list, vertical(list, at, -1)) }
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
    list[Math.min(current.current, list.length - 1)].tabIndex = -1
    current.current = list.indexOf(el as HTMLAnchorElement)
    el.tabIndex = 0
    showWhenFlat(el)
  }
  const onOver = (event: PointerEvent) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>('.pm-cell')
    if (el) showWhenFlat(el)
  }
  const leave = () => {
    window.clearTimeout(showTimer.current)
    setTip(null)
    // A board that still holds keyboard focus stays flat: it must not lean back under the reader's hands.
    if (root.current?.contains(document.activeElement) && document.activeElement !== document.body) return
    touchedNow.current = false
    setTouched(false)
  }

  return (
    <div className="pm-block" ref={root} data-kind={kind} data-view={view} data-seen={seen || undefined} data-flat={view === 'flat' || touched || undefined} style={{ '--n': cells.length } as CSSProperties}
      onKeyDown={(event) => { if (event.key === 'Escape') setTip(null) }} onFocus={onFocus}
      onBlur={(event) => { window.clearTimeout(showTimer.current); setTip(null); if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { touchedNow.current = false; setTouched(false) } }}
      onPointerEnter={lay} onPointerOver={onOver} onPointerLeave={leave}>
      <div className="pm-fchips" role="group" aria-label={filterLabel}>
        <span className="pm-fl">지도에서 강조</span>
        <button type="button" className="pm-chip" aria-pressed={selected < 0} onClick={() => setSelected(-1)}>전체</button>
        {groups.map((group, j) => (
          <button key={group.name} type="button" className="pm-chip" aria-pressed={selected === j} onClick={() => setSelected(selected === j ? -1 : j)}>
            {group.name}<small>{group.count}</small>
          </button>
        ))}
        <code className="pm-cnt">{selected < 0 ? `${cells.length}문제` : `${shown} / ${cells.length}문제`}</code>
      </div>
      {/* Arrow keys only move between cells; on a chip they keep their own meaning. */}
      <div className="pm-gridbox" onKeyDown={onKeyDown}>
        <Grid cells={cells} bands={bands} dimmed={dimmed} label={gridLabel} kind={kind} solved={solved} fresh={fresh} liveNumber={liveNumber} onOpen={onOpen} />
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

type NumberedEntries = Parameters<typeof buildAlgorithmCells>[0]

type Props = {
  kind: 'algorithm' | 'ctf'
  /** The problems the list shows (algorithm map only), published ones included. */
  entries?: NumberedEntries
  /** Members' voted tier per problem number, so a cell is as bright as the list's badge. */
  stats?: Record<number, { votedTier?: number } | undefined>
  /** Cell keys the member has solved (`a<number>` or `c<id>`). Absent for visitors. */
  solved?: ReadonlySet<string>
  /** True once `solved` is the member's real record, not a placeholder. */
  solvedReady?: boolean
  /** The problem the visitor's live judge runs; its cell is marked. */
  liveNumber?: number
  /** Id of the heading the list below carries, for the "문제 목록으로" link. */
  listId?: string
  /** Folded: only the header row (title and toggle) shows. The map stays mounted so the toggle keeps focus. */
  open: boolean
  onToggle: () => void
}

const NONE: ReadonlySet<string> = new Set()
const NO_ENTRIES: NumberedEntries = []

/** Cells in order, cut into runs of the same band. */
function runsOf<T extends MapCell>(cells: T[], bandOf: (cell: T) => { key: string; label: string }): Band[] {
  const bands: Band[] = []
  cells.forEach((cell, i) => {
    const band = bandOf(cell)
    const last = bands[bands.length - 1]
    if (last && last.key === band.key) last.to = i + 1
    else bands.push({ ...band, from: i, to: i + 1 })
  })
  return bands
}

const ProblemMap = memo(function ProblemMap({ kind, entries = NO_ENTRIES, stats, solved = NONE, solvedReady = false, liveNumber, listId, open, onToggle }: Props) {
  const navigate = useNavigate()
  const navigateRef = useRef(navigate)
  useEffect(() => { navigateRef.current = navigate })
  const openCell = useCallback((event: MouseEvent) => {
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a.pm-cell')
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    void navigateRef.current(link.getAttribute('href') ?? '/')
  }, [])
  const { user } = useAuth()
  const member = Boolean(user)
  const section = useRef<HTMLElement | null>(null)
  const near = useInView(section, '400px 0px')
  const { view, forcedFlat } = useMapView(member)
  const ctf = useQuery<CtfSummary[]>({ queryKey: ['ctf', 'challenges'], queryFn: listCtfChallenges, enabled: near && open && kind === 'ctf' })
  const [tip, setTip] = useState<Tip | null>(null)
  const hideTip = useCallback((next: Tip | null) => setTip(next), [])
  useEffect(() => {
    const hide = () => setTip(null)
    window.addEventListener('scroll', hide, { passive: true })
    return () => window.removeEventListener('scroll', hide)
  }, [])
  const algorithms = useMemo(() => (kind === 'algorithm' ? buildAlgorithmCells(entries, stats) : null), [kind, entries, stats])
  const ctfFields = useMemo(() => {
    const items = ctf.data ?? []
    const present = (Object.keys(CTF_CATEGORIES) as CtfCategory[]).filter((key) => items.some((item) => item.category === key))
    return { keys: present, groups: present.map((key) => ({ name: CTF_CATEGORIES[key], count: items.filter((item) => item.category === key).length })) }
  }, [ctf.data])
  // Grouped by field, the way the chips are; within a field in the list's own order.
  const ctfCells = useMemo(() => (ctf.data ? buildCtfCells(ctf.data) : []).sort((a, b) => ctfFields.keys.indexOf(a.category) - ctfFields.keys.indexOf(b.category) || a.category.localeCompare(b.category)), [ctf.data, ctfFields])
  const algorithmGroups = useMemo(() => (algorithms
    ? algorithms.topics.map((name, t) => ({ name, count: algorithms.cells.filter((cell) => cell.topics.includes(t)).length }))
    : []), [algorithms])
  const algorithmBands = useMemo(() => runsOf(algorithms?.cells ?? [], (cell) => ({ key: String(Math.floor(cell.number / 1000)), label: `${Math.floor(cell.number / 1000) * 1000}번대` })), [algorithms])
  const ctfBands = useMemo(() => runsOf(ctfCells, (cell) => ({ key: cell.category, label: CTF_CATEGORIES[cell.category] ?? cell.category })), [ctfCells])
  const matchAlgorithm = useCallback((cell: AlgorithmCell, group: number) => cell.topics.includes(group), [])
  const matchCtf = useCallback((cell: CtfCell, group: number) => cell.category === ctfFields.keys[group], [ctfFields])
  const loaded = kind === 'algorithm' ? Boolean(algorithms && algorithms.cells.length > 0) : ctfCells.length > 0
  const empty = kind === 'ctf' && ctf.isSuccess && ctfCells.length === 0
  const fresh = useFreshSolved(kind, user ? String(user.studentId) : null, solved, member && solvedReady && loaded)
  const failed = kind === 'ctf' && ctf.isError
  const lit = loaded ? (kind === 'algorithm' ? algorithms!.cells : ctfCells).filter((cell) => solved.has(cell.key)).length : 0

  return (
    <section ref={section} id="problem-map" className={open ? 'pm' : 'pm pm--folded'} data-kind={kind} aria-labelledby="pm-title">
      <div className="pm-head">
        <h2 id="pm-title">문제 지도</h2>
        {open && listId && <a className="pm-tolist" href={`#${listId}`}>문제 목록으로</a>}
        {open && <p className="pm-legend">
          <span>쉬움</span>
          <span className="pm-sw" aria-hidden="true"><i className="pm-l0" /><i className="pm-l1" /><i className="pm-l2" /><i className="pm-l3" /><i className="pm-l4" /></span>
          <span>어려움</span>
          {member && solvedReady && <span className="pm-key"><i className="pm-done" aria-hidden="true" />푼 문제 <code>{lit}</code></span>}
          {liveNumber !== undefined && !member && <span className="pm-key"><i className="pm-live" aria-hidden="true" />위에서 채점한 {liveNumber}번</span>}
        </p>}
        {open && !forcedFlat && <ViewToggle view={view} />}
        <MapFold open={open} onToggle={onToggle} />
      </div>
      {open && <div className="pm-maps" aria-busy={near && !loaded && !failed && !empty}>
        {kind === 'algorithm' && algorithms && loaded && (
          <Block<AlgorithmCell>
            cells={algorithms.cells} bands={algorithmBands} groups={algorithmGroups} matches={matchAlgorithm} kind="a" view={view} solved={solved} fresh={fresh} liveNumber={liveNumber} onOpen={openCell}
            prefixOf={(cell) => String(cell.number)} gridLabel="알고리즘 문제 지도" filterLabel="지도 필터" setTip={hideTip}
          />
        )}
        {kind === 'ctf' && ctfCells.length > 0 && (
          <Block<CtfCell>
            cells={ctfCells} bands={ctfBands} groups={ctfFields.groups} matches={matchCtf} kind="c" view={view} solved={solved} fresh={fresh} onOpen={openCell}
            prefixOf={(cell) => CTF_CATEGORIES[cell.category]} gridLabel="CTF 문제 지도" filterLabel="지도 필터" setTip={hideTip}
          />
        )}
        {failed && <p className="pm-fail">문제 지도를 불러오지 못했습니다. 새로 고침해 주세요.</p>}
        {empty && <p className="pm-fail">아직 등록된 문제가 없습니다.</p>}
        {!loaded && !failed && !empty && <div className="pm-skeleton" aria-hidden="true" />}
      </div>}
      {open && <Tooltip tip={tip} />}
    </section>
  )
})

export default ProblemMap
