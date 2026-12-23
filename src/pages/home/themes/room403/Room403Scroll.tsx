import { Fragment, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { type SiteSettings } from '../../../../services/siteSettingsApi'
import { photoUrl, type AlbumSummary } from '../../../../services/albumApi'
import { useCalm } from '../../../../hooks/useCalm'
import { projectAddressLabel, projectImageHref, safeProjectLinkUrl } from '../../../../utils/appProjectUrls'
import { FOUNDED_YEAR, MAP_ASPECT, STATUS_LABEL, studyMap } from '../../kit/summaries'
import { Count, Settle } from '../../kit/Count'
import JudgeStill from '../../kit/JudgeStill'
import { CASE_SIZES } from '../../../study/exercises/liveJudge/judgeCases'
import { useHomeData, useRecruit, shortDate } from '../../kit/useHomeData'
import { usePhone } from '../../../../hooks/usePhone'
import { useNear, useReveal, useStageRoom, useWide } from '../../kit/useScroll'
import Shelf from '../../kit/Shelf'
import { studyPanes } from '../../kit/studyPanes'
import RoomNowCard from '../../RoomNowCard'
import { RoomPlan, RoomWorld, StationArt } from './RoomArt'
import { PLACE, ROUTE_AT, SCREENS } from './roomGeometry'
import { camAt, clamp, stationAt, viewFor } from './roomCamera'
import RoomLight from './RoomLight'
import { newView } from './lightView'

// The scroll home of the 403호 theme: the club room, walked through. The room is one continuous drawing on a pinned stage and the
// page's real content sits in it, on the thing it belongs to (notes on the whiteboard, activities on the desk sheet, projects on the
// monitors, the judge on the workstation's screen, the roadmap on the wall chart, recruitment on the sign-up sheet). Scrolling moves
// a camera along a route through the room (sideways, pulling back between stops, pushing in on the monitor) rather than moving
// sections up the page. Light and shadow are the effect (RoomLight). Without motion, and on phones, there is no camera: the same
// stations are stacked, each under its own piece of the drawing.

const RoomJudge = lazy(() => import('../../kit/JudgePanel'))

type Props = {
  member: boolean
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
}

/** Station order is DOM order, route order and segment order. */
const STATIONS = [
  { id: 'rm-door', label: '문' },
  { id: 'rm-now', label: '지금' },
  { id: 'rm-term', label: '이번 학기' },
  { id: 'rm-works', label: '부원 작품' },
  { id: 'rm-try', label: '직접 풀어 보기' },
  { id: 'rm-learn', label: '배울 것' },
  { id: 'rm-join', label: '함께하려면' },
] as const
const PLAN_AT = [[36, 36], [108, 36], [180, 36], [180, 108], [108, 108], [36, 108]]

function Letters({ text }: { text: string }) {
  return <>{[...text].map((ch, i) => <span key={i} className="rm-letter" style={{ '--i': i } as React.CSSProperties}>{ch}</span>)}</>
}

export default function Room403Scroll({ member, settings, activity, recentActivity }: Props) {
  const { recruit, periodIsDefault, cohortState } = useRecruit(settings)
  const calm = useCalm()
  const wide = useWide()
  const phone = usePhone()
  const { blocks, ctf, projects, timeline, rollGo, latestNotice, covers, summary, allProjects, mix, ctfList, tracks, problemCount } = useHomeData()
  const projectRows = allProjects.slice(0, wide ? 3 : 2)
  // On a phone a station with nothing to show is not in the room (once its data has arrived); the numbers of the others close the gap.
  // While it loads, the station holds its space so nothing above the reader moves when the answer comes.
  const hideTerm = phone && summary.total === 0 && !timeline.isPending
  const hideWorks = phone && allProjects.length === 0 && !projects.isPending
  const holdTerm = phone && summary.total === 0 && timeline.isPending
  const holdWorks = phone && allProjects.length === 0 && projects.isPending
  const gone = [hideTerm ? 2 : -1, hideWorks ? 3 : -1]
  const shownNo = (i: number) => i - gone.filter((g) => g >= 0 && g < i).length
  const panes = studyPanes(tracks)
  const liveRows = summary.rows.filter((row) => row.status === 'live')
  const nextText = activity ? `${activity.title} · ${activity.live ? '진행 중' : activity.days === 0 ? '오늘' : `D-${activity.days}`}` : ''

  const year = new Date().getFullYear()
  const readout: [string, string][] = [
    ['창립', `${FOUNDED_YEAR}년 · ${year - FOUNDED_YEAR}주년`],
    ['모집', cohortState],
    ...(summary.total ? [['이번 학기', `${summary.term ? `${summary.term} · ` : ''}활동 ${summary.total}건`] as [string, string]] : []),
    ...(nextText ? [['다음', nextText] as [string, string]] : []),
    ...(settings.recruitRoom ? [['동아리방', settings.recruitRoom] as [string, string]] : []),
  ]

  const liveNow = liveRows[0]
  const nowItem = liveNow
    ? { title: liveNow.title, tag: STATUS_LABEL.live, meta: [liveNow.kind, liveNow.when].filter(Boolean).join(' · '), to: '/activities' }
    : activity ? { title: activity.title, tag: activity.live ? STATUS_LABEL.live : activity.days === 0 ? '오늘' : `D-${activity.days}`, meta: summary.term, to: '/activities#act-upcoming' } : null
  const featuredWork = [...allProjects].sort((a, b) => (b.images?.length ? 1 : 0) - (a.images?.length ? 1 : 0) || (Number(b.viewCount) || 0) - (Number(a.viewCount) || 0))[0]
  const featuredImage = projectImageHref(featuredWork?.images?.[0]?.url)
  const smap = studyMap()
  const trackById = new Map(tracks.map((t) => [t.id, t]))
  const figures: { key: string; value: number | null; label: string; hint: string; to: string }[] = [
    { key: 'problems', value: problemCount, label: '알고리즘 문제', hint: '브라우저에서 바로 채점', to: '/study/algorithms' },
    ...(ctfList.length ? [{ key: 'ctf', value: ctfList.length, label: 'CTF 문제', hint: `${new Set(ctfList.map((c) => c.category)).size}개 분야`, to: '/study/ctf' }] : ctf.isPending ? [{ key: 'ctf', value: null, label: 'CTF 문제', hint: ' ', to: '/study/ctf' }] : []),
    { key: 'tracks', value: tracks.length, label: '스터디 트랙', hint: `${tracks.reduce((n, t) => n + t.chapters, 0)}개 단원`, to: '/study' },
    ...(allProjects.length ? [{ key: 'apps', value: allProjects.length, label: '부원 앱', hint: `${mix.length}개 분야`, to: '/apps' }] : projects.isPending ? [{ key: 'apps', value: null, label: '부원 앱', hint: ' ', to: '/apps' }] : []),
  ]

  const board: { key: string; label: string; value: string; meta: string; to: string }[] = [
    { key: 'recruit', label: '모집', value: recruit.label, meta: settings.recruitCohort ? `${settings.recruitCohort}${periodIsDefault ? '' : ` · ${settings.recruitmentPeriod}`}` : periodIsDefault ? '' : settings.recruitmentPeriod, to: '/recruit' },
  ]
  if (activity) board.push({ key: 'next', label: '다음 일정', value: activity.live ? '진행 중' : activity.days === 0 ? '오늘' : `D-${activity.days}`, meta: activity.title, to: '/activities#act-upcoming' })
  else if (recentActivity) board.push({ key: 'recent', label: '최근 활동', value: shortDate(recentActivity.date), meta: recentActivity.title, to: '/activities#timeline' })
  if (latestNotice) board.push({ key: 'notice', label: '최근 공지', value: shortDate(latestNotice.createdAt) || '공지', meta: latestNotice.title, to: `/notices/${encodeURIComponent(latestNotice.id)}` })

  const facts: [string, string][] = ([
    ...(periodIsDefault ? [] : [['모집 기간', settings.recruitmentPeriod]]),
    ['회비', settings.recruitFee],
    ['동아리방', settings.recruitRoom],
  ] as [string, string][]).filter(([, value]) => value?.trim())
  const contacts = (settings.contactLinks ?? []).filter((link) => link?.label && /^(https?:|mailto:)/.test(link.href))

  const root = useRef<HTMLElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const backRef = useRef<HTMLDivElement | null>(null)
  const frontRef = useRef<HTMLDivElement | null>(null)
  const monRef = useRef<HTMLDivElement | null>(null)
  const view = useRef(newView())
  const { motion } = useReveal(root, calm)
  const stage = useStageRoom() && motion
  // The monitor is a different element on the stage than in the column, so the margin differs and the observer re-attaches.
  const nearJudgeCol = useNear(monRef, stage ? '1600px' : '700px')
  const [judgeOn, setJudgeOn] = useState(false)
  const nearJudge = stage ? judgeOn : nearJudgeCol
  const [active, setActive] = useState(0)
  const activeRef = useRef(0)
  const [seen, setSeen] = useState<Set<number>>(() => new Set([0]))
  const lastGo = useRef({ at: 0, i: -1 })

  // The camera. One rAF loop: scroll sets where the camera should be, the loop eases toward it, and each frame writes one transform
  // per layer (nothing else changes layout). The door leaf and the window's far view follow the camera.
  useEffect(() => {
    if (!stage) return
    const track = trackRef.current
    const stageEl = stageRef.current
    const back = backRef.current
    const front = frontRef.current
    if (!track || !stageEl || !back || !front) return
    const leaf = back.querySelector<SVGGElement>('.rm-leaf')
    const ext = back.querySelector<SVGGElement>('.rm-ext')
    const copy = front.querySelector<HTMLElement>('.rm-try__copy')
    let vw = 0
    let vh = 0
    let monH = 0
    let goal = 0
    let cur = 0
    let bump = 0.07
    let last = performance.now()
    let raf = 0
    const measure = () => {
      vw = stageEl.clientWidth
      vh = stageEl.clientHeight
      monH = monRef.current?.offsetHeight ?? 0
    }
    const readGoal = () => clamp(-track.getBoundingClientRect().top / vh, 0, ROUTE_AT.total)
    const apply = () => {
      const c = camAt(cur)
      const v = viewFor(c.cam, vw, vh, 1 + bump)
      const tf = `translate3d(${v.tx.toFixed(2)}px,${v.ty.toFixed(2)}px,0) scale(${v.u.toFixed(4)})`
      back.style.transform = tf
      front.style.transform = tf
      const open = clamp((c.cam.x - 800) / 700)
      if (leaf) leaf.style.transform = `scaleX(${(1 - open * 0.86).toFixed(3)})`
      if (copy) {
        // The copy beside the monitor gives way as the view pushes in on the screen.
        const o = 1 - clamp((c.cam.z - 1.08) / 0.2)
        copy.style.opacity = o.toFixed(2)
        copy.style.pointerEvents = o < 0.4 ? 'none' : ''
      }
      if (ext) ext.style.transform = `translateX(${((c.cam.x - 3330) * 0.1).toFixed(1)}px)`
      const lv = view.current
      lv.u = v.u
      lv.tx = v.tx
      lv.ty = v.ty
      lv.vw = vw
      lv.vh = vh
      const m = { x: PLACE.monitor.x * v.u + v.tx, y: PLACE.monitor.y * v.u + v.ty, w: PLACE.monitor.w * v.u, h: monH * v.u }
      lv.monitor = m.x + m.w > 0 && m.x < vw ? m : null
      if (c.station !== activeRef.current) {
        activeRef.current = c.station
        setActive(c.station)
        setSeen((prev) => (prev.has(c.station) ? prev : new Set(prev).add(c.station)))
        // The judge loads one stop before the workstation: the camera's clip hides it from any observer until it arrives.
        if (c.station >= 3) setJudgeOn(true)
      }
    }
    const tick = (now: number) => {
      raf = 0
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      cur += (goal - cur) * (1 - Math.exp(-dt * 11))
      if (Math.abs(goal - cur) < 0.0004) cur = goal
      bump *= Math.exp(-dt * 2.4)
      if (bump < 0.001) bump = 0
      apply()
      if (cur !== goal || bump) raf = requestAnimationFrame(tick)
    }
    const kick = () => {
      goal = readGoal()
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick) }
    }
    const onResize = () => { measure(); kick() }
    measure()
    goal = readGoal()
    cur = goal
    apply()
    kick()
    window.addEventListener('scroll', kick, { passive: true })
    window.addEventListener('resize', onResize)
    const ro = new ResizeObserver(() => { monH = monRef.current?.offsetHeight ?? 0; kick() })
    if (monRef.current) ro.observe(monRef.current)
    return () => {
      window.removeEventListener('scroll', kick)
      window.removeEventListener('resize', onResize)
      ro.disconnect()
      if (raf) cancelAnimationFrame(raf)
    }
  }, [stage])

  const onPointerMove = (event: React.PointerEvent) => {
    if (!motion) return
    view.current.px = event.clientX / window.innerWidth
    view.current.py = event.clientY / window.innerHeight
    const card = (event.target as Element).closest<HTMLElement>('.rm-pin, .rm-card, .rm-readout > div, .rm-figures a')
    if (!card) return
    const box = card.getBoundingClientRect()
    card.style.setProperty('--mx', `${Math.round((event.clientX - box.left) / (view.current.u || 1))}px`)
    card.style.setProperty('--my', `${Math.round((event.clientY - box.top) / (view.current.u || 1))}px`)
  }

  /** Move the camera to a station by scrolling to its place on the track. */
  const goToStation = useCallback((i: number, behavior: ScrollBehavior = 'smooth') => {
    const track = trackRef.current
    if (!track) return
    const now = performance.now()
    if (lastGo.current.i === i && now - lastGo.current.at < 700) return
    lastGo.current = { at: now, i }
    const top = window.scrollY + track.getBoundingClientRect().top
    window.scrollTo({ top: Math.round(top + stationAt(i) * window.innerHeight), behavior })
  }, [])
  const goTo = (id: string) => (event: React.MouseEvent) => {
    event.preventDefault()
    const i = STATIONS.findIndex((s) => s.id === id)
    if (stage) {
      goToStation(i)
      if (event.detail === 0) document.getElementById(id)?.querySelector<HTMLElement>('h1, h2')?.focus({ preventScroll: true })
    } else {
      const target = document.getElementById(id)
      target?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
      if (event.detail === 0) target?.querySelector<HTMLElement>('h1, h2')?.focus({ preventScroll: true })
    }
  }
  /** Click on a thing in the room: go to the station it belongs to. */
  const onStageClick = (event: React.MouseEvent) => {
    const go = (event.target as Element).closest<HTMLElement | SVGElement>('[data-go]')
    if (!go) return
    const i = STATIONS.findIndex((s) => s.id === go.getAttribute('data-go'))
    if (i >= 0) goToStation(i)
  }
  /** Keyboard focus that lands in a station brings the view there. */
  const onStationFocus = (event: React.FocusEvent) => {
    const st = (event.target as Element).closest<HTMLElement>('[data-st], [data-near]')
    if (!st) return
    const i = Number(st.dataset.st ?? st.dataset.near)
    if (i !== activeRef.current) goToStation(i)
  }

  const at = (box: { x: number; y: number; w: number; h?: number }): React.CSSProperties | undefined => (stage ? { left: box.x, top: box.y, width: box.w, ...(box.h ? { height: box.h } : {}) } : undefined)
  // Wide and still (lite, reduced motion): the door picture is cropped to the door and its plate and sits beside the opening text.
  const art = (i: number) => (!stage ? <div className={`rm-banner${i === 0 && wide ? ' rm-banner--door' : ''}`} aria-hidden="true"><StationArt index={i} tight={i === 0 && wide} /></div> : null)
  const run = motion
  const termRows = summary.rows.slice(0, stage ? 5 : 6)
  const termChunks = phone ? [termRows.slice(0, 3), termRows.slice(3, 6)].filter((c) => c.length) : [termRows]
  const cardAt = (i: number): React.CSSProperties => stage
    ? { left: SCREENS[i].x + 12 - PLACE.works.x, top: SCREENS[i].y + 34 - PLACE.works.y, width: SCREENS[i].w - 24, height: SCREENS[i].h - 46 }
    : ({ '--i': i } as React.CSSProperties)
  const num = (n: number) => <p className="rm-label" aria-hidden="true"><Count to={shownNo(n)} run={run} pad={2} prefix="rm" /></p>

  const shelfDots = ({ index, count, go }: { index: number; count: number; go: (to: number) => void }) => (
    <div className="rm-dots">
      <button type="button" onClick={() => go(index - 1)} disabled={index === 0} aria-label="이전 칸">‹</button>
      <span aria-hidden="true">{Array.from({ length: count }, (_, k) => <i key={k} data-on={k === index ? '' : undefined} />)}<b>{String(index + 1).padStart(2, '0')}/{String(count).padStart(2, '0')}</b></span>
      <button type="button" onClick={() => go(index + 1)} disabled={index === count - 1} aria-label="다음 칸">›</button>
    </div>
  )

  const doorEl = (
    <header id="rm-door" data-st={0} className="rm-st rm-st--door" style={at(PLACE.door)}>
      {art(0)}
      <p className="rm-label rm-opening__label">{settings.homeHeroTitle} / {settings.semesterLabel}</p>
      <p className="rm-opening__mark" aria-hidden="true"><Letters text="COM’s" /></p>
      <h1>{String(settings.homeHeroCopy ?? '').split('\n').map((line, i, all) => <span key={i} className="rm-hline">{line}{i < all.length - 1 ? '\n' : ''}</span>)}</h1>
      <div className="rm-actions">
        <Link className="apple-action-primary" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
        <Link className="apple-action-secondary" to="/activities">활동 둘러보기</Link>
      </div>
      <dl className="rm-readout" aria-label="동아리 현재 상태">
        {readout.map(([term, value], i) => <div key={term} data-keep={term === '모집' || term === '동아리방' ? '' : undefined} style={{ '--i': i } as React.CSSProperties}><dt>{term}</dt><dd><Settle text={value} run={motion} prefix="rm" /></dd></div>)}
      </dl>
      {member && <div className="rm-member"><RoomNowCard /></div>}
    </header>
  )

  const nowEl = (
    <section id="rm-now" data-st={1} className="rm-st rm-st--now" style={at(PLACE.now)} aria-labelledby="rm-now-h">
      {art(1)}
      <div className="rm-head">{num(1)}<h2 id="rm-now-h" tabIndex={-1}>지금</h2></div>
      <div className="rm-pins">
        {nowItem && (
          <Link className="rm-pin rm-pin--now" to={nowItem.to}>
            <span className="rm-label">지금 하는 일</span>
            <b className="rm-pin__tag">{nowItem.tag}</b>
            <strong>{nowItem.title}</strong>
            {nowItem.meta && <small>{nowItem.meta}</small>}
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        )}
        {featuredWork && (
          <Link className="rm-pin rm-pin--work" to={`/apps/${featuredWork.id}`}>
            {featuredImage && <img src={featuredImage} alt="" loading="lazy" decoding="async" width={640} height={400} />}
            <span className="rm-label">부원 작품{featuredWork.madeBy ? ` · ${featuredWork.madeBy}` : ''}</span>
            <strong>{featuredWork.title}</strong>
            {featuredWork.description && <small>{featuredWork.description}</small>}
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        )}
        <ul className="rm-board" data-n={board.length}>
          {board.map((item) => (
            <li key={item.key}>
              <Link to={item.to}>
                <span className="rm-label">{item.label}</span>
                <strong>{item.value}</strong>
                {item.meta && <small>{item.meta}</small>}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )

  const termEl = (
    <section id="rm-term" data-st={2} className="rm-st rm-st--term rm-st--paper" style={at(PLACE.term)} aria-labelledby="rm-term-h">
      {art(2)}
      <div className="rm-head">{num(2)}<h2 id="rm-term-h" tabIndex={-1}>이번 학기</h2></div>
      {holdTerm ? <div className="rm-hold" aria-hidden="true" /> : summary.total === 0 ? (
        <p className="rm-empty">공개된 활동 기록이 올라오면 이곳에 나타납니다.</p>
      ) : (
        <div className={`rm-term__grid${covers.length > 0 ? ' rm-term__grid--photos' : ''}`}>
          <div>
            <p className="rm-label rm-term__label">{summary.term ? `${summary.term} · ` : ''}활동 {summary.total}개</p>
            {termChunks.length > 1 ? (
              <Shelf className="rm-shelf" label="이번 학기 활동" calm={calm} panes={termChunks.map((rows, k) => ({ key: String(k), label: `${k + 1}`, node: (
            <ol className="rm-rows" aria-label="이번 학기 활동">
              {rows.map((row, i) => (
                <li key={row.id} data-s={row.status} style={{ '--i': i } as React.CSSProperties}>
                  <Link to="/activities">
                    <span className="rm-status">{STATUS_LABEL[row.status]}</span>
                    <strong>{row.title}</strong>
                    <small>{[row.kind, row.when].filter(Boolean).join(' · ')}</small>
                  </Link>
                </li>
              ))}
            </ol>
              ) }))} hint={shelfDots} />
            ) : (
            <ol className="rm-rows" aria-label="이번 학기 활동">
              {termChunks[0].map((row, i) => (
                <li key={row.id} data-s={row.status} style={{ '--i': i } as React.CSSProperties}>
                  <Link to="/activities">
                    <span className="rm-status">{STATUS_LABEL[row.status]}</span>
                    <strong>{row.title}</strong>
                    <small>{[row.kind, row.when].filter(Boolean).join(' · ')}</small>
                  </Link>
                </li>
              ))}
            </ol>
            )}
            <p className="rm-more"><Link to="/activities">활동 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
          </div>
          {covers.length > 0 && (
            <ul className="rm-photos" aria-label="활동 사진첩">
              {covers.slice(0, 3).map((album: AlbumSummary) => (
                <li key={album.id}>
                  <Link to={`/albums/${album.id}`}>
                    <img src={photoUrl(album.coverPhotoId as number, 'thumb')} alt="" loading="lazy" decoding="async" width={480} height={360} />
                    <span>{album.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )

  const worksEl = (
    <section id="rm-works" data-st={3} className="rm-st rm-st--works" style={at(PLACE.works)} aria-labelledby="rm-works-h">
      {art(3)}
      <div className="rm-head">{num(3)}<h2 id="rm-works-h" tabIndex={-1}>부원 작품</h2>
        {mix.length > 0 && <p className="rm-mix">{mix.slice(0, 4).map((m) => <span key={m.key}>{m.name} <b>{m.count}</b></span>)}</p>}
        {allProjects.length > 0 && <p className="rm-more"><Link to="/apps">{`부원 앱 ${allProjects.length}개 전체 보기`}<ArrowRight size={15} aria-hidden="true" /></Link></p>}
      </div>
      {holdWorks ? <div className="rm-hold" aria-hidden="true" /> : projectRows.length === 0 ? (
        <p className="rm-empty">공개된 부원 프로젝트가 올라오면 이곳에 나타납니다.</p>
      ) : (
        <ul className="rm-cards">
          {projectRows.map((row, i) => {
            const image = projectImageHref(row.images?.[0]?.url)
            const href = safeProjectLinkUrl(row.linkUrl)
            return (
              <li key={row.id} className="rm-card" data-img={image ? '' : undefined} style={cardAt(i)}>
                {image && <Link to={`/apps/${row.id}`} className="rm-card__img" tabIndex={-1} aria-hidden="true"><img src={image} alt="" loading="lazy" decoding="async" width={640} height={400} /></Link>}
                <div className="rm-card__body">
                  <span className="rm-label">{row.eyebrow || row.category || '프로젝트'}</span>
                  <h3><Link to={`/apps/${row.id}`}>{row.title}</Link></h3>
                  {row.description && <p>{row.description}</p>}
                  <div className="rm-card__meta">
                    {href ? <a href={href} target="_blank" rel="noreferrer noopener">{projectAddressLabel(row.linkUrl, row.displayUrl)}<ArrowUpRight size={14} aria-hidden="true" /></a> : <span />}
                    {row.madeBy && <small>{row.madeBy}</small>}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )

  const tryEl = (
    <section id="rm-try" data-st={4} className="rm-st rm-st--try" style={at(PLACE.try)} aria-labelledby="rm-try-h">
      {art(4)}
      <div className="rm-try__copy">
        <div className="rm-head">{num(4)}<h2 id="rm-try-h" tabIndex={-1}>직접 풀어 보기</h2></div>
        <p className="rm-lede">코드를 고치고 제출하면 {CASE_SIZES.length}개 테스트 케이스(최대 N={Math.max(...CASE_SIZES).toLocaleString('ko-KR')}, 케이스당 1,000 ms)가 이 브라우저 안에서 채점됩니다. 서버를 거치지 않고, 격리된 실행기가 케이스마다 새로 돌아갑니다.</p>
        <p className="rm-more rm-try__all"><Link className="rm-link" to="/study/algorithms">알고리즘 문제 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
      </div>
      <div className="rm-monitor" ref={monRef} style={stage ? { left: PLACE.monitor.x - PLACE.try.x, top: PLACE.monitor.y - PLACE.try.y, width: PLACE.monitor.w } : undefined}>
        <div className="rm-monitor__bezel">
          {wide && nearJudge ? (
            <Suspense fallback={<JudgeStill compact={false} prefix="rm" />}><RoomJudge auto={motion} prefix="rm" /></Suspense>
          ) : (
            <JudgeStill compact={!wide} prefix="rm" />
          )}
          <p className="rm-monitor__more"><Link to="/study/algorithms">알고리즘 문제 전체 보기<ArrowRight size={14} aria-hidden="true" /></Link></p>
        </div>
        <div className="rm-monitor__neck" aria-hidden="true" />
        <div className="rm-monitor__foot" aria-hidden="true" />
      </div>
    </section>
  )

  const learnEl = (
    <section id="rm-learn" data-st={5} className="rm-st rm-st--learn rm-st--paper" style={at(PLACE.learn)} aria-labelledby="rm-learn-h">
      {art(5)}
      <div className="rm-head">{num(5)}<h2 id="rm-learn-h" tabIndex={-1}>배울 것</h2></div>
      {phone ? (
        <Shelf className="rm-shelf rm-shelf--books" label="분야별 스터디 트랙" calm={calm} hint={shelfDots} panes={panes.map((p) => ({
          key: p.id,
          label: p.title,
          node: (
            <div className="rm-pane">
              <p className="rm-pane__head"><strong>{p.title}</strong><span className="rm-label">{p.total}</span></p>
              <ul aria-label={`${p.title} 트랙`}>
                {p.shown.map((t) => (
                  <li key={t.id}>
                    <Link to={`/study/${t.id}`}>
                      <i className="rm-star" aria-hidden="true" />
                      <strong>{t.title}</strong>
                      <span className="rm-label">{t.chapters}단원</span>
                      {t.after.length > 0 && <span className="rm-sr">, 먼저 {t.after.join(', ')}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="rm-more"><Link to="/study">{p.title} {p.total}개 모두 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
            </div>
          ),
        }))} />
      ) : (
      <div className="rm-const">
        <svg viewBox={`0 0 ${MAP_ASPECT[0]} ${MAP_ASPECT[1]}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <defs><marker id="rm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1.5 10 5 0 8.5z" /></marker></defs>
          {smap.edges.map((e, k) => {
            const a = smap.pos[e.from]
            const b = smap.pos[e.to]
            const x1 = (a.x * MAP_ASPECT[0]) / 100
            const y1 = (a.y * MAP_ASPECT[1]) / 100
            const x2 = (b.x * MAP_ASPECT[0]) / 100
            const y2 = (b.y * MAP_ASPECT[1]) / 100
            const sx = Math.sign(x2 - x1)
            const sy = Math.sign(y2 - y1)
            const flat = Math.abs(x2 - x1) < 30
            const d = flat ? `M${x1} ${y1 + sy * 14}L${x2} ${y2 - sy * 14}` : `M${x1 + sx * 14} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2 - sx * 16} ${y2}`
            return <path key={k} className="rm-edge" data-cross={e.cross || undefined} style={{ '--k': k } as React.CSSProperties} pathLength={1} d={d} />
          })}
        </svg>
        <ul className="rm-tracks" aria-label="스터디 트랙과 권장 순서">
          {smap.groups.map((g) => (
            <Fragment key={g.id}>
              <li className="rm-gl" style={{ left: `${g.x}%`, top: `${g.y}%` }}><span className="rm-label">{g.title}</span></li>
              {g.courses.map((id) => {
                const t = trackById.get(id)
                const pt = smap.pos[id]
                if (!t || !pt) return null
                const i = tracks.indexOf(t)
                const after = smap.edges.filter((e) => e.to === id).map((e) => trackById.get(e.from)?.title).filter(Boolean)
                return (
                  <li key={id} style={{ left: `${pt.x}%`, top: `${pt.y}%`, '--i': i } as React.CSSProperties}>
                    <Link to={`/study/${t.id}`}>
                      <i className="rm-star" aria-hidden="true" />
                      <strong>{t.title}</strong>
                      <span className="rm-label">{t.chapters}단원</span>
                      {after.length > 0 && <span className="rm-sr">, 먼저 {after.join(', ')}</span>}
                    </Link>
                  </li>
                )
              })}
            </Fragment>
          ))}
        </ul>
      </div>
      )}
      <ul className="rm-figures" aria-label="COM’s에서 할 수 있는 것">
        {figures.map((f) => (
          <li key={f.key} data-pending={f.value === null ? '' : undefined} aria-hidden={f.value === null ? true : undefined}>
            <Link to={f.to} tabIndex={f.value === null ? -1 : undefined}>
              <b className="rm-figures__n">{f.value === null ? '00' : <Count to={f.value} run={motion} wait={!rollGo} prefix="rm" />}</b>
              <span className="rm-figures__label">{f.label}</span>
              <small>{f.hint}</small>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )

  const joinEl = (
    <section id="rm-join" data-st={6} className="rm-st rm-st--join rm-st--paper" style={at(PLACE.join)} aria-labelledby="rm-join-h">
      {art(6)}
      <div className="rm-head">{num(6)}<h2 id="rm-join-h" tabIndex={-1}>함께하려면</h2></div>
      <p className="rm-join__state">{cohortState}</p>
      {(facts.length > 0 || contacts.length > 0) && (
        <dl className="rm-facts">
          {facts.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
          {contacts.length > 0 && <div><dt>문의</dt><dd>{contacts.map((link) => <a key={link.href} href={link.href}>{link.label}</a>)}</dd></div>}
        </dl>
      )}
      <div className="rm-actions">
        <Link className="apple-action-primary" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
        <Link className="apple-action-secondary" to="/recruit-notice">모집 공지 보기</Link>
      </div>
      {periodIsDefault && settings.recruitmentPeriod && <p className="rm-join__note">{settings.recruitmentPeriod}</p>}
    </section>
  )

  // Optional things in the room (shown only when the kit has data for them; otherwise the object is not in the room at all).
  const { cohorts, hackathon, records, notices: noteRows, albums: albumBlock, sponsors } = blocks
  const nearNum = (n: number) => ({ 'data-near': n }) as const
  const plaqueEl = cohorts && (
    <Link className="rm-thing rm-thing--plaque" to={cohorts.to} {...nearNum(0)} style={at({ x: 1306, y: 548, w: 214 })}>
      <b>{cohorts.founded} 창립</b>
      <span>{cohorts.oldest}기–{cohorts.newest}기</span>
      <span>{cohorts.generations}개 기수</span>
      <span>부원 {cohorts.members}명</span>
    </Link>
  )
  const stringEl = albumBlock && (
    <div className="rm-thing rm-thing--string" role="group" aria-label="동아리 사진" {...nearNum(0)} style={at({ x: 180, y: 60, w: 700 })}>
      {albumBlock.photos.slice(0, stage ? 5 : 6).map((photo, i) => (
        <Link key={photo.photoId} to={photo.to} className="rm-polaroid" style={{ '--i': i } as React.CSSProperties}>
          <img src={photoUrl(photo.photoId, 'thumb')} alt="" loading="lazy" decoding="async" width={160} height={120} />
          <span>{photo.title}</span>
        </Link>
      ))}
    </div>
  )
  const posterEl = hackathon && (
    <Link className="rm-thing rm-thing--poster" to={hackathon.to} {...nearNum(1)} style={at({ x: 1668, y: 214, w: 124 })}>
      <small>해커톤</small>
      <strong>{hackathon.title}</strong>
      {hackathon.state && <em>{hackathon.state}</em>}
    </Link>
  )
  const notesEl = noteRows && (
    <ul className="rm-thing rm-thing--notes" aria-label="공지" {...nearNum(1)} style={at({ x: 1668, y: 360, w: 124 })}>
      {noteRows.map((n) => <li key={n.id}><Link to={n.to}><strong>{n.title}</strong>{n.date && <small>{shortDate(n.date)}</small>}</Link></li>)}
    </ul>
  )
  const shelfEl = records && (
    <div className="rm-thing rm-thing--shelf" {...nearNum(6)} style={at({ x: 8200, y: 250, w: 180 })}>
      <p>기록 {records.total}건</p>
      <ul>{records.latest.map((r) => <li key={r.id}><Link to={records.to}><strong>{r.title}</strong>{r.date && <small>{shortDate(r.date)}</small>}</Link></li>)}</ul>
    </div>
  )
  const thanksEl = sponsors && (
    <div className="rm-thing rm-thing--thanks" {...nearNum(6)} style={at({ x: 8200, y: 670, w: 200 })}>
      <Link to={sponsors.to}>후원해 주신 {sponsors.count}곳, 고맙습니다</Link>
      <ul>{sponsors.sponsors.slice(0, 4).map((sp) => <li key={sp.name}>{sp.href ? <a href={sp.href} rel="noopener noreferrer" target="_blank">{sp.name}</a> : sp.name}</li>)}</ul>
    </div>
  )

  const stations = <>{doorEl}{plaqueEl}{stringEl}{nowEl}{posterEl}{notesEl}{hideTerm ? null : termEl}{hideWorks ? null : worksEl}{tryEl}{learnEl}{shelfEl}{thanksEl}{joinEl}</>

  return (
    <main className="rm-scroll theme-home" ref={root} data-motion={motion ? 'on' : undefined} data-stage={stage ? 'on' : undefined} data-station={STATIONS[active].id} onPointerMove={onPointerMove}>
      {stage ? (
        <div className="rm-track" ref={trackRef} style={{ '--rm-run': ROUTE_AT.total } as React.CSSProperties}>
          <div className="rm-stage" ref={stageRef} onClick={onStageClick}>
            <div className="rm-cam" ref={backRef} aria-hidden="true"><RoomWorld seen={STATIONS.map((_, i) => seen.has(i))} /></div>
            <RoomLight view={view} calm={calm} host={stageRef} watch={root} />
            <div className="rm-cam rm-cam--front" ref={frontRef} onFocusCapture={onStationFocus}>{stations}</div>
            <nav className="rm-map" aria-label="403호 안내도">
              <RoomPlan />
              <ol>
                {STATIONS.slice(1).map((s, i) => (
                  <li key={s.id} style={{ left: PLAN_AT[i][0] - 22, top: PLAN_AT[i][1] - 22 }}>
                    <a href={`#${s.id}`} onClick={goTo(s.id)} aria-current={active === i + 1 ? 'location' : undefined} aria-label={`${i + 1}. ${s.label}`}>
                      <span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                    </a>
                  </li>
                ))}
              </ol>
              <p className="rm-map__now" aria-hidden="true">{active > 0 ? STATIONS[active].label : ''}</p>
              <a className="rm-map__door" href="#rm-door" onClick={goTo('rm-door')}>문으로 돌아가기</a>
            </nav>
          </div>
        </div>
      ) : (
        <div className="rm-inner">
          {doorEl}{plaqueEl}{stringEl}
          {nowEl}{posterEl}{notesEl}{hideTerm ? null : termEl}{hideWorks ? null : worksEl}{tryEl}{learnEl}{shelfEl}{thanksEl}{joinEl}
          <p className="rm-wordmark" aria-hidden="true">COM’s</p>
        </div>
      )}
    </main>
  )
}
