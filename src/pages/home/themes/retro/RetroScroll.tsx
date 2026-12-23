import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { type SiteSettings } from '../../../../services/siteSettingsApi'
import { photoUrl, type AlbumSummary } from '../../../../services/albumApi'
import { useCalm } from '../../../../hooks/useCalm'
import { projectAddressLabel, projectImageHref, safeProjectLinkUrl } from '../../../../utils/appProjectUrls'
import { FOUNDED_YEAR, STATUS_LABEL, studyMap } from '../../kit/summaries'
import { Count } from '../../kit/Count'
import JudgeStill from '../../kit/JudgeStill'
import { JUDGE_EVENT } from '../../kit/JudgePanel'
import { CASE_SIZES } from '../../../study/exercises/liveJudge/judgeCases'
import { useHomeData, useRecruit, shortDate } from '../../kit/useHomeData'
import { usePhone } from '../../../../hooks/usePhone'
import { useNear, useStageRoom, useWide } from '../../kit/useScroll'
import Shelf from '../../kit/Shelf'
import { studyPanes } from '../../kit/studyPanes'
import RoomNowCard from '../../RoomNowCard'
import { Px, Wordmark } from './pixel'
import { ART } from './pixelData'

// The scroll home of the retro theme: one 1990s desktop that stays on screen. Icons sit on the wallpaper, windows open on it
// (click an icon, or scroll: the page is a pinned stage and scrolling is a guided tour that opens the windows one after another).
// Windows can be moved, focused, minimised to the taskbar and closed. Every window is always in the page, in reading order; a window
// that is closed is only invisible, and moving focus into it opens it. Under reduced motion / lite, and on a phone, the same
// windows are a plain readable column with no pinning. Every window shows real data; JUDGE.EXE really judges.

const RetroJudge = lazy(() => import('../../kit/JudgePanel'))

type Props = {
  member: boolean
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
}

type Id = 'rs-sys' | 'rs-welcome' | 'rs-now' | 'rs-club' | 'rs-apps' | 'rs-try' | 'rs-learn' | 'rs-join' | 'rs-hist' | 'rs-photos' | 'rs-msg'
type WinState = { open: boolean; min: boolean; z: number; dx: number; dy: number }
/** The judge and the optional data windows are never part of the tour: they open only when the visitor opens them (at >= MANUAL_AT). */
const MANUAL_AT = 99

/** Where each window sits on the desktop (fractions of the free area) and the tour step at which scrolling opens it. */
const WINS: { id: Id; at: number; x: number; y: number; w: number; icon: keyof typeof ART; label: string; file: string }[] = [
  { id: 'rs-sys', at: 0, x: 0.62, y: 0.55, w: 0.36, icon: 'term', label: '시스템', file: 'SYSTEM.LOG' },
  { id: 'rs-welcome', at: 0, x: 0.02, y: 0.2, w: 0.54, icon: 'doc', label: '환영', file: 'WELCOME.TXT' },
  { id: 'rs-now', at: 1, x: 0.05, y: 0.06, w: 0.6, icon: 'doc', label: '지금', file: 'README.TXT' },
  { id: 'rs-club', at: 2, x: 0.2, y: 0.12, w: 0.7, icon: 'folder', label: '활동', file: 'ACTIVITY' },
  { id: 'rs-apps', at: 3, x: 0.12, y: 0.08, w: 0.68, icon: 'app', label: '부원 앱', file: 'C:\\COMS\\APPS' },
  { id: 'rs-try', at: 99, x: 0.08, y: 0.03, w: 0.84, icon: 'term', label: '채점기', file: 'JUDGE.EXE' },
  { id: 'rs-learn', at: 4, x: 0.27, y: 0.1, w: 0.62, icon: 'book', label: '스터디', file: 'STUDY.HLP' },
  { id: 'rs-join', at: 5, x: 0.34, y: 0.22, w: 0.52, icon: 'app', label: '가입', file: 'SETUP.EXE' },
  { id: 'rs-hist', at: 99, x: 0.56, y: 0.3, w: 0.4, icon: 'doc', label: '연혁', file: 'HISTORY.TXT' },
  { id: 'rs-photos', at: 99, x: 0.57, y: 0.12, w: 0.41, icon: 'folder', label: '사진', file: 'PHOTOS' },
  { id: 'rs-msg', at: 99, x: 0.6, y: 0.3, w: 0.34, icon: 'doc', label: '공지', file: 'NOTICE.TXT' },
]
const STEPS = 6
const ICONS: Id[] = ['rs-now', 'rs-club', 'rs-apps', 'rs-try', 'rs-learn', 'rs-join']
const win = (id: Id) => WINS.find((w) => w.id === id)!

const START_LINKS: [string, string][] = [['지원하기', '/recruit'], ['활동', '/activities'], ['부원 앱', '/apps'], ['스터디', '/study'], ['알고리즘 문제', '/study/algorithms'], ['CTF', '/study/ctf'], ['공지', '/notices'], ['앨범', '/albums']]
const TILE_COLORS = ['#2c63b8', '#b04a3a', '#2f7d4f', '#7a4aa8', '#b8860b', '#1f7f86']
const tileColor = (key: string) => TILE_COLORS[[...key].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % TILE_COLORS.length]

