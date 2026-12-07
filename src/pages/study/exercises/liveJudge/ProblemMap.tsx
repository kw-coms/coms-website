import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type FocusEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { JudgeTierBadge } from '../JudgeTierBadge'
import { listCtfChallenges, type CtfCategory } from '../../../../services/ctfApi'
import { CTF_CATEGORIES } from '../../../ctf/ctfLabels'
import { LIVE_PROBLEM_NUMBER } from './judgeCases'
import { brightness, buildCtfCells, loadAlgorithmCells, type AlgorithmCell, type CtfCell, type MapCell } from './problemMapData'
import { useInView } from './useInView'
import './problem-map.css'

type Tip = { cell: MapCell; prefix: string; left: number; top: number }

const Grid = memo(function Grid({ cells, dimmed, label, kind }: { cells: MapCell[]; dimmed: boolean[]; label: string; kind: 'a' | 'c' }) {
  return (
    <div className="pm-grid" role="group" aria-label={label} data-kind={kind}>
      {cells.map((cell, i) => (
        <Link
          key={cell.key}
          to={cell.to}
          data-i={i}
          tabIndex={i === 0 ? 0 : -1}
          aria-label={cell.label}
          className={`pm-cell pm-l${brightness(cell.tier)}${'number' in cell && cell.number === LIVE_PROBLEM_NUMBER ? ' pm-live' : ''}${dimmed[i] ? ' pm-off' : ''}`}
        />
      ))}
    </div>
  )
})

/** Chips that dim every cell outside one group. Pressing the active chip, or "전체", clears it. */
function Block<T extends MapCell>({ title, unit, cells, groups, matches, kind, prefixOf, gridLabel, filterLabel, setTip }: {
  title: string
  unit: string
  cells: T[]
  groups: { name: string; count: number }[]
  matches: (cell: T, group: number) => boolean
  kind: 'a' | 'c'
  prefixOf: (cell: T) => string
  gridLabel: string
  filterLabel: string
  setTip: (tip: Tip | null) => void
}) {
  const [selected, setSelected] = useState(-1)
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
    const el = event.target as HTMLElement
    if (!el.classList.contains('pm-cell')) return
    const list = links()
    list[current.current].tabIndex = -1
    current.current = list.indexOf(el as HTMLAnchorElement)
    el.tabIndex = 0
    show(el)
  }
  const onOver = (event: PointerEvent) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>('.pm-cell')
    if (el) show(el)
  }

  return (
    <div className="pm-block" ref={root} data-kind={kind} onKeyDown={onKeyDown} onFocus={onFocus} onBlur={() => setTip(null)} onPointerOver={onOver} onPointerLeave={() => setTip(null)}>
      <div className="pm-mh"><h3>{title}</h3><code className="pm-cnt">{selected < 0 ? `${cells.length}${unit}` : `${shown} / ${cells.length}${unit}`}</code></div>
      <div className="pm-fchips" role="group" aria-label={filterLabel}>
        <button type="button" className="pm-chip" aria-pressed={selected < 0} onClick={() => setSelected(-1)}>전체</button>
        {groups.map((group, j) => (
          <button key={group.name} type="button" className="pm-chip" aria-pressed={selected === j} onClick={() => setSelected(selected === j ? -1 : j)}>
            {group.name}<small>{group.count}</small>
          </button>
        ))}
      </div>
      <Grid cells={cells} dimmed={dimmed} label={gridLabel} kind={kind} />
    </div>
  )
}

function Tooltip({ tip }: { tip: Tip | null }) {
  if (!tip) return <div className="pm-tip" role="tooltip" />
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

export default function ProblemMap() {
  const section = useRef<HTMLElement | null>(null)
  const near = useInView(section, '400px 0px')
  const algorithms = useQuery({ queryKey: ['home', 'problem-map'], queryFn: loadAlgorithmCells, enabled: near, staleTime: Infinity })
  const ctf = useQuery({ queryKey: ['ctf', 'challenges'], queryFn: listCtfChallenges, enabled: near })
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
  const total = algorithms.data?.cells.length

  return (
    <section ref={section} id="problem-map" className="pm" aria-labelledby="pm-title">
      <div className="pm-sh">
        <h2 id="pm-title">{total !== undefined ? <><span>{total}</span>개{ctfCells.length ? <>와 <span>{ctfCells.length}</span>개</> : ''}, 올라와 있는 문제 전부.</> : '올라와 있는 문제 전부.'}</h2>
        <p>한 칸이 한 문제입니다. 칸에 마우스를 올리거나 Tab으로 들어와 방향키로 훑어 보세요. 누르면 그 문제로 갑니다.</p>
      </div>
      <p className="pm-legend">
        <span>쉬움</span>
        <span className="pm-sw" aria-hidden="true"><i className="pm-l0" /><i className="pm-l1" /><i className="pm-l2" /><i className="pm-l3" /><i className="pm-l4" /></span>
        <span>어려움</span>
        <span className="pm-live-key" aria-hidden="true"><i />위에서 채점한 {LIVE_PROBLEM_NUMBER}번</span>
      </p>
      <div className="pm-maps" aria-busy={near && algorithms.isPending}>
        {algorithms.data && (
          <Block<AlgorithmCell>
            title="알고리즘" unit="문제" kind="a" cells={algorithms.data.cells} groups={algorithmGroups} matches={matchAlgorithm}
            prefixOf={(cell) => String(cell.number)} gridLabel="알고리즘 문제 지도" filterLabel="알고리즘 주제로 거르기" setTip={hideTip}
          />
        )}
        {ctfCells.length > 0 && (
          <Block<CtfCell>
            title="CTF" unit="문제" kind="c" cells={ctfCells} groups={ctfGroups.groups} matches={matchCtf}
            prefixOf={(cell) => CTF_CATEGORIES[cell.category]} gridLabel="CTF 문제 지도" filterLabel="CTF 분야로 거르기" setTip={hideTip}
          />
        )}
        {algorithms.isError && <p className="pm-fail">문제 지도를 불러오지 못했습니다. 새로 고침해 주세요.</p>}
        {!algorithms.data && !algorithms.isError && <div className="pm-skeleton" aria-hidden="true" />}
      </div>
      <Tooltip tip={tip} />
    </section>
  )
}
