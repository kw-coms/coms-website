import { Fragment, useCallback, useMemo, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { type SiteSettings } from '../../../../services/siteSettingsApi'
import { photoUrl, type AlbumSummary } from '../../../../services/albumApi'
import { useCalm } from '../../../../hooks/useCalm'
import { projectImageHref } from '../../../../utils/appProjectUrls'
import { FOUNDED_YEAR, STATUS_LABEL, studyMap, type StatusKey } from '../../kit/summaries'
import { Count } from '../../kit/Count'
import { useHomeData, useRecruit, shortDate } from '../../kit/useHomeData'
import { usePhone } from '../../../../hooks/usePhone'
import { useReveal, useScrollLoop, useWide } from '../../kit/useScroll'
import Shelf from '../../kit/Shelf'
import { studyPanes } from '../../kit/studyPanes'
import RoomNowCard from '../../RoomNowCard'
import Sheet, { Refs, TitleBlockLine, TitleBlockView, type TitleBlock } from './Sheet'
import Wordmark from './Wordmark'
import Assembly from './Assembly'
import KeyPlan from './KeyPlan'
import Notes, { Approved } from './Notes'
import { hasNotes } from './hasNotes'
import { NOMINAL, regionsFor, fit, type Region, refOf, type Geo } from './layout'

// The scroll home of the blueprint theme: the club as a set of engineering drawings. Everything is drafted and scrolling draws it.
// Each sheet shows only real data (site settings, the public timeline, projects, notices, the roadmap data) and one working piece,
// the judge. A sheet with nothing to show says so. Motion is switched on by the kit only when allowed; otherwise every line is drawn.

type Props = {
  member: boolean
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
}

const NODE_W = 108
/** A drawing box is at least NODE_W wide and grows to fit a long course name on one line (units of the MAP_W box; 15px bold Hangul is about 14, a letter 8). */
const nodeW = (title: string) => {
  let w = 20
  for (const ch of title) w += /[\u3131-\uD79D]/.test(ch) ? 14 : ch === ' ' ? 4 : 8
  return Math.max(NODE_W, Math.ceil(w / 4) * 4)
}
const NODE_H = 34
const MAP_W = 1000
const MAP_H = 700 // = MAP_ASPECT[1] in kit/summaries.ts

const todayText = () => new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Seoul' }).format(new Date()).replace(/\.\s*/g, '.').replace(/\.$/, '')
const ISO = /^\d{4}-\d{2}-\d{2}$/
const clamp = (v: number) => Math.min(1, Math.max(0, v))

const LANES: StatusKey[] = ['planned', 'live', 'done']

const NO_ROOT: RefObject<HTMLElement | null> = { current: null }
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (v: number) => v * v * (3 - 2 * v)

/** The camera works from 1000px up; below that the regions are sheets in a column. */
function useBig() {
  const [big, setBig] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1000px)').matches)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(min-width: 1000px)')
    const on = () => setBig(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return big
}