/** The state of the windows at tour step `step`: opened in order, the last one focused, the ones three steps back minimised to the taskbar. */
function tourState(step: number, prev?: Record<Id, WinState>): Record<Id, WinState> {
  const out = {} as Record<Id, WinState>
  WINS.forEach((w, i) => {
    if (w.at >= MANUAL_AT) {
      out[w.id] = prev?.[w.id] ?? { open: false, min: false, z: 20, dx: 0, dy: 0 }
      return
    }
    const open = step >= w.at
    out[w.id] = { open, min: open && step - w.at >= 3, z: 10 + i + (w.at === step ? 30 : 0), dx: prev?.[w.id].dx ?? 0, dy: prev?.[w.id].dy ?? 0 }
  })
  return out
}

/** One window: title bar (heading, file name, link to the full page, minimise, close), body, status bar. Moves by its title bar (mouse). */
function Win({ id, title, plain, more, moreLabel, state, focus, desk, full, status, className = '', children, onRaise, onMin, onClose, onMove }: {
  id: Id; title: string; plain?: boolean; more?: string; moreLabel?: string; state: WinState; focus: boolean; desk: boolean; full: boolean; status: ReactNode
  className?: string; children: ReactNode; onRaise: () => void; onMin: () => void; onClose: () => void; onMove: (dx: number, dy: number) => void
}) {
  const w = win(id)
  const el = useRef<HTMLElement | null>(null)
  const grab = useRef<{ x: number; y: number; dx: number; dy: number; left: number; top: number } | null>(null)
  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!desk || !el.current || event.pointerType !== 'mouse' || event.button !== 0 || (event.target as Element).closest('a, button')) return
    const box = el.current.getBoundingClientRect()
    grab.current = { x: event.clientX, y: event.clientY, dx: state.dx, dy: state.dy, left: box.left - state.dx, top: box.top - state.dy }
    event.currentTarget.setPointerCapture(event.pointerId)
    el.current.dataset.drag = ''
  }
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = grab.current
    if (!g || !el.current) return
    const box = el.current.getBoundingClientRect()
    const dx = Math.min(window.innerWidth - 60 - g.left, Math.max(60 - box.width - g.left, g.dx + event.clientX - g.x))
    const dy = Math.min(window.innerHeight - 100 - g.top, Math.max(44 - g.top, g.dy + event.clientY - g.y))
    onMove(Math.round(dx), Math.round(dy))
  }
  const up = () => { grab.current = null; delete el.current?.dataset.drag }
  return (
    <section
      ref={el} id={id} aria-labelledby={`${id}-h`} className={`rs-win ${className}`}
      data-state={desk ? (state.open ? (state.min ? 'min' : 'open') : 'closed') : state.min ? 'rolled' : 'open'}
      data-focus={focus || undefined}
      data-full={full || undefined}
      style={{ '--x': w.x, '--y': w.y, '--w': w.w, '--dx': `${state.dx}px`, '--dy': `${state.dy}px`, zIndex: desk ? state.z : undefined } as CSSProperties}
      onPointerDownCapture={desk ? onRaise : undefined}
      onFocusCapture={desk ? onRaise : undefined}
    >
      <div className="rs-win__bar" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={desk ? onMin : undefined}>
        <Px className="rs-win__icon" art={ART[w.icon]} />
        {plain ? <p className="rs-win__name" id={`${id}-h`}>{title}</p> : <h2 id={`${id}-h`} tabIndex={-1}>{title}</h2>}
        <span className="rs-win__file" aria-hidden="true">{w.file}</span>
        <span className="rs-win__ctl">
          {more && <Link className="rs-ctl" to={more} aria-label={moreLabel ?? `${title} 전체 보기`} title={moreLabel ?? '전체 보기'}>?</Link>}
          <button type="button" className="rs-ctl" aria-label={desk ? `${title} 창을 작업표시줄로 내리기` : `${title} 창 ${state.min ? '펼치기' : '접기'}`} aria-expanded={desk ? undefined : !state.min} aria-controls={desk ? undefined : `${id}-body`} onClick={onMin}>{!desk && state.min ? '▭' : '_'}</button>
          {(desk || full) && <button type="button" className="rs-ctl" aria-label={`${title} 창 닫기`} onClick={onClose}>×</button>}
        </span>
      </div>
      <div className="rs-win__body" id={`${id}-body`} hidden={!desk && state.min}>{children}</div>
      <div className="rs-win__status" hidden={!desk && state.min}>{status}</div>
    </section>
  )
}

const Cell = ({ children }: { children: ReactNode }) => <span className="rs-cell">{children}</span>