export default function BlueprintScroll({ member, settings, activity, recentActivity }: Props) {
  const { recruit, periodIsDefault, cohortState } = useRecruit(settings)
  const calm = useCalm()
  const wide = useWide()
  const phone = usePhone()
  const root = useRef<HTMLElement | null>(null)
  const [active, setActive] = useState<string>('bp-cover')
  const { motion, seen, setSeen } = useReveal(root, calm)
  const big = useBig()
  const cam = big && motion
  const [geo, setGeo] = useState<Geo | null>(null)
  const [cur, setCur] = useState(-1)
  const runway = useRef<HTMLDivElement | null>(null)
  const stage = useRef<HTMLDivElement | null>(null)
  const view = useRef<HTMLDivElement | null>(null)
  const sheetEl = useRef<HTMLDivElement | null>(null)
  const viewport = useRef<HTMLDivElement | null>(null)
  const camNow = useRef({ s: 1, tx: 0, ty: 0, W: NOMINAL.W, H: NOMINAL.H })
  const { ctf, projects, timeline, rollGo, latestNotice, covers, summary, allProjects, mix, ctfList, tracks, problemCount, blocks } = useHomeData()
  const notes = hasNotes(blocks)
  // On a phone a sheet with nothing to show is not drawn and is not in the sheet index (once its data has arrived). While it loads it
  // holds its space, so nothing above the reader moves when the answer comes.
  const hideClub = phone && summary.rows.length === 0 && !timeline.isPending
  const hideApps = phone && allProjects.length === 0 && !projects.isPending
  const holdClub = phone && summary.rows.length === 0 && timeline.isPending
  const holdApps = phone && allProjects.length === 0 && projects.isPending
  const sheetShown = (id: string) => !((id === 'bp-club' && hideClub) || (id === 'bp-apps' && hideApps))
  const REGIONS = useMemo(() => regionsFor(notes), [notes])
  const SHEETS = REGIONS
  const liveRows = summary.rows.filter((row) => row.status === 'live')
  const date = todayText()
  const rev = settings.semesterLabel ?? ''
  const year = new Date().getFullYear()
  const tb = (no: string, title: string, scale = 'NTS'): TitleBlock => ({ no, title, date, scale, rev })

  const nextText = activity ? (activity.live ? '진행 중' : activity.days === 0 ? '오늘' : `D-${activity.days}`) : ''
  const liveNow = liveRows[0]
  const nowItem = liveNow
    ? { title: liveNow.title, tag: STATUS_LABEL.live, meta: [liveNow.kind, liveNow.when].filter(Boolean).join(' · '), to: '/activities' }
    : activity ? { title: activity.title, tag: nextText, meta: summary.term, to: '/activities#act-upcoming' } : null
  const featured = [...allProjects].sort((a, b) => (b.images?.length ? 1 : 0) - (a.images?.length ? 1 : 0) || (Number(b.viewCount) || 0) - (Number(a.viewCount) || 0))[0]
  const featuredImage = projectImageHref(featured?.images?.[0]?.url)

  const board: { key: string; label: string; value: string; meta: string; to: string }[] = [
    { key: 'recruit', label: '모집', value: recruit.label, meta: settings.recruitCohort ? `${settings.recruitCohort}${periodIsDefault ? '' : ` · ${settings.recruitmentPeriod}`}` : periodIsDefault ? '' : settings.recruitmentPeriod, to: '/recruit' },
  ]
  if (activity) board.push({ key: 'next', label: '다음 일정', value: nextText, meta: activity.title, to: '/activities#act-upcoming' })
  else if (recentActivity) board.push({ key: 'recent', label: '최근 활동', value: shortDate(recentActivity.date), meta: recentActivity.title, to: '/activities#timeline' })
  if (latestNotice) board.push({ key: 'notice', label: '최근 공지', value: shortDate(latestNotice.createdAt) || '공지', meta: latestNotice.title, to: `/notices/${encodeURIComponent(latestNotice.id)}` })

  const figures: { key: string; value: number | null; label: string; hint: string; to: string }[] = [
    { key: 'problems', value: problemCount, label: '알고리즘 문제', hint: '브라우저에서 바로 채점', to: '/study/algorithms' },
    ...(ctfList.length ? [{ key: 'ctf', value: ctfList.length, label: 'CTF 문제', hint: `${new Set(ctfList.map((c) => c.category)).size}개 분야`, to: '/study/ctf' }] : ctf.isPending ? [{ key: 'ctf', value: null, label: 'CTF 문제', hint: ' ', to: '/study/ctf' }] : []),
    { key: 'tracks', value: tracks.length, label: '스터디 트랙', hint: `${tracks.reduce((n, t) => n + t.chapters, 0)}개 단원`, to: '/study' },
    ...(allProjects.length ? [{ key: 'apps', value: allProjects.length, label: '부원 앱', hint: `${mix.length}개 분야`, to: '/apps' }] : projects.isPending ? [{ key: 'apps', value: null, label: '부원 앱', hint: ' ', to: '/apps' }] : []),
  ]

  // Schedule: a real time axis when at least two items carry a calendar date; otherwise the three states are the lanes.
  const rows = summary.rows.slice(0, 8)
  const dated = rows.filter((r) => ISO.test(r.when))
  const times = dated.map((r) => Date.parse(`${r.when}T00:00:00Z`))
  const t0 = Math.min(...times)
  const t1 = Math.max(...times)
  const byDate = dated.length >= 2 && t1 > t0
  const months: { at: number; label: string }[] = []
  if (byDate) {
    const d = new Date(t0)
    let cursor = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
    while (cursor < t1) { months.push({ at: ((cursor - t0) / (t1 - t0)) * 100, label: `${new Date(cursor).getUTCMonth() + 1}월` }); const c = new Date(cursor); cursor = Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + 1, 1) }
  }

  const apps = allProjects.slice(0, phone ? 3 : cam ? 5 : 8)
  const panes = studyPanes(tracks)

  const smap = studyMap()
  const trackById = new Map(tracks.map((t) => [t.id, t]))

  const facts: [string, string][] = ([
    ...(periodIsDefault ? [] : [['모집 기간', settings.recruitmentPeriod]]),
    ['회비', settings.recruitFee],
    ['동아리방', settings.recruitRoom],
  ] as [string, string][]).filter(([, value]) => value?.trim())
  const contacts = (settings.contactLinks ?? []).filter((link) => link?.label && /^(https?:|mailto:)/.test(link.href))

  // Flow mode (phone, tablet, reduced motion, lite): each drawing's own progress (--dp) and the grid parallax, read first and written after.
  useScrollLoop(cam ? NO_ROOT : root, {
    motion,
    deps: [wide, cam, hideClub, hideApps],
    onActive: setActive,
    setSeen,
    read: ({ el, vh }) => {
      const draws = [...el.querySelectorAll<HTMLElement>('[data-draw]')]
      const tops = draws.map((d) => d.getBoundingClientRect().top)
      const sy = window.scrollY
      return ({ put, motion: on }) => {
        if (!on) return
        put(el, '--bp-gy', `${((sy * 0.18) % 96).toFixed(1)}px`)
        draws.forEach((d, i) => put(d, '--dp', clamp((vh * 0.96 - tops[i]) / (vh * 0.5)).toFixed(2)))
      }
    },
  })

  // Camera mode: the pinned stage is a window onto the master sheet. Scroll progress moves the camera along the route
  // (overview, each region in turn, overview). Only transforms and custom properties are written, never layout.
  const jump = useCallback((key: number, instant = false) => {
    const rw = runway.current
    const st = stage.current
    if (!rw || !st) return
    const top = parseFloat(getComputedStyle(st).top) || 0
    const travel = rw.offsetHeight - st.offsetHeight
    const start = window.scrollY + rw.getBoundingClientRect().top - top
    window.scrollTo({ top: start + (key / (REGIONS.length + 1)) * travel, behavior: calm || instant ? 'auto' : 'smooth' })
  }, [calm, REGIONS.length])

  useEffect(() => {
    const rw = runway.current
    const st = stage.current
    const v = view.current
    const b = sheetEl.current
    if (!cam || !rw || !st || !v || !b) return
    let g: Geo = NOMINAL
    let frame = 0
    let shown = -1
    let lastCur = -2
    const leaders = [...b.querySelectorAll<SVGPathElement>('[data-leader]')]
    const hud = viewport.current
    const tick = () => {
      frame = 0
      const vw = v.clientWidth
      const vh = v.clientHeight
      const all = fit({ x: 0, y: 0, w: g.W, h: g.H }, vw, vh)
      // The overview leaves room for the key plan: the sheet sits a little right of centre.
      const hs = Math.min(vw / g.W, vh / g.H) * 0.94
      const home = { ...all, s: hs, cx: g.W / 2 }
      const keys = [home, ...g.rects.map((r) => fit(r, vw, vh)), home]
      const n = keys.length
      const top = parseFloat(getComputedStyle(st).top) || 0
      const travel = rw.offsetHeight - st.offsetHeight
      const target = travel > 0 ? clamp01((top - rw.getBoundingClientRect().top) / travel) : 0
      shown = shown < 0 ? target : shown + (target - shown) * 0.2
      if (Math.abs(target - shown) < 0.0004) shown = target
      else frame = requestAnimationFrame(tick)
      const seg = shown * (n - 1)
      const i = Math.min(Math.floor(seg), n - 2)
      const u = seg - i
      const e = smooth(clamp01((u - 0.26) / 0.48))
      const a = keys[i]
      const c = keys[i + 1]
      const s = a.s * Math.pow(c.s / a.s, e) * (1 - 0.16 * Math.sin(Math.PI * e))
      const cx = a.cx + (c.cx - a.cx) * e
      const cy = a.cy + (c.cy - a.cy) * e
      const tx = vw / 2 - cx * s
      const ty = vh / 2 - cy * s
      b.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${s.toFixed(4)})`
      camNow.current = { s, tx, ty, W: g.W, H: g.H }
      if (hud) {
        hud.style.left = `${((-tx / s / g.W) * 100).toFixed(2)}%`
        hud.style.top = `${((-ty / s / g.H) * 100).toFixed(2)}%`
        hud.style.width = `${((vw / s / g.W) * 100).toFixed(2)}%`
        hud.style.height = `${((vh / s / g.H) * 100).toFixed(2)}%`
      }
      leaders.forEach((l, k) => { l.style.strokeDashoffset = String(1 - clamp01(seg - (k + 1))) })
      b.toggleAttribute('data-stamp', seg >= n - 1.65)
      // Level of detail: far out the regions are an index (titles only); the content appears as the camera comes in.
      b.toggleAttribute('data-far', s < 0.5)
      const key = u < 0.5 ? i : i + 1
      const region = key === 0 || key === n - 1 ? -1 : key - 1
      if (region !== lastCur) { lastCur = region; setCur(region) }
    }
    const kick = () => { if (!frame) frame = requestAnimationFrame(tick) }
    const measure = () => {
      const rects = REGIONS.map((r) => {
        const el = b.querySelector<HTMLElement>(`#${r.id}`)
        return el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : NOMINAL.rects[0]
      })
      g = { W: b.offsetWidth, H: b.offsetHeight, rects }
      setGeo(g)
      kick()
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(b)
    ro.observe(v)
    window.addEventListener('scroll', kick, { passive: true })
    return () => { ro.disconnect(); window.removeEventListener('scroll', kick); if (frame) cancelAnimationFrame(frame); b.style.transform = '' }
  }, [cam, REGIONS])

  // A drafting cursor: crosshair lines and the pointer's grid reference. On the master sheet it reads the camera; in flow mode, the sheet under it.
  const cross = useRef<HTMLDivElement | null>(null)
  const readout = useRef<HTMLSpanElement | null>(null)
  const LET = 'ABCDEFGH'
  const onPointerMove = (event: React.PointerEvent) => {
    const box = cross.current
    if (!motion || !box || event.pointerType !== 'mouse') return
    box.style.setProperty('--cx', `${event.clientX}px`)
    box.style.setProperty('--cy', `${event.clientY}px`)
    if (cam) {
      const vr = view.current?.getBoundingClientRect()
      if (!vr || !readout.current) return
      const { s, tx, ty, W, H } = camNow.current
      const x = (event.clientX - vr.left - tx) / s
      const y = (event.clientY - vr.top - ty) / s
      if (x < 0 || y < 0 || x > W || y > H) { delete box.dataset.on; return }
      box.dataset.on = ''
      readout.current.textContent = `${LET[Math.min(7, Math.floor((x / W) * 8))]}${Math.min(8, Math.floor((y / H) * 8) + 1)} · X ${(x / 100).toFixed(1)} Y ${(y / 100).toFixed(1)}`
      return
    }
    const sheet = (event.target as Element).closest<HTMLElement>('.bp-sheet__paper')
    if (!sheet) { delete box.dataset.on; return }
    box.dataset.on = ''
    const r = sheet.getBoundingClientRect()
    const x = event.clientX - r.left
    const y = event.clientY - r.top
    const col = LET[Math.min(7, Math.floor((x / r.width) * 8))]
    const row = Math.min(4, Math.floor((y / r.height) * 4) + 1)
    if (readout.current) readout.current.textContent = `${col}${row} · X ${(x / 80).toFixed(1)} Y ${(y / 80).toFixed(1)}`
  }
  const onPointerLeave = () => { if (cross.current) delete cross.current.dataset.on }

  const goTo = (id: string) => (event: React.MouseEvent) => {
    event.preventDefault()
    const target = document.getElementById(id)
    if (!target) return
    target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
    target.querySelector<HTMLElement>('h1, h2')?.focus({ preventScroll: true })
  }
  const inView = (id: string) => (cam || !motion ? true : seen.has(id))
  const attrs = (id: string) => ({ 'data-fs-section': id, className: inView(id) ? 'is-in' : '' })
  const run = motion && inView('bp-now')

  // Phone: the same sheets, one column, no pinning. Hide the wiring and fall back to a grouped list.
  const wideMap = wide

  const bodyNow = (
    <>
    <div className="bp-details">
      <article className="bp-detail bp-detail--a" data-draw="">
        <span className="bp-bubble" aria-hidden="true">A</span>
        {nowItem ? (
          <Link to={nowItem.to}>
            <span className="bp-label">상세 A · 지금 하는 일</span>
            <b className="bp-tag">{nowItem.tag}</b>
            <strong>{nowItem.title}</strong>
            {nowItem.meta && <small>{nowItem.meta}</small>}
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        ) : phone ? null : <p className="bp-empty">진행 중인 활동이 올라오면 이곳에 나타납니다.</p>}
      </article>
      <article className="bp-detail bp-detail--b" data-draw="">
        <span className="bp-bubble" aria-hidden="true">B</span>
        {featured ? (
          <Link to={`/apps/${featured.id}`}>
            {featuredImage && <img src={featuredImage} alt="" loading="lazy" decoding="async" width={640} height={400} />}
            <span className="bp-label">상세 B · 부원 작품{featured.madeBy ? ` · ${featured.madeBy}` : ''}</span>
            <strong>{featured.title}</strong>
            {featured.description && <small>{featured.description}</small>}
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        ) : phone ? null : <p className="bp-empty">부원 작품이 올라오면 이곳에 나타납니다.</p>}
      </article>
      <article className="bp-detail bp-detail--c" data-draw="">
        <span className="bp-bubble" aria-hidden="true">C</span>
        <span className="bp-label">상세 C · 접수 현황</span>
        <ul>
          {board.map((item) => (
            <li key={item.key}>
              <Link to={item.to}>
                <span className="bp-label">{item.label}</span>
                <strong>{item.value}</strong>
                {item.meta && <small>{item.meta}</small>}
              </Link>
            </li>
          ))}
        </ul>
      </article>
    </div>
    <ul className="bp-figures" aria-label="COM’s에서 할 수 있는 것">
      {figures.map((f) => (
        <li key={f.key} data-pending={f.value === null ? '' : undefined} aria-hidden={f.value === null ? true : undefined}>
          <Link to={f.to} tabIndex={f.value === null ? -1 : undefined}>
            <span className="bp-figures__label">{f.label}</span>
            <span className="bp-figures__dim" aria-hidden="true"><i /><b className="bp-figures__n">{f.value === null ? '00' : <Count to={f.value} run={motion} wait={!rollGo} prefix="bp" />}</b><i /></span>
            <small>{f.hint}</small>
          </Link>
        </li>
      ))}
    </ul>
    </>
  )

  const bodyClub = (
    <>
    {holdClub ? <div className="bp-hold" aria-hidden="true" /> : rows.length === 0 ? (
      <p className="bp-empty">공개된 활동 기록이 올라오면 이곳에 나타납니다.</p>
    ) : (
      <>
        <p className="bp-label bp-sched__cap">{summary.term ? `${summary.term} · ` : ''}활동 {summary.total}개{byDate ? ' · 가로축은 실제 날짜' : ' · 가로축은 진행 상태'}</p>
        <div className="bp-sched" data-mode={byDate ? 'date' : 'lane'}>
          <div className="bp-sched__head" aria-hidden="true">
            <span>No.</span><span>상태</span><span>활동</span><span>종류 · 일정</span>
            <span className="bp-sched__axis">
              {byDate ? <>{months.map((m) => <i key={m.label + m.at} style={{ left: `${m.at}%` }}>{m.label}</i>)}<em>{dated.find((r) => Date.parse(`${r.when}T00:00:00Z`) === t0)?.when}</em><em className="bp-r">{dated.find((r) => Date.parse(`${r.when}T00:00:00Z`) === t1)?.when}</em></> : LANES.map((s) => <i key={s} style={{ left: `${(LANES.indexOf(s) / 3) * 100}%` }}>{STATUS_LABEL[s]}</i>)}
            </span>
          </div>
          <ol className="bp-rows" data-draw="" aria-label="이번 학기 활동">
            {rows.map((row, i) => {
              const at = byDate && ISO.test(row.when) ? ((Date.parse(`${row.when}T00:00:00Z`) - t0) / (t1 - t0)) * 100 : null
              const lane = LANES.indexOf(row.status)
              return (
                <li key={row.id} data-s={row.status} style={{ '--i': i } as CSSProperties}>
                  <Link to="/activities">
                    <span className="bp-rows__n" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                    <span className="bp-status">{STATUS_LABEL[row.status]}</span>
                    <strong>{row.title}</strong>
                    <small>{[row.kind, row.when].filter(Boolean).join(' · ')}</small>
                    <span className="bp-track" aria-hidden="true">
                      {byDate ? (at !== null ? <i className="bp-track__pt" style={{ left: `${at}%` }} /> : null) : <i className="bp-track__lane" style={{ left: `${(lane / 3) * 100}%` }} />}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ol>
        </div>
        <p className="bp-more"><Link to="/activities">활동 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
      </>
    )}
    </>
  )

  const bodyApps = (
    <>
    {holdApps ? <div className="bp-hold" aria-hidden="true" /> : apps.length === 0 ? (
      <p className="bp-empty">부원 앱이 올라오면 이곳에 나타납니다.</p>
    ) : (
      <>
        <Assembly apps={apps} kinds={mix} />
        {mix.length > 0 && (
          <ul className="bp-legend" aria-label={`부원 앱 ${allProjects.length}개 분야별`}>
            {mix.slice(0, 5).map((m, k) => (
              <li key={m.key}><svg viewBox="0 0 28 14" aria-hidden="true"><rect width="28" height="14" fill={`url(#bp-h${k % 5})`} /></svg>{m.name} <b><Count to={m.count} run={run} prefix="bp" /></b></li>
            ))}
          </ul>
        )}
        {covers.length > 0 && (
          <ul className="bp-photos" aria-label="공개 앨범">
            {covers.slice(0, 3).map((album: AlbumSummary, k) => (
              <li key={album.id}>
                <Link to={`/albums/${album.id}`}>
                  <img src={photoUrl(album.coverPhotoId as number, 'thumb')} alt="" loading="lazy" decoding="async" width={480} height={360} />
                  <span><b>사진 {k + 1}</b> {album.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="bp-more"><Link to="/apps">{`부원 앱 ${allProjects.length}개 전체 보기`}<ArrowRight size={15} aria-hidden="true" /></Link></p>
      </>
    )}
    </>
  )

  const bodyTry = (
    <>
    <p className="bp-lede">문제마다 제출한 코드는 서버를 거치지 않고 이 브라우저 안에서, 케이스마다 새로 만든 격리 실행기에서 판정됩니다.</p>
    <ol className="bp-steps" aria-label="시험 절차">
      {[['제출', '코드를 고쳐 제출'], ['격리 실행', '케이스마다 새 실행기'], ['케이스 판정', '맞음 · 틀림 · 시간 초과']].map(([t, d], k) => (
        <li key={t}>
          <span className="bp-steps__n" aria-hidden="true">{k + 1}</span>
          <strong>{t}</strong>
          <small>{d}</small>
        </li>
      ))}
    </ol>
    <p className="bp-more"><Link to="/study/algorithms">{problemCount ? `알고리즘 문제 ${problemCount.toLocaleString('ko-KR')}개 보기` : '알고리즘 문제 보기'}<ArrowRight size={15} aria-hidden="true" /></Link></p>
    </>
  )

  const bodyLearn = phone ? (
    <Shelf className="bp-shelf" label="분야별 스터디 트랙" calm={calm} panes={panes.map((p, k) => ({
      key: p.id,
      label: p.title,
      node: (
        <div className="bp-pane">
          <p className="bp-pane__head"><span className="bp-label">S-{k + 1}</span><strong>{p.title}</strong><span className="bp-label">{p.total}</span></p>
          <ul aria-label={`${p.title} 트랙`}>
            {p.shown.map((t) => (
              <li key={t.id}>
                <Link to={`/study/${t.id}`}>
                  <strong>{t.title}</strong>
                  <span className="bp-label">{t.chapters}단원</span>
                  {t.after.length > 0 && <span className="bp-sr">, 먼저 {t.after.join(', ')}</span>}
                </Link>
              </li>
            ))}
          </ul>
          <p className="bp-more"><Link to="/study">{p.title} {p.total}개 모두 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
        </div>
      ),
    }))} hint={({ index, count, labels, go }) => (
      <div className="bp-pager">
        <button type="button" onClick={() => go(index - 1)} disabled={index === 0} aria-label="이전 시트">◂</button>
        <span aria-hidden="true">시트 {index + 1}/{count} · {labels[index]}</span>
        <button type="button" onClick={() => go(index + 1)} disabled={index === count - 1} aria-label="다음 시트">▸</button>
      </div>
    )} />
  ) : (
    <>
    <p className="bp-lede bp-lede--s">선은 스터디가 실제로 권하는 순서입니다. 화살표 앞의 트랙을 먼저 보면 뒤의 트랙이 쉬워집니다. 점선은 다른 묶음으로 넘어가는 선입니다.</p>
    <div className="bp-wire" data-draw="">
      {wideMap && (
        <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} aria-hidden="true" focusable="false">
          <defs><marker id="bp-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1 10 5 0 9z" /></marker></defs>
          {smap.edges.map((e, k) => {
            const a = smap.pos[e.from]
            const b = smap.pos[e.to]
            const ax = a.x * 10
            const ay = (a.y * MAP_H) / 100
            const bx = b.x * 10
            const by = (b.y * MAP_H) / 100
            const wa = nodeW(trackById.get(e.from)?.title ?? '')
            const wb = nodeW(trackById.get(e.to)?.title ?? '')
            const vertical = Math.abs(bx - ax) < (wa + wb) * 0.45
            let d: string
            let p: [number, number, number, number]
            if (vertical) {
              const s = Math.sign(by - ay) || 1
              p = [ax, ay + (s * NODE_H) / 2, bx, by - (s * NODE_H) / 2]
              d = `M${p[0]} ${p[1]}V${p[3]}`
            } else {
              const s = Math.sign(bx - ax)
              const x1 = ax + (s * wa) / 2
              const x2 = bx - (s * wb) / 2
              const m = Math.abs(x2 - x1) > 150 ? x1 + s * (16 + (k % 3) * 9) : (x1 + x2) / 2
              p = [x1, ay, x2, by]
              d = `M${x1} ${ay}H${m}V${by}H${x2}`
            }
            return (
              <g key={k} className="bp-wire__edge" data-cross={e.cross || undefined} style={{ '--k': k } as CSSProperties}>
                <path className="bp-d" pathLength={1} d={d} markerEnd="url(#bp-arrow)" />
                <circle cx={p[0]} cy={p[1]} r="3.5" /><circle cx={p[2]} cy={p[3]} r="3.5" />
              </g>
            )
          })}
        </svg>
      )}
      <ul className="bp-tracks" aria-label="스터디 트랙과 권장 순서">
        {smap.groups.map((g) => (
          <Fragment key={g.id}>
            <li className="bp-gl" style={{ left: `${g.x}%`, top: `${g.y}%` }}><span className="bp-label">{g.title}</span></li>
            {g.courses.map((id) => {
              const t = trackById.get(id)
              const at = smap.pos[id]
              if (!t || !at) return null
              const after = smap.edges.filter((e) => e.to === id).map((e) => trackById.get(e.from)?.title).filter(Boolean)
              return (
                <li key={id} style={{ left: `${at.x}%`, top: `${at.y}%`, '--bp-nw': `${nodeW(t.title) / 10}%` } as CSSProperties}>
                  <Link to={`/study/${t.id}`}>
                    <strong>{t.title}</strong>
                    <span className="bp-label">{t.chapters}단원</span>
                    {after.length > 0 && <span className="bp-sr">, 먼저 {after.join(', ')}</span>}
                  </Link>
                </li>
              )
            })}
          </Fragment>
        ))}
      </ul>
    </div>
    </>
  )

  const bodyJoin = (
    <>
    <div className="bp-approve">
      <div className="bp-approve__call">
        <p className="bp-approve__state">{cohortState}</p>
        <svg className="bp-stamp" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
          <defs><path id="bp-ring" d="M100 100m-78 0a78 78 0 1 1 156 0a78 78 0 1 1-156 0" /></defs>
          <circle cx="100" cy="100" r="94" /><circle cx="100" cy="100" r="62" />
          <text><textPath href="#bp-ring" startOffset="0">COM’S · SINCE {FOUNDED_YEAR} · COM’S · SINCE {FOUNDED_YEAR} ·</textPath></text>
          <text className="bp-stamp__core" x="100" y="108" textAnchor="middle">{recruit.label}</text>
        </svg>
      </div>
      <div className="bp-approve__body">
        {(facts.length > 0 || contacts.length > 0) && (
          <dl className="bp-cells">
            {facts.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
            {contacts.length > 0 && <div><dt>문의</dt><dd>{contacts.map((link) => <a key={link.href} href={link.href}>{link.label}<ArrowUpRight size={13} aria-hidden="true" /></a>)}</dd></div>}
          </dl>
        )}
        <div className="bp-actions">
          <Link className="apple-action-primary" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
          <Link className="apple-action-secondary" to="/recruit-notice">모집 공지 보기</Link>
        </div>
        {periodIsDefault && settings.recruitmentPeriod && <p className="bp-note">{settings.recruitmentPeriod}</p>}
      </div>
    </div>
    </>
  )

  const coverBody = (
    <div className="bp-cover">
      <Wordmark semester={rev} room={settings.recruitRoom?.trim() ?? ''} founded={FOUNDED_YEAR} years={year - FOUNDED_YEAR} />
      <div className="bp-cover__copy">
        <h1 id="bp-cover-h" tabIndex={-1}>{String(settings.homeHeroCopy ?? '').split('\n').map((line, i, all) => <span key={i} className="bp-hline">{line}{i < all.length - 1 ? '\n' : ''}</span>)}</h1>
        <div className="bp-actions">
          <Link className="apple-action-primary" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
          <Link className="apple-action-secondary" to="/activities">활동 둘러보기</Link>
        </div>
        <p className="bp-cover__state"><span className="bp-label">모집</span> {cohortState}</p>
      </div>
    </div>
  )


  const g = geo && geo.rects.length === REGIONS.length ? geo : NOMINAL
  const tbMaster = tb(`A-00 – ${REGIONS[REGIONS.length - 1].no}`, '동아리 도면 세트', 'NTS')
  const bodies: Record<string, ReactNode> = { 'bp-now': bodyNow, 'bp-club': bodyClub, 'bp-apps': bodyApps, 'bp-try': bodyTry, 'bp-learn': bodyLearn, 'bp-join': bodyJoin, 'bp-notes': <Notes blocks={blocks} /> }
  const titles: Record<string, string> = { 'bp-now': '지금', 'bp-club': '활동 일정', 'bp-apps': '부원 작품', 'bp-try': '시험 절차', 'bp-learn': '배울 것', 'bp-join': '함께하려면', 'bp-notes': '개정 이력' }
  const sheetTitles: Record<string, string> = { 'bp-now': '지금', 'bp-club': '활동 일정', 'bp-apps': '부원 작품', 'bp-try': '시험 절차', 'bp-learn': '배선도: 스터디 순서', 'bp-join': '승인란', 'bp-notes': '개정 이력과 주기' }

  // Leaders: from where the route leaves one region to where it enters the next, with a continuation mark naming the next sheet.
  const edge = (r: { x: number; y: number; w: number; h: number }, tx: number, ty: number) => {
    const cx = r.x + r.w / 2
    const cy = r.y + r.h / 2
    const dx = tx - cx
    const dy = ty - cy
    const k = Math.min(dx === 0 ? Infinity : (r.w / 2) / Math.abs(dx), dy === 0 ? Infinity : (r.h / 2) / Math.abs(dy))
    return [cx + dx * k, cy + dy * k] as const
  }
  const leaders = REGIONS.slice(0, -1).map((r, k) => {
    const a = g.rects[k]
    const b = g.rects[k + 1]
    const [x1, y1] = edge(a, b.x + b.w / 2, b.y + b.h / 2)
    const [x2, y2] = edge(b, a.x + a.w / 2, a.y + a.h / 2)
    return { id: r.id, next: REGIONS[k + 1], x1, y1, x2, y2, ref: refOf(b, g) }
  })

  if (!cam) {
    return (
      <main className="bp-scroll bp-master theme-home" ref={root} data-motion={motion ? 'on' : undefined} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave}>
        <div className="bp-paper" aria-hidden="true"><i className="bp-paper__fine" /><i className="bp-paper__coarse" /></div>
        <div className="bp-cross" ref={cross} aria-hidden="true"><i className="bp-cross__v" /><i className="bp-cross__h" /><span ref={readout} /></div>

        <section id="bp-cover" data-fs-section="" className={`bp-sheet bp-sheet--cover ${inView('bp-cover') ? 'is-in' : ''}`} aria-labelledby="bp-cover-h">
          <div className="bp-sheet__paper">
            <i className="bp-sheet__grid" aria-hidden="true" />
            <Refs />
            <div className="bp-sheet__in">
              <p className="bp-label bp-cover__label"><span className="bp-no">A-00</span>{settings.homeHeroTitle}{rev ? ` / ${rev}` : ''}<span className="bp-ref" aria-hidden="true">{refOf(NOMINAL.rects[0], NOMINAL)}</span><KeyPlan active="bp-cover" notes={notes} /></p>
              {coverBody}
              {phone ? <TitleBlockLine tb={tb('A-00', '표지')} project="COM’s" /> : <TitleBlockView tb={tb('A-00', '표지')} project="COM’s" approved={blocks.sponsors ? <Approved blocks={blocks} /> : undefined} />}
            </div>
          </div>
        </section>

        <nav className="bp-index" aria-label="도면 목록">
          <div className="bp-wrap">
            <span className="bp-index__title" aria-hidden="true">도면 목록 {SHEETS.filter((s) => sheetShown(s.id)).length}매</span>
            <ol>
              {SHEETS.filter((s) => sheetShown(s.id)).map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} onClick={goTo(s.id)} aria-current={active === s.id ? 'location' : undefined}><span className="bp-index__n">{s.no}</span>{s.label}</a>
                </li>
              ))}
            </ol>
          </div>
          <span className="bp-index__bar" aria-hidden="true" />
        </nav>

        {member && <div className="bp-wrap"><RoomNowCard /></div>}

        {REGIONS.slice(1).map((r, k) => ({ r, k })).filter(({ r }) => sheetShown(r.id)).map(({ r, k }, n, list) => (
          <Sheet key={r.id} notes={notes} id={r.id} attrs={attrs(r.id)} gridRef={refOf(NOMINAL.rects[k + 1], NOMINAL)} project="COM’s" compact={phone && n < list.length - 1} approved={phone && blocks.sponsors ? <Approved blocks={blocks} /> : undefined} tb={phone && n === list.length - 1 ? tb(`A-00 – ${r.no}`, '동아리 도면 세트') : tb(r.no, sheetTitles[r.id], r.id === 'bp-club' && byDate ? '1칸 = 1개월' : 'NTS')} heading={<h2 id={`${r.id}-h`} tabIndex={-1}>{titles[r.id]}</h2>}>
            {bodies[r.id]}
          </Sheet>
        ))}
      </main>
    )
  }

  const regionOf = (k: number) => REGIONS[k]
  const renderRegion = (r: Region, k: number) => {
    const isCover = k === 0
    const ref = refOf(g.rects[k], g)
    return (
      <section key={r.id} id={r.id} data-fs-section="" data-cur={cur === k ? '' : undefined} className={`bp-region ${isCover ? 'bp-region--cover' : ''}`} aria-labelledby={`${r.id}-h`} style={{ gridColumn: r.col, gridRow: r.row } as CSSProperties}
        onFocusCapture={() => { if (cur !== k) jump(k + 1, true) }}>
        <div className="bp-region__paper">
          {isCover ? (
            <p className="bp-label bp-cover__label"><span className="bp-no">{r.no}</span>{settings.homeHeroTitle}{rev ? ` / ${rev}` : ''}<span className="bp-ref" aria-hidden="true">{ref}</span></p>
          ) : (
            <div className="bp-region__head">
              <span className="bp-no" aria-hidden="true">{r.no}</span>
              <h2 id={`${r.id}-h`} tabIndex={-1}>{titles[r.id]}</h2>
              <span className="bp-ref" aria-hidden="true">{ref}</span>
            </div>
          )}
          {isCover ? coverBody : bodies[r.id]}
          {r.id === 'bp-now' && member && <div className="bp-region__extra"><RoomNowCard /></div>}
        </div>
      </section>
    )
  }

  return (
    <main className="bp-scroll bp-master theme-home" ref={root} data-cam="" data-motion="on" style={{ '--bp-seg': REGIONS.length + 1 } as CSSProperties} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave}>
      <div className="bp-paper" aria-hidden="true"><i className="bp-paper__fine" /><i className="bp-paper__coarse" /></div>
      <div className="bp-cross" ref={cross} aria-hidden="true"><i className="bp-cross__v" /><i className="bp-cross__h" /><span ref={readout} /></div>
      <div className="bp-runway" ref={runway}>
        <div className="bp-stage" ref={stage}>
          <div className="bp-view" ref={view}>
            <div className="bp-board" ref={sheetEl}>
              <i className="bp-frame" aria-hidden="true" />
              <Refs master />
              <svg className="bp-leaders" viewBox={`0 0 ${g.W} ${g.H}`} aria-hidden="true" focusable="false">
                <defs><marker id="bp-lead-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="16" markerHeight="16" orient="auto"><path d="M0 1 10 5 0 9z" /></marker></defs>
                {leaders.map((l) => <path key={`b${l.id}`} className="bp-leader__base" d={`M${l.x1} ${l.y1}L${l.x2} ${l.y2}`} />)}
                {leaders.map((l) => <path key={l.id} data-leader="" className="bp-leader" pathLength={1} d={`M${l.x1} ${l.y1}L${l.x2} ${l.y2}`} markerEnd="url(#bp-lead-arrow)" />)}
                {leaders.map((l) => {
                  const side = Math.abs(l.x2 - l.x1) > Math.abs(l.y2 - l.y1)
                  return (
                    <g key={`m${l.id}`} className="bp-leader__mark" transform={`translate(${(l.x1 + l.x2) / 2} ${(l.y1 + l.y2) / 2})`}>
                      <circle cx={(l.x1 - l.x2) / 2} cy={(l.y1 - l.y2) / 2} r="10" />
                      <text transform={side ? 'translate(-14 0) rotate(-90)' : 'translate(0 -14)'} textAnchor="middle">{`→ ${l.next.no} (${l.ref})`}</text>
                    </g>
                  )
                })}
              </svg>

              {REGIONS.map((r, k) => r.id === 'bp-notes' ? null : renderRegion(r, k))}

              <div className={notes ? 'bp-cell' : 'bp-board__tb'}>
                {notes && renderRegion(REGIONS[REGIONS.length - 1], REGIONS.length - 1)}
                <div className={notes ? 'bp-board__tb bp-board__tb--in' : 'bp-tbwrap'}>
                  <svg className="bp-stamp bp-stamp--master" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
                    <defs><path id="bp-ring-m" d="M100 100m-78 0a78 78 0 1 1 156 0a78 78 0 1 1-156 0" /></defs>
                    <circle cx="100" cy="100" r="94" /><circle cx="100" cy="100" r="62" />
                    <text><textPath href="#bp-ring-m" startOffset="0">COM’S · SINCE {FOUNDED_YEAR} · COM’S · SINCE {FOUNDED_YEAR} ·</textPath></text>
                    <text className="bp-stamp__core" x="100" y="108" textAnchor="middle">{recruit.label}</text>
                  </svg>
                  <TitleBlockView tb={tbMaster} project="COM’s" approved={blocks.sponsors ? <Approved blocks={blocks} /> : undefined} />
                </div>
              </div>
            </div>
          </div>

          <aside className="bp-hud" aria-label="도면 위치">
            <p className="bp-hud__ref" aria-hidden="true"><b>{cur >= 0 ? regionOf(cur).no : `A-00 – ${REGIONS[REGIONS.length - 1].no}`}</b> {cur >= 0 ? `${regionOf(cur).label} · ${refOf(g.rects[cur], g)}` : '전체 도면'}</p>
            <div className="bp-keymap" style={{ aspectRatio: `${g.W} / ${g.H}` }}>
              <button type="button" className="bp-keymap__all" aria-label="전체 도면 보기" aria-current={cur === -1 ? 'true' : undefined} onClick={() => jump(0)} />
              {REGIONS.map((r, k) => (
                <button key={r.id} type="button" aria-label={`${r.no} ${r.label} 영역으로 이동`} aria-current={cur === k ? 'true' : undefined} onClick={() => jump(k + 1)}
                  style={{ left: `${(g.rects[k].x / g.W) * 100}%`, top: `${(g.rects[k].y / g.H) * 100}%`, width: `${(g.rects[k].w / g.W) * 100}%`, height: `${(g.rects[k].h / g.H) * 100}%` }}>
                  <span aria-hidden="true">{r.no.slice(2)}</span>
                </button>
              ))}
              <i className="bp-keymap__view" ref={viewport} aria-hidden="true" />
            </div>
          </aside>
        </div>
      </div>
    </main>
  )
}