export default function RetroScroll({ member, settings, activity, recentActivity }: Props) {
  const { recruit, periodIsDefault, cohortState } = useRecruit(settings)
  const calm = useCalm()
  const wide = useWide()
  const phone = usePhone()
  const desk = useStageRoom() && !calm
  const root = useRef<HTMLElement | null>(null)
  const track = useRef<HTMLDivElement | null>(null)
  const tryRef = useRef<HTMLDivElement | null>(null)
  const nearJudge = useNear(tryRef, '700px 0px')
  const [menu, setMenu] = useState(false)
  const [step, setStep] = useState(0)
  const [ws, setWs] = useState(() => tourState(0))
  const [focus, setFocus] = useState<Id>('rs-welcome')
  const [judgeLoaded, setJudgeLoaded] = useState(false)
  const [full, setFull] = useState<Id | null>(null)
  const top = useRef(60)
  const focusRef = useRef<Id>('rs-welcome')
  const { blocks, ctf, projects, timeline, rollGo, latestNotice, covers, summary, allProjects, ctfList, tracks, problemCount } = useHomeData()
  const [pick, setPick] = useState<number | null>(null)
  const [topicId, setTopicId] = useState<string | null>(null)
  const appRows = allProjects.slice(0, desk ? 9 : wide ? 12 : 6)
  // On a phone a window with nothing to show is not drawn, and not on the desktop icons or the taskbar either (once its data has arrived).
  // While it loads, the window holds its space so nothing above the reader moves.
  const hideClub = phone && summary.total === 0 && !timeline.isPending
  const hideApps = phone && allProjects.length === 0 && !projects.isPending
  const hidden = new Set<Id>([...(hideClub ? ['rs-club' as const] : []), ...(hideApps ? ['rs-apps' as const] : [])])
  const panes = studyPanes(tracks)
  const picked = appRows.find((a) => a.id === pick) ?? appRows[0]
  const liveRows = summary.rows.filter((row) => row.status === 'live')
  const year = new Date().getFullYear()

  const liveNow = liveRows[0]
  const nowItem = liveNow
    ? { title: liveNow.title, tag: STATUS_LABEL.live, meta: [liveNow.kind, liveNow.when].filter(Boolean).join(' · '), to: '/activities' }
    : activity ? { title: activity.title, tag: activity.live ? STATUS_LABEL.live : activity.days === 0 ? '오늘' : `D-${activity.days}`, meta: summary.term, to: '/activities#act-upcoming' } : null
  const featuredWork = [...allProjects].sort((a, b) => (b.images?.length ? 1 : 0) - (a.images?.length ? 1 : 0) || (Number(b.viewCount) || 0) - (Number(a.viewCount) || 0))[0]
  const featuredImage = projectImageHref(featuredWork?.images?.[0]?.url)
  const smap = studyMap()
  const trackById = new Map(tracks.map((t) => [t.id, t]))
  const topic = trackById.get(topicId ?? '') ?? tracks[0]
  const before = smap.edges.filter((e) => e.to === topic?.id && trackById.has(e.from))
  const after = smap.edges.filter((e) => e.from === topic?.id && trackById.has(e.to))
  const noticeLine = latestNotice ? { text: latestNotice.title, date: shortDate(latestNotice.createdAt), to: `/notices/${encodeURIComponent(latestNotice.id)}` } : null
  const recentLine = !nowItem && recentActivity ? { text: recentActivity.title, date: shortDate(recentActivity.date) } : null

  const figures: { key: string; value: number | null; label: string; to: string }[] = [
    { key: 'problems', value: problemCount, label: '알고리즘 문제', to: '/study/algorithms' },
    ...(ctfList.length ? [{ key: 'ctf', value: ctfList.length, label: 'CTF 문제', to: '/study/ctf' }] : ctf.isPending ? [{ key: 'ctf', value: null, label: 'CTF 문제', to: '/study/ctf' }] : []),
    { key: 'tracks', value: tracks.length, label: '스터디 트랙', to: '/study' },
    ...(allProjects.length ? [{ key: 'apps', value: allProjects.length, label: '부원 앱', to: '/apps' }] : projects.isPending ? [{ key: 'apps', value: null, label: '부원 앱', to: '/apps' }] : []),
  ]
  const facts: [string, string][] = ([
    ...(periodIsDefault ? [] : [['모집 기간', settings.recruitmentPeriod]]),
    ['회비', settings.recruitFee],
    ['동아리방', settings.recruitRoom],
  ] as [string, string][]).filter(([, value]) => value?.trim())
  const contacts = (settings.contactLinks ?? []).filter((link) => link?.label && /^(https?:|mailto:)/.test(link.href))


  // Optional data windows exist only when the block has data: no icon, window, task or space otherwise.
  const { cohorts, records, hackathon, albums, notices: noticeRows, sponsors } = blocks
  const hasHistory = Boolean(cohorts || records || hackathon)
  const icons = [...ICONS, ...(hasHistory ? ['rs-hist' as const] : []), ...(albums ? ['rs-photos' as const] : []), ...(noticeRows ? ['rs-msg' as const] : [])].filter((id) => !hidden.has(id)).map(win)
  const historyTo = cohorts?.to ?? records?.to ?? hackathon?.to ?? '/about'

  const shown = (id: Id) => !desk || (ws[id].open && !ws[id].min)
  const on = (id: Id) => desk && shown(id)

  // Scrolling is the tour: the pinned stage reports its progress and the window set follows the step.
  useEffect(() => {
    const el = root.current
    const tr = track.current
    if (!desk || !el || !tr) return
    let frame = 0
    const measure = () => {
      frame = 0
      const r = tr.getBoundingClientRect()
      const range = r.height - window.innerHeight
      const p = range > 0 ? Math.min(1, Math.max(0, -r.top / range)) : 0
      el.style.setProperty('--fs-p', p.toFixed(3))
      el.style.setProperty('--op', Math.min(1, p * 4).toFixed(3))
      setStep(Math.min(STEPS - 1, Math.floor(p * STEPS)))
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => { window.removeEventListener('scroll', schedule); window.removeEventListener('resize', schedule); if (frame) cancelAnimationFrame(frame) }
  }, [desk])

  useEffect(() => {
    if (!desk) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWs((prev) => tourState(step, prev))
    const lead = [...WINS].reverse().find((w) => w.at === step)!.id
    focusRef.current = lead
    setFocus(lead)
  }, [desk, step])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (desk && ws['rs-try'].open && !ws['rs-try'].min) setJudgeLoaded(true)
  }, [desk, ws])

  // The judge's run is real work: the page shows it (disk LED, hourglass) while it lasts.
  useEffect(() => {
    const el = root.current
    if (!el) return
    const onJudge = (event: Event) => {
      const stage = (event as CustomEvent).detail?.stage
      if (stage === 'start') el.dataset.judge = 'run'
      else if (stage === 'verdict') el.dataset.judge = (event as CustomEvent).detail.verdict?.kind === 'ac' ? 'ac' : 'bad'
    }
    window.addEventListener(JUDGE_EVENT, onJudge)
    return () => window.removeEventListener(JUDGE_EVENT, onJudge)
  }, [])

  useEffect(() => {
    if (!menu) return
    const close = (event: Event) => { if (!(event.target as Element).closest?.('.rs-start, .rs-startmenu')) setMenu(false) }
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', key) }
  }, [menu])

  useEffect(() => {
    if (!full) return
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [full])

  const raise = useCallback((id: Id) => {
    if (focusRef.current === id && ws[id].open && !ws[id].min) return
    focusRef.current = id
    top.current += 1
    const z = top.current
    setFocus(id)
    setWs((prev) => ({ ...prev, [id]: { ...prev[id], open: true, min: false, z } }))
  }, [ws])
  const patch = (id: Id, change: Partial<WinState>) => setWs((prev) => ({ ...prev, [id]: { ...prev[id], ...change } }))
  const openWin = (id: Id) => {
    if (desk) raise(id)
    else if (!wide) {
      patch(id, { min: false })
      setFull(id)
    } else {
      patch(id, { min: false })
      document.getElementById(id)?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
    }
    requestAnimationFrame(() => document.getElementById(`${id}-h`)?.focus({ preventScroll: true }))
  }
  const minimise = (id: Id) => (desk ? (ws[id].min ? raise(id) : patch(id, { min: true })) : patch(id, { min: !ws[id].min }))
  const close = (id: Id) => {
    if (full === id) setFull(null)
    else patch(id, { open: false })
    ;(document.querySelector(`[data-icon="${id}"]`) as HTMLElement | null)?.focus()
  }
  const onTask = (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    openWin(event.currentTarget.dataset.task as Id)
  }
  const task = (id: Id) => (ws[id].min || focus !== id ? raise(id) : patch(id, { min: true }))

  const onPointerMove = (event: React.PointerEvent) => {
    if (!desk || !root.current) return
    root.current.style.setProperty('--lx', ((event.clientX / window.innerWidth - 0.5) * 2).toFixed(2))
    root.current.style.setProperty('--ly', ((event.clientY / window.innerHeight - 0.4) * 2).toFixed(2))
  }
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'Escape' || menu) return
    if (full) return close(full)
    if (!desk) return
    const id = (event.target as Element).closest?.('.rs-win')?.id as Id | undefined
    if (id) close(id)
  }
  const w = (id: Id) => ({ state: ws[id], focus: desk && focus === id && shown(id), desk, full: full === id, onRaise: () => raise(id), onMin: () => minimise(id), onClose: () => close(id), onMove: (dx: number, dy: number) => patch(id, { dx, dy }) })

  const post: [string, ReactNode][] = [
    ['FOUNDED', `${FOUNDED_YEAR} · ${year - FOUNDED_YEAR}주년`],
    ['TERM', settings.semesterLabel || summary.term || '—'],
    ['RECRUIT', cohortState],
    ...(allProjects.length ? [['MEMBER APPS', `${allProjects.length}개`] as [string, ReactNode]] : []),
    ...(sponsors ? [['SPONSORS', <Link key="sp" to={sponsors.to}>{sponsors.count <= 3 ? sponsors.sponsors.map((row) => row.name).join(' · ') : `${sponsors.sponsors[0].name} 외 ${sponsors.count - 1}곳`}</Link>] as [string, ReactNode]] : []),
    ['ALGORITHMS', `${problemCount.toLocaleString('ko-KR')}문제`],
    ['STUDY TRACKS', `${tracks.length}개`],
  ]

  return (
    <main className="rs-scroll theme-home" ref={root} data-mode={desk ? 'desk' : 'flow'} data-full={full ? '' : undefined} data-motion={desk ? 'on' : undefined} onPointerMove={onPointerMove} onKeyDown={onKeyDown}>
      <div className="rs-wall" aria-hidden="true"><i /><i /><i /><b /></div>
      <div className="rs-crt" aria-hidden="true" />
      <div className="rs-track" ref={track}>
        <div className="rs-stage">
          <p className="rs-mark" aria-hidden="true"><Wordmark /></p>

          <Win id="rs-welcome" title={settings.homeHeroTitle || 'COM’s'} plain className="rs-welcome" {...w('rs-welcome')}
            status={<><Cell>{cohortState}</Cell>{settings.recruitRoom && <Cell>{settings.recruitRoom}</Cell>}</>}>
            <p className="rs-welcome__label">{settings.homeHeroTitle} / {settings.semesterLabel}</p>
            <h1>{String(settings.homeHeroCopy ?? '').split('\n').map((line, i, all) => <span key={i} className="rs-hline">{line}{i < all.length - 1 ? '\n' : ''}</span>)}</h1>
            <div className="rs-actions">
              <Link className="rs-btn rs-btn--go" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
              <Link className="rs-btn" to="/activities">활동 둘러보기</Link>
            </div>
          </Win>

          <nav className="rs-icons" aria-label="바탕화면 바로가기">
            {icons.map(({ id, icon, label }, i) => (
              <a key={id} href={`#${id}`} data-icon={id} data-on={desk && shown(id) ? '' : undefined} style={{ '--i': i } as CSSProperties} onClick={(event) => { event.preventDefault(); openWin(id) }}>
                <Px art={ART[icon]} /><span>{label}</span>
              </a>
            ))}
          </nav>

          <Win id="rs-sys" title="시스템 점검" className="rs-sys" {...w('rs-sys')} status={<><Cell>COM’s BIOS</Cell><Cell>{FOUNDED_YEAR}–{year}</Cell></>}>
            <div className="rs-post" aria-label="시스템 점검 기록">
              <p className="rs-post__head">COM’s BIOS (C) {FOUNDED_YEAR}–{year}</p>
              <p className="rs-post__mem">MEMORY TEST <Count to={FOUNDED_YEAR} run={on('rs-sys')} prefix="rs" />K OK</p>
              {post.map(([k, v], i) => <p key={k} className="rs-post__line" style={{ '--i': i } as CSSProperties}><span>{k}</span><i aria-hidden="true" /><b>{v}</b></p>)}
              <p className="rs-post__boot">Starting COM’s<span aria-hidden="true" className="rs-post__cursor" /></p>
            </div>
          </Win>

        <Win id="rs-now" title="지금" more="/activities" moreLabel="활동 전체 보기" {...w('rs-now')}
          status={<><Cell>{nowItem ? '진행 중인 활동 1' : '활동 없음'}</Cell><Cell>{featuredWork ? `부원 작품 ${allProjects.length}` : '부원 작품 없음'}</Cell><Cell>{cohortState}</Cell></>}>
          {member && <RoomNowCard />}
          <div className="rs-now">
            {nowItem && (
              <Link className="rs-note" to={nowItem.to}>
                <span className="rs-tag">{nowItem.tag}</span>
                <span className="rs-note__k">지금 하는 일</span>
                <strong>{nowItem.title}</strong>
                {nowItem.meta && <small>{nowItem.meta}</small>}
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            )}
            {featuredWork && (
              <Link className="rs-note rs-note--work" to={`/apps/${featuredWork.id}`}>
                {featuredImage && <img src={featuredImage} alt="" loading="lazy" decoding="async" width={640} height={400} />}
                <span className="rs-note__k">부원 작품{featuredWork.madeBy ? ` · ${featuredWork.madeBy}` : ''}</span>
                <strong>{featuredWork.title}</strong>
                {featuredWork.description && <small>{featuredWork.description}</small>}
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            )}
            <Link className="rs-note rs-note--recruit" to="/recruit">
              <span className="rs-note__k">모집</span>
              <strong>{recruit.label}</strong>
              <small>{[settings.recruitCohort, periodIsDefault ? '' : settings.recruitmentPeriod].filter(Boolean).join(' · ')}</small>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
          {(noticeLine || recentLine) && (
            <p className="rs-ticker">
              <span>{noticeLine ? '최근 공지' : '최근 활동'}</span>
              {noticeLine ? <Link to={noticeLine.to}>{noticeLine.text}</Link> : <b>{recentLine?.text}</b>}
              <time>{noticeLine?.date || recentLine?.date}</time>
            </p>
          )}
          <ul className="rs-figures" aria-label="COM’s에서 할 수 있는 것">
            {figures.map((f) => (
              <li key={f.key} data-pending={f.value === null ? '' : undefined} aria-hidden={f.value === null ? true : undefined}>
                <Link to={f.to} tabIndex={f.value === null ? -1 : undefined}>
                  <b>{f.value === null ? '00' : <Count to={f.value} run={on('rs-now')} wait={!rollGo} prefix="rs" />}</b>
                  <span>{f.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Win>

        {!hideClub && (
        <Win id="rs-club" title="활동" more="/activities" moreLabel="활동 전체 보기" {...w('rs-club')}
          status={<><Cell>{summary.total}개 개체</Cell><Cell>진행 중 {summary.live}</Cell><Cell>예정 {summary.planned}</Cell><Cell>마침 {summary.done}</Cell></>}>
          {summary.total === 0 && phone && timeline.isPending ? <div className="rs-hold" aria-hidden="true" /> : summary.total === 0 ? (
            <p className="rs-empty">공개된 활동 기록이 올라오면 이곳에 나타납니다.</p>
          ) : (
            <div className="rs-explorer">
              <ul className="rs-tree" aria-label="분류">
                <li><Px art={ART.folder} /><span>{summary.term || '활동'}</span><b><Count to={summary.total} run={on('rs-club')} prefix="rs" /></b></li>
                <li data-s="live"><span>{STATUS_LABEL.live}</span><b><Count to={summary.live} run={on('rs-club')} prefix="rs" /></b></li>
                <li data-s="planned"><span>{STATUS_LABEL.planned}</span><b><Count to={summary.planned} run={on('rs-club')} prefix="rs" /></b></li>
                <li data-s="done"><span>{STATUS_LABEL.done}</span><b><Count to={summary.done} run={on('rs-club')} prefix="rs" /></b></li>
              </ul>
              <div className="rs-files">
                <p className="rs-files__head" aria-hidden="true"><span>이름</span><span>종류</span><span>상태</span><span>날짜</span></p>
                <ol aria-label="이번 학기 활동">
                  {summary.rows.slice(0, phone ? 5 : 8).map((row, i) => (
                    <li key={row.id} data-s={row.status} style={{ '--i': i } as CSSProperties}>
                      <Link to="/activities">
                        <Px art={ART[row.status === 'done' ? 'doc' : 'folder']} />
                        <strong>{row.title}</strong>
                        <span className="rs-files__kind">{row.kind}</span>
                        <span className="rs-state">{STATUS_LABEL[row.status]}</span>
                        <small>{row.when}</small>
                      </Link>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          )}
          {covers.length > 0 && (
            <ul className="rs-photos" aria-label="공개 앨범">
              {covers.slice(0, 4).map((album: AlbumSummary) => (
                <li key={album.id}>
                  <Link to={`/albums/${album.id}`}>
                    <img src={photoUrl(album.coverPhotoId as number, 'thumb')} alt="" loading="lazy" decoding="async" width={480} height={360} />
                    <span>{album.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Win>
        )}

        {!hideApps && (
        <Win id="rs-apps" title="부원 앱" more="/apps" moreLabel="부원 앱 전체 보기" {...w('rs-apps')}
          status={<><Cell>{allProjects.length}개 프로그램</Cell>{picked && <Cell>{picked.title}</Cell>}</>}>
          {appRows.length === 0 && phone && projects.isPending ? <div className="rs-hold" aria-hidden="true" /> : appRows.length === 0 ? (
            <p className="rs-empty">공개된 부원 앱이 올라오면 이곳에 아이콘으로 나타납니다.</p>
          ) : (
            <div className="rs-apps">
              <ul className="rs-grid" aria-label="부원 앱">
                {appRows.map((row, i) => (
                  <li key={row.id} style={{ '--i': i } as CSSProperties}>
                    <Link to={`/apps/${row.id}`} data-on={picked?.id === row.id || undefined} onFocus={() => setPick(row.id)} onPointerEnter={() => setPick(row.id)}>
                      <span className="rs-tile" style={{ '--c': tileColor(row.title) } as CSSProperties} aria-hidden="true">{[...row.title][0]}</span>
                      <span className="rs-grid__name">{row.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {picked && (
                <aside className="rs-props" aria-label="선택한 앱 정보">
                  <p className="rs-props__k">{picked.eyebrow || picked.categoryName || picked.category || '프로젝트'}</p>
                  <h3>{picked.title}</h3>
                  {picked.description && <p>{picked.description}</p>}
                  <dl>
                    {picked.madeBy && <div><dt>만든 이</dt><dd>{picked.madeBy}</dd></div>}
                    {picked.categoryName && <div><dt>분야</dt><dd>{picked.categoryName}</dd></div>}
                  </dl>
                  <div className="rs-actions">
                    <Link className="rs-btn rs-btn--go" to={`/apps/${picked.id}`}>자세히</Link>
                    {safeProjectLinkUrl(picked.linkUrl) && <a className="rs-btn" href={safeProjectLinkUrl(picked.linkUrl)!} target="_blank" rel="noreferrer noopener">{projectAddressLabel(picked.linkUrl, picked.displayUrl)}<ArrowUpRight size={14} aria-hidden="true" /></a>}
                  </div>
                </aside>
              )}
            </div>
          )}
          {allProjects.length > appRows.length && <p className="rs-more"><Link to="/apps">부원 앱 {allProjects.length}개 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>}
        </Win>
        )}

        <Win id="rs-try" title="직접 풀어 보기" more="/study/algorithms" moreLabel="알고리즘 문제 전체 보기" className="rs-judgewin" {...w('rs-try')}
          status={<><Cell>테스트 케이스 {CASE_SIZES.length}개</Cell><Cell>최대 N={Math.max(...CASE_SIZES).toLocaleString('ko-KR')}</Cell><Cell>케이스당 1,000 ms</Cell></>}>
          <p className="rs-lede">코드를 고치고 제출하면 이 브라우저 안에서 채점합니다. 서버를 거치지 않고, 격리된 실행기가 케이스마다 새로 돌아갑니다. <Link className="rs-link" to="/study/algorithms">알고리즘 문제 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
          <div className="rs-try__panel" ref={tryRef}>
            {wide && (desk ? judgeLoaded : nearJudge) ? (
              <Suspense fallback={<JudgeStill compact={false} prefix="rs" />}><RetroJudge auto={false} prefix="rs" /></Suspense>
            ) : (
              <JudgeStill compact={!wide} prefix="rs" />
            )}
          </div>
        </Win>

        <Win id="rs-learn" title="배울 것" more="/study" moreLabel="스터디 전체 보기" {...w('rs-learn')}
          status={<><Cell>트랙 {tracks.length}개</Cell><Cell>단원 {tracks.reduce((n, t) => n + t.chapters, 0)}개</Cell><Cell>권장 순서 {smap.edges.length}</Cell></>}>
          {phone ? (
            <>
              <Shelf className="rs-shelf" label="분야별 스터디 트랙" calm={calm} panes={panes.map((p) => ({
                key: p.id,
                label: p.title,
                node: (
                  <div className="rs-pane">
                    <p className="rs-pane__bar"><Px art={ART.folder} /><span>C:\STUDY\{p.title}</span><b>{p.total}</b></p>
                    <ul aria-label={`${p.title} 트랙`}>
                      {p.shown.map((t) => (
                        <li key={t.id}>
                          <Link to={`/study/${t.id}`}>
                            <Px art={ART.doc} />
                            <strong>{t.title}</strong>
                            <small>{t.chapters}단원</small>
                            {t.after.length > 0 && <span className="rs-sr">, 먼저 {t.after.join(', ')}</span>}
                          </Link>
                        </li>
                      ))}
                    </ul>
                    <p className="rs-more"><Link to="/study">{p.title} {p.total}개 모두 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
                  </div>
                ),
              }))} hint={({ index, count, labels, go }) => (
                <div className="rs-pager">
                  <button type="button" className="rs-btn" onClick={() => go(index - 1)} disabled={index === 0} aria-label="이전 폴더">◀</button>
                  <span aria-hidden="true">{index + 1} / {count} · {labels[index]}</span>
                  <button type="button" className="rs-btn" onClick={() => go(index + 1)} disabled={index === count - 1} aria-label="다음 폴더">▶</button>
                </div>
              )} />
              <p className="rs-more"><Link to="/study/algorithms">알고리즘 문제 {problemCount.toLocaleString('ko-KR')}개 풀어 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
            </>
          ) : (
          <div className="rs-help">
            <div className="rs-help__tree">
              <p className="rs-help__k">목차</p>
              <ul aria-label="스터디 트랙">
                {smap.groups.map((g) => (
                  <li key={g.id} className="rs-group">
                    <p><Px art={ART.folder} /><span>{g.title}</span></p>
                    <ul>
                      {g.courses.map((id) => {
                        const t = trackById.get(id)
                        if (!t) return null
                        return (
                          <li key={id}>
                            <button type="button" aria-pressed={topic?.id === id} onClick={() => setTopicId(id)}>
                              <Px art={ART.doc} />
                              <strong>{t.title}</strong>
                              <small>{t.chapters}단원</small>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
            <article className="rs-help__page" aria-live="polite">
              {topic ? (
                <>
                  <p className="rs-help__k">{topic.title}</p>
                  <p className="rs-help__lead">{topic.chapters}개 단원으로 이루어진 스터디 트랙입니다.</p>
                  {before.length > 0 && (
                    <>
                      <h3>먼저 보면 좋은 것</h3>
                      <ul className="rs-order">
                        {before.map((e) => <li key={e.from} data-cross={e.cross || undefined}><Link to={`/study/${e.from}`}>{trackById.get(e.from)?.title}</Link><small>{e.why}</small></li>)}
                      </ul>
                    </>
                  )}
                  {after.length > 0 && (
                    <>
                      <h3>이어서 보면 좋은 것</h3>
                      <ul className="rs-order">
                        {after.map((e) => <li key={e.to} data-cross={e.cross || undefined}><Link to={`/study/${e.to}`}>{trackById.get(e.to)?.title}</Link><small>{e.why}</small></li>)}
                      </ul>
                    </>
                  )}
                  <div className="rs-actions">
                    <Link className="rs-btn rs-btn--go" to={`/study/${topic.id}`}>{topic.title} 시작하기<ArrowRight size={16} aria-hidden="true" /></Link>
                  </div>
                </>
              ) : (
                <p className="rs-empty">왼쪽 목차에서 트랙을 고르면 이곳에 설명이 나타납니다.</p>
              )}
              <p className="rs-more"><Link to="/study/algorithms">알고리즘 문제 {problemCount.toLocaleString('ko-KR')}개 풀어 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
            </article>
          </div>
          )}
        </Win>

        {hasHistory && (
          <Win id="rs-hist" title="연혁" more={historyTo} moreLabel="연혁 더 보기" className="rs-hist" {...w('rs-hist')}
            status={<><Cell>{cohorts ? `${cohorts.generations}개 기수` : '기수 정보 없음'}</Cell>{records && <Cell>수상 {records.total}건</Cell>}</>}>
            <p className="rs-hist__head">COM’S HISTORY.TXT</p>
            <dl className="rs-hist__list">
              {cohorts && (
                <>
                  <div><dt>창립</dt><dd>{cohorts.founded}년 · {year - cohorts.founded}주년</dd></div>
                  <div><dt>기수</dt><dd><Link to={cohorts.to}>{cohorts.oldest}기 – {cohorts.newest}기 · {cohorts.generations}개 기수</Link></dd></div>
                  <div><dt>부원</dt><dd>{cohorts.members.toLocaleString('ko-KR')}명</dd></div>
                </>
              )}
              {hackathon && <div><dt>해커톤</dt><dd><Link to={hackathon.to}>{hackathon.title}</Link>{hackathon.state && <em>{hackathon.state}</em>}</dd></div>}
              {records && (
                <div>
                  <dt>수상 기록</dt>
                  <dd>
                    <Link to={records.to}>{records.total}건</Link>
                    <ul className="rs-hist__records">
                      {records.latest.map((row) => <li key={row.id}><span>{row.date}</span>{row.title}{row.kind && <em>{row.kind}</em>}</li>)}
                    </ul>
                  </dd>
                </div>
              )}
            </dl>
          </Win>
        )}

        {albums && (
          <Win id="rs-photos" title="사진" more="/albums" moreLabel="사진첩 전체 보기" className="rs-photos" {...w('rs-photos')}
            status={<><Cell>사진 {albums.photoTotal.toLocaleString('ko-KR')}장</Cell><Cell>앨범 {albums.photos.length}개</Cell></>}>
            <ul className="rs-photos__grid">
              {albums.photos.map((photo) => (
                <li key={photo.photoId}>
                  <Link to={photo.to}><img src={photoUrl(photo.photoId, 'thumb')} alt="" loading="lazy" decoding="async" /><span>{photo.title}</span></Link>
                </li>
              ))}
            </ul>
          </Win>
        )}

        {noticeRows && (
          <Win id="rs-msg" title="공지" more="/notices" moreLabel="공지 전체 보기" className="rs-msg" {...w('rs-msg')}
            status={<Cell>공지 {noticeRows.length}건</Cell>}>
            <ul className="rs-msg__list">
              {noticeRows.map((row) => (
                <li key={row.id}><Link to={row.to}><strong>{row.title}</strong>{row.date && <small>{shortDate(row.date)}</small>}</Link></li>
              ))}
            </ul>
          </Win>
        )}

        <Win id="rs-join" title="함께하려면" more="/recruit-notice" moreLabel="모집 공지 보기" className="rs-setup" {...w('rs-join')}
          status={<><Cell>{cohortState}</Cell>{settings.recruitRoom && <Cell>{settings.recruitRoom}</Cell>}</>}>
          <div className="rs-wizard">
            <div className="rs-wizard__art" aria-hidden="true"><Wordmark /><span>{FOUNDED_YEAR}</span></div>
            <div className="rs-wizard__main">
              <p className="rs-wizard__k">COM’s 설치 마법사</p>
              <p className="rs-wizard__state">{cohortState}</p>
              {(facts.length > 0 || contacts.length > 0) && (
                <dl className="rs-facts">
                  {facts.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
                  {contacts.length > 0 && <div><dt>문의</dt><dd>{contacts.map((link) => <a key={link.href} href={link.href}>{link.label}</a>)}</dd></div>}
                </dl>
              )}
              {periodIsDefault && settings.recruitmentPeriod && <p className="rs-note-small">{settings.recruitmentPeriod}</p>}
              <div className="rs-actions rs-actions--end">
                <Link className="rs-btn" to="/recruit-notice">모집 공지 보기</Link>
                <Link className="rs-btn rs-btn--go" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
              </div>
            </div>
          </div>
        </Win>


          <nav className="rs-taskbar" aria-label="이 페이지의 창 목록">
            <button type="button" className="rs-start" aria-expanded={menu} aria-controls="rs-startmenu" onClick={() => setMenu((v) => !v)} data-open={menu || undefined}><Px art={ART.app} /><span>시작</span></button>
            <ul className="rs-tasks">
              {desk
                ? WINS.filter((x) => ws[x.id].open).map((x) => (
                  <li key={x.id}><button type="button" aria-pressed={shown(x.id) && focus === x.id} onClick={() => task(x.id)}><Px art={ART[x.icon]} /><span>{x.label}</span></button></li>
                ))
                : icons.map(({ id, icon, label }) => (
                  <li key={id}><a href={`#${id}`} data-task={id} onClick={onTask}><Px art={ART[icon]} /><span>{label}</span></a></li>
                ))}
            </ul>
            <span className="rs-tray" aria-hidden="true"><Px className="rs-glass" art={ART.glass} /><i className="rs-led" /></span>
            {menu && (
              <ul className="rs-startmenu" id="rs-startmenu" aria-label="시작 메뉴">
                <li className="rs-startmenu__side" aria-hidden="true"><span>COM’s {FOUNDED_YEAR}</span></li>
                {START_LINKS.map(([label, to]) => <li key={to}><Link to={to} onClick={() => setMenu(false)}>{label}</Link></li>)}
              </ul>
            )}
          </nav>
        </div>
      </div>
    </main>
  )
}
