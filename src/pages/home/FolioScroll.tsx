import { Fragment, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { defaultSiteSettings, type SiteSettings } from '../../services/siteSettingsApi'
import { listPublicNotices } from '../../services/noticeApi'
import { listAlbums, photoUrl, type AlbumSummary } from '../../services/albumApi'
import { listClubActivityTimeline } from '../../services/clubActivityApi'
import { listClubProjects } from '../../services/clubProjectApi'
import { listCtfChallenges } from '../../services/ctfApi'
import { STUDIES } from '../study/studies'
import { studyOutline } from '../study/studyOutline'
import { numberedProblemCount } from '../study/exercises/problemIndex'
import { useRecruitClock } from '../../hooks/useRecruitClock'
import { useCalm } from '../../hooks/useCalm'
import { recruitState } from '../../utils/recruitState'
import { numberedProblemPath } from '../study/exercises/problemNumbers'
import { CASE_SIZES, LIVE_PROBLEM_NUMBER, STARTER } from '../study/exercises/liveJudge/judgeCases'
import { projectAddressLabel, projectImageHref, safeProjectLinkUrl } from '../../utils/appProjectUrls'
import { FOLIO_SCROLL_SECTIONS, FOUNDED_YEAR, MAP_ASPECT, projectMix, STATUS_LABEL, studyMap, summarizeTimeline } from './folioScrollData'
import RoomNowCard from './RoomNowCard'
import FolioField from './FolioField'

// The scroll-type home of the folio theme (folio + home layout "scenes"). One dark surface, one accent, one left edge.
// Every block is real: the site settings, the public timeline, notices, albums and projects a visitor may read, and one
// working piece (a code judge that runs in this browser). A block with nothing to show says so instead of inventing content.

const FolioJudge = lazy(() => import('./FolioJudge'))

type Props = {
  member: boolean
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
}

const dateFormat = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' })
function shortDate(value?: string | null) {
  const time = value ? Date.parse(value) : NaN
  return Number.isFinite(time) ? dateFormat.format(time) : ''
}

const WIDE = '(min-width: 700px)'
function useWide() {
  const [wide, setWide] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(WIDE).matches)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(WIDE)
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

/** True once the element has come within `margin` of the viewport; stays true. */
function useNear(ref: React.RefObject<Element | null>, margin: string) {
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (near || !el) return
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setNear(true); io.disconnect() } }, { rootMargin: margin })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, margin, near])
  return near
}

/** A number that settles once, when its section is first seen. The final number is always in the page (sizer + screen reader text), so nothing moves. */
function Count({ to, run, pad = 0, wait = false }: { to: number; run: boolean; pad?: number; wait?: boolean }) {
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
    <span className="fs-num">
      <span className="fs-num__sizer" aria-hidden="true">{text(to)}</span>
      <span className="fs-num__live" aria-hidden="true">{text(run ? shown : to)}</span>
      <span className="fs-sr">{text(to)}</span>
    </span>
  )
}

/** Digits inside a readout string count up like an instrument switching on; the text itself is never different. */
function Settle({ text, run }: { text: string; run: boolean }) {
  return <>{text.split(/(\d+)/).map((part, i) => (/^\d+$/.test(part) && part.length < 7 && !part.startsWith('0') ? <Count key={i} to={Number(part)} run={run} /> : part))}</>
}

function Letters({ text }: { text: string }) {
  return <>{[...text].map((ch, i) => <span key={i} className="fs-letter" style={{ '--i': i } as React.CSSProperties}>{ch}</span>)}</>
}

function Rule() {
  return <span className="fs-rule" aria-hidden="true" />
}

function JudgeStill({ compact }: { compact: boolean }) {
  // On a phone the panel is one short example with a way into the real problem, not a long read-only listing.
  const lines = STARTER.trimEnd().split('\n').slice(0, compact ? 7 : undefined)
  return (
    <div className="fs-judge" data-state="still" data-compact={compact || undefined}>
      <div className="fs-judge__bar">
        <code>solution.js</code>
        <Link className="fs-judge__prob" to={numberedProblemPath(LIVE_PROBLEM_NUMBER)}><code>{LIVE_PROBLEM_NUMBER}</code><span>가장 긴 증가하는 부분 수열</span></Link>
      </div>
      <div className="fs-judge__body">
        <pre className="fs-judge__code" aria-label="풀이 코드 예시"><code>{lines.map((line, i) => <span key={i} className="fs-line" data-n={i + 1}>{line}{'\n'}</span>)}</code></pre>
        {compact ? (
          <div className="fs-judge__open">
            <p>제출하면 테스트 케이스 {CASE_SIZES.length}개를 이 브라우저 안에서 채점합니다.</p>
            <Link className="apple-action-primary" to={numberedProblemPath(LIVE_PROBLEM_NUMBER)}>문제 열기<ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
        ) : (
          <div className="fs-judge__panel">
            <p className="fs-judge__head">테스트 케이스 {CASE_SIZES.length}개</p>
            <ol className="fs-cases">
              {CASE_SIZES.map((n, i) => <li key={i} className="fs-case" data-c="idle"><b>{i + 1}</b><span>N={n.toLocaleString('ko-KR')}</span><em className="fs-bar"><i /></em><code>대기</code></li>)}
            </ol>
            <p className="fs-judge__verdict">제출하면 이 브라우저 안에서 채점합니다.</p>
          </div>
        )}
      </div>
    </div>
  )
}

export default function FolioScroll({ member, settings, activity, recentActivity }: Props) {
  useRecruitClock(settings)
  const recruit = recruitState(settings)
  const calm = useCalm()
  const wide = useWide()
  const root = useRef<HTMLElement | null>(null)
  const tryRef = useRef<HTMLDivElement | null>(null)
  const nearJudge = useNear(tryRef, '700px 0px')
  const [active, setActive] = useState<string>(FOLIO_SCROLL_SECTIONS[0].id)
  const [seen, setSeen] = useState<Set<string>>(() => new Set())
  const [motion, setMotion] = useState(false)
  const motionRef = useRef(false)
  const wideRef = useRef(wide)
  useEffect(() => { motionRef.current = motion; wideRef.current = wide })

  const notices = useQuery({ queryKey: ['home', 'folio-notices'], queryFn: listPublicNotices, retry: false, refetchOnWindowFocus: false })
  const albums = useQuery({ queryKey: ['home', 'folio-albums'], queryFn: () => listAlbums(), retry: false, refetchOnWindowFocus: false })
  const timeline = useQuery({ queryKey: ['home', 'activity-timeline'], queryFn: async () => { const items = await listClubActivityTimeline(); return Array.isArray(items) ? items : [] }, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false })
  const projects = useQuery({ queryKey: ['home', 'folio-projects'], queryFn: listClubProjects, retry: false, refetchOnWindowFocus: false })

  const ctf = useQuery({ queryKey: ['home', 'folio-ctf'], queryFn: listCtfChallenges, retry: false, refetchOnWindowFocus: false })
  // The four numerals roll together: the figures that need the API wait for it, but only for a short window.
  const [rollWindowOver, setRollWindowOver] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => setRollWindowOver(true), 700)
    return () => window.clearTimeout(id)
  }, [])
  const figuresSettled = !ctf.isPending && !projects.isPending
  const rollGo = figuresSettled || rollWindowOver

  const latestNotice = (Array.isArray(notices.data) ? notices.data : [])[0] as { id: number | string; title: string; createdAt?: string } | undefined
  const publicAlbums = (albums.data ?? []).filter((a: AlbumSummary) => a.publicAlbum)
  const covers = publicAlbums.filter((a: AlbumSummary) => a.coverPhotoId).slice(0, 4)
  const photoTotal = publicAlbums.reduce((sum: number, a: AlbumSummary) => sum + (Number(a.photoCount) || 0), 0)
  const summary = summarizeTimeline(timeline.data)
  const allProjects = Array.isArray(projects.data) ? projects.data : []
  const mix = projectMix(allProjects)
  const mixMax = Math.max(1, ...mix.map((m) => m.count))
  const projectRows = allProjects.slice(0, wide ? 4 : 2) as { id: number; title: string; eyebrow?: string; category?: string; description?: string; madeBy?: string; displayUrl?: string; linkUrl?: string; images?: { id: number; url: string }[] }[]

  // The settings default sentence is not a fact about this semester: show the recruiting state instead, and the sentence only once, at the end.
  const periodIsDefault = !settings.recruitmentPeriod?.trim() || settings.recruitmentPeriod === defaultSiteSettings.recruitmentPeriod
  const cohortState = `${settings.recruitCohort ? `${settings.recruitCohort} ` : ''}${recruit.label}`.trim()
  const nextText = activity ? `${activity.title} · ${activity.live ? '진행 중' : activity.days === 0 ? '오늘' : `D-${activity.days}`}` : ''
  const liveRows = summary.rows.filter((row) => row.status === 'live')

  const year = new Date().getFullYear()
  const readout: [string, string][] = [
    ['창립', `${FOUNDED_YEAR}년 · ${year - FOUNDED_YEAR}주년`],
    ['모집', cohortState],
    ...(summary.total ? [['이번 학기', `${summary.term ? `${summary.term} · ` : ''}활동 ${summary.total}건`] as [string, string]] : []),
    ...(nextText ? [['다음', nextText] as [string, string]] : []),
    ...(settings.recruitRoom ? [['동아리방', settings.recruitRoom] as [string, string]] : []),
  ]

  const ctfList = Array.isArray(ctf.data) ? ctf.data : []
  // The first screen after the opening is what the club is doing now: one current activity and one member work, both from real data.
  const liveNow = liveRows[0]
  const nowItem = liveNow
    ? { title: liveNow.title, tag: STATUS_LABEL.live, meta: [liveNow.kind, liveNow.when].filter(Boolean).join(' · '), to: '/activities' }
    : activity ? { title: activity.title, tag: activity.live ? STATUS_LABEL.live : activity.days === 0 ? '오늘' : `D-${activity.days}`, meta: summary.term, to: '/activities#act-upcoming' } : null
  const featuredWork = ([...allProjects] as typeof projectRows).sort((a, b) => (b.images?.length ? 1 : 0) - (a.images?.length ? 1 : 0) || (Number((b as { viewCount?: number }).viewCount) || 0) - (Number((a as { viewCount?: number }).viewCount) || 0))[0]
  const featuredImage = projectImageHref(featuredWork?.images?.[0]?.url)
  const tracks = STUDIES.map((study) => ({ id: study.id, title: study.title, chapters: studyOutline[study.id]?.length ?? 0 }))
  // Each number comes from its own source; a number that is not available yet or not at all is left out of the band.
  const smap = studyMap()
  const trackById = new Map(tracks.map((t) => [t.id, t]))
  // The two API-backed figures keep their place (hidden) while the request is in flight, so a late answer never moves the others.
  const figures: { key: string; value: number | null; label: string; hint: string; to: string }[] = [
    { key: 'problems', value: numberedProblemCount, label: '알고리즘 문제', hint: '브라우저에서 바로 채점', to: '/study/algorithms' },
    ...(ctfList.length ? [{ key: 'ctf', value: ctfList.length, label: 'CTF 문제', hint: `${new Set(ctfList.map((c) => c.category)).size}개 분야`, to: '/study/ctf' }] : ctf.isPending ? [{ key: 'ctf', value: null, label: 'CTF 문제', hint: '\u00a0', to: '/study/ctf' }] : []),
    { key: 'tracks', value: tracks.length, label: '스터디 트랙', hint: `${tracks.reduce((n, t) => n + t.chapters, 0)}개 단원`, to: '/study' },
    ...(allProjects.length ? [{ key: 'apps', value: allProjects.length, label: '부원 앱', hint: `${mix.length}개 분야`, to: '/apps' }] : projects.isPending ? [{ key: 'apps', value: null, label: '부원 앱', hint: '\u00a0', to: '/apps' }] : []),
  ]

  const board: { key: string; label: string; value: string; meta: string; to: string }[] = [
    { key: 'recruit', label: '모집', value: recruit.label, meta: settings.recruitCohort ? `${settings.recruitCohort}${periodIsDefault ? '' : ` · ${settings.recruitmentPeriod}`}` : periodIsDefault ? '' : settings.recruitmentPeriod, to: '/recruit' },
  ]
  if (activity) board.push({ key: 'next', label: '다음 일정', value: activity.live ? '진행 중' : activity.days === 0 ? '오늘' : `D-${activity.days}`, meta: activity.title, to: '/activities#act-upcoming' })
  else if (liveRows.length) board.push({ key: 'live', label: '진행 중', value: `${liveRows.length}개 활동`, meta: liveRows.slice(0, 2).map((row) => row.title).join(' · ') + (liveRows.length > 2 ? ` 외 ${liveRows.length - 2}` : ''), to: '/activities' })
  else if (recentActivity) board.push({ key: 'recent', label: '최근 활동', value: shortDate(recentActivity.date), meta: recentActivity.title, to: '/activities#timeline' })
  if (latestNotice) board.push({ key: 'notice', label: '최근 공지', value: shortDate(latestNotice.createdAt) || '공지', meta: latestNotice.title, to: `/notices/${encodeURIComponent(latestNotice.id)}` })

  // The recruit state is said once, large, in 05; the table carries only what that line does not say.
  const facts: [string, string][] = ([
    ...(periodIsDefault ? [] : [['모집 기간', settings.recruitmentPeriod]]),
    ['회비', settings.recruitFee],
    ['동아리방', settings.recruitRoom],
  ] as [string, string][]).filter(([, value]) => value?.trim())
  const contacts = (settings.contactLinks ?? []).filter((link) => link?.label && /^(https?:|mailto:)/.test(link.href))

  // Motion is switched on only when it is allowed and observable; without it the page is already in its finished state.
  useLayoutEffect(() => {
    const el = root.current
    if (!el || calm || typeof IntersectionObserver === 'undefined') return
    const visible = new Set<string>()
    for (const section of el.querySelectorAll<HTMLElement>('[data-fs-section]')) {
      if (section.getBoundingClientRect().top < window.innerHeight) visible.add(section.id)
    }
    setSeen(visible)
    setMotion(true)
    return () => setMotion(false)
  }, [calm])

  // One scroll loop, reads first and writes after: the page progress, which section is current, each section's entrance
  // progress (--sp), the opening mark's squeeze (--mp) and the closing wordmark's wipe (--wp). Only custom properties are
  // written; CSS turns them into transform, opacity and clip-path, so scrolling never triggers layout.
  useEffect(() => {
    const el = root.current
    if (!el) return
    const sections = [...el.querySelectorAll<HTMLElement>('[data-fs-section]')]
    const mark = el.querySelector<HTMLElement>('.fs-opening__mark')
    const rest = el.querySelector<HTMLElement>('.fs-opening__rest')
    const word = el.querySelector<HTMLElement>('.fs-wordmark')
    const clamp = (v: number) => Math.min(1, Math.max(0, v))
    const last = new Map<Element, string>()
    const put = (target: HTMLElement, name: string, value: string) => { const key = `${name}`; if (last.get(target) !== key + value) { last.set(target, key + value); target.style.setProperty(name, value) } }
    let frame = 0
    const measure = () => {
      frame = 0
      const vh = window.innerHeight
      const range = el.scrollHeight - vh
      const top = el.getBoundingClientRect().top
      const tops = sections.map((s) => s.getBoundingClientRect().top)
      const restTop = rest ? rest.getBoundingClientRect().top : 0
      const markH = mark ? mark.offsetHeight : 0
      const wordTop = word ? word.getBoundingClientRect().top : 0
      const stick = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--apple-nav-height')) || 44) + 54
      // writes
      put(el, '--fs-p', String(range > 0 ? clamp(-top / range) : 0))
      let current = sections[0]?.id
      sections.forEach((s, i) => { if (tops[i] <= vh * 0.35) current = s.id })
      if (current) setActive(current)
      if (motionRef.current) {
        sections.forEach((s, i) => put(s, '--sp', clamp((vh * 0.94 - tops[i]) / (vh * 0.42)).toFixed(3)))
        if (word) put(el, '--wp', clamp((vh * 1.02 - wordTop) / (vh * 0.4)).toFixed(3))
        // The opening mark is squeezed exactly as far as the content rising from below leaves room for it.
        put(el, '--mp', mark && wideRef.current ? (1 - Math.min(1, Math.max(0.14, markH ? (restTop - stick - 12) / markH : 1))).toFixed(3) : '0')
      }
      setSeen((prev) => {
        let next: Set<string> | null = null
        sections.forEach((s, i) => { if (!prev.has(s.id) && tops[i] < vh * 0.85) { next = next ?? new Set(prev); next.add(s.id) } })
        return next ?? prev
      })
    }
    const on = () => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    window.addEventListener('scroll', on, { passive: true })
    window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); if (frame) cancelAnimationFrame(frame) }
  }, [motion, wide])

  const onPointerMove = (event: React.PointerEvent) => {
    if (!motion) return
    if (event.clientY < window.innerHeight && root.current) {
      root.current.style.setProperty('--lx', ((event.clientX / window.innerWidth - 0.5) * 2).toFixed(2))
      root.current.style.setProperty('--ly', ((event.clientY / window.innerHeight - 0.4) * 2).toFixed(2))
    }
    const card = (event.target as Element).closest<HTMLElement>('.fs-card, .fs-board a, .fs-readout > div, .fs-figures a, .fs-facts > div, .fs-feature__item')
    if (!card) return
    const box = card.getBoundingClientRect()
    card.style.setProperty('--mx', `${Math.round(event.clientX - box.left)}px`)
    card.style.setProperty('--my', `${Math.round(event.clientY - box.top)}px`)
  }

  const goTo = (id: string) => (event: React.MouseEvent) => {
    event.preventDefault()
    const target = document.getElementById(id)
    if (!target) return
    target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
    target.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
  }
  const inView = (id: string) => (motion ? seen.has(id) : true)
  const attrs = (id: string) => ({ id, 'data-fs-section': '', className: `fs-section${inView(id) ? ' is-in' : ''}` })
  const run = motion && inView('fs-club')

  return (
    <main className="fs-scroll theme-home" ref={root} data-motion={motion ? 'on' : undefined} onPointerMove={onPointerMove}>
      <FolioField calm={calm} />
      <div className="fs-scroll__inner">
        <header className="fs-opening">
          <p className="fs-label fs-opening__label">{settings.homeHeroTitle} / {settings.semesterLabel}</p>
          <p className="fs-opening__mark" aria-hidden="true">
            <span className="fs-opening__fill"><Letters text="COM’s" /></span>
            <span className="fs-opening__line"><Letters text="COM’s" /></span>
          </p>
          <div className="fs-opening__rest">
            <div className="fs-opening__main">
              <h1>{String(settings.homeHeroCopy ?? '').split('\n').map((line, i) => <span key={i} className="fs-hline" style={{ '--i': i } as React.CSSProperties}>{line}{i < String(settings.homeHeroCopy ?? '').split('\n').length - 1 ? '\n' : ''}</span>)}</h1>
              <div className="fs-actions">
                <Link className="apple-action-primary" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
                <Link className="apple-action-secondary" to="/activities">활동 둘러보기</Link>
              </div>
            </div>
            <dl className="fs-readout" aria-label="동아리 현재 상태">
              {readout.map(([term, value], i) => <div key={term} data-keep={term === '모집' || term === '동아리방' ? '' : undefined} style={{ '--i': i } as React.CSSProperties}><dt>{term}</dt><dd><Settle text={value} run={motion} /></dd></div>)}
            </dl>
          </div>
        </header>
      </div>

      <nav className="fs-index" aria-label="이 페이지의 구성">
        <div className="fs-scroll__inner">
          <ol>
            {FOLIO_SCROLL_SECTIONS.map((section, i) => (
              <li key={section.id}>
                <a href={`#${section.id}`} onClick={goTo(section.id)} aria-current={active === section.id ? 'location' : undefined}>
                  <span className="fs-index__n">{String(i + 1).padStart(2, '0')}</span>{section.label}
                </a>
              </li>
            ))}
          </ol>
        </div>
        <span className="fs-index__bar" aria-hidden="true" />
      </nav>

      <div className="fs-scroll__inner">
        {member && <RoomNowCard />}

        <section {...attrs('fs-now')} aria-labelledby="fs-now-h">
          <Rule />
          <div className="fs-head"><p className="fs-label" aria-hidden="true"><Count to={1} run={motion && inView('fs-now')} pad={2} /></p><h2 id="fs-now-h" tabIndex={-1}>지금</h2></div>
          <div className="fs-feature">
            {nowItem && (
              <Link className="fs-feature__item" to={nowItem.to}>
                <span className="fs-label">지금 하는 일</span>
                <b className="fs-feature__tag">{nowItem.tag}</b>
                <strong className="fs-feature__title">{nowItem.title}</strong>
                {nowItem.meta && <small>{nowItem.meta}</small>}
                <ArrowRight size={20} aria-hidden="true" />
              </Link>
            )}
            {featuredWork && (
              <Link className="fs-feature__item fs-feature__work" to={`/apps/${featuredWork.id}`}>
                {featuredImage && <img src={featuredImage} alt="" loading="lazy" decoding="async" width={640} height={400} />}
                <span className="fs-label">부원 작품{featuredWork.madeBy ? ` · ${featuredWork.madeBy}` : ''}</span>
                <strong className="fs-feature__title">{featuredWork.title}</strong>
                {featuredWork.description && <small>{featuredWork.description}</small>}
                <ArrowRight size={20} aria-hidden="true" />
              </Link>
            )}
            <ul className="fs-board" data-n={1}>
              {board.slice(0, 1).map((item) => (
                <li key={item.key}>
                  <Link to={item.to}>
                    <span className="fs-label">{item.label}</span>
                    <strong>{item.value}</strong>
                    {item.meta && <small>{item.meta}</small>}
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <ul className="fs-figures" aria-label="COM’s에서 할 수 있는 것">
          {figures.map((f) => (
            <li key={f.key} data-pending={f.value === null ? '' : undefined} aria-hidden={f.value === null ? true : undefined}>
              <Link to={f.to} tabIndex={f.value === null ? -1 : undefined}>
                <b className="fs-figures__n">{f.value === null ? '00' : <Count to={f.value} run={motion} wait={!rollGo} />}</b>
                <span className="fs-figures__label">{f.label}</span>
                <small><span>{f.hint}</span><em aria-hidden="true">{f.to} →</em></small>
              </Link>
            </li>
          ))}
          </ul>
        </section>

        <section {...attrs('fs-club')} aria-labelledby="fs-club-h">
          <Rule />
          <div className="fs-head"><p className="fs-label" aria-hidden="true"><Count to={2} run={motion && inView('fs-club')} pad={2} /></p><h2 id="fs-club-h" tabIndex={-1}>활동과 작품</h2></div>
          {summary.total + allProjects.length === 0 ? (
            <p className="fs-empty">공개된 활동 기록과 프로젝트가 올라오면 이곳에 나타납니다.</p>
          ) : (
            <>
              {mix.length > 0 && (
                <div className="fs-mix" role="img" aria-label={`부원 앱 ${allProjects.length}개: ${mix.map((m) => `${m.name} ${m.count}`).join(', ')}`}>
                  <span className="fs-mix__bar" aria-hidden="true">
                    {mix.slice(0, 5).map((m) => <i key={m.key} style={{ flexGrow: m.count } as React.CSSProperties} />)}
                  </span>
                  <span className="fs-mix__legend" aria-hidden="true">
                    {mix.slice(0, 5).map((m) => <span key={m.key} style={{ flexGrow: m.count } as React.CSSProperties}>{m.name} <b><Count to={m.count} run={run} /></b></span>)}
                  </span>
                </div>
              )}
              <div className="fs-club">
              {summary.total > 0 && (
                <div className="fs-club__list">
                  <p className="fs-label">{summary.term ? `${summary.term} · ` : ''}활동 {summary.total}개</p>
                  <ol className="fs-rows" aria-label="이번 학기 활동">
                    {summary.rows.slice(0, 6).map((row, i) => (
                      <li key={row.id} data-s={row.status} style={{ '--i': i } as React.CSSProperties}>
                        <span className="fs-status">{STATUS_LABEL[row.status]}</span>
                        <strong>{row.title}</strong>
                        <small>{[row.kind, row.when].filter(Boolean).join(' · ')}</small>
                      </li>
                    ))}
                  </ol>
                  <p className="fs-more"><Link to="/activities">활동 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
                </div>
              )}
              {projectRows.length > 0 && (
                <div className="fs-club__apps">
                  <ul className="fs-cards">
                    {projectRows.map((row, i) => {
                      const image = projectImageHref(row.images?.[0]?.url)
                      const href = safeProjectLinkUrl(row.linkUrl)
                      return (
                        <li key={row.id} className="fs-card" data-img={image ? '' : undefined} style={{ '--i': i } as React.CSSProperties}>
                          {image && <Link to={`/apps/${row.id}`} className="fs-card__img" tabIndex={-1} aria-hidden="true"><img src={image} alt="" loading="lazy" decoding="async" width={640} height={400} /></Link>}
                          <div className="fs-card__body">
                            <span className="fs-label">{row.eyebrow || row.category || '프로젝트'}</span>
                            <h3><Link to={`/apps/${row.id}`}>{row.title}</Link></h3>
                            {row.description && <p>{row.description}</p>}
                            <div className="fs-card__meta">
                              {href ? <a href={href} target="_blank" rel="noreferrer noopener">{projectAddressLabel(row.linkUrl, row.displayUrl)}<ArrowUpRight size={14} aria-hidden="true" /></a> : <span />}
                              {row.madeBy && <small>{row.madeBy}</small>}
                            </div>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                  <p className="fs-more"><Link to="/apps">{allProjects.length ? `부원 앱 ${allProjects.length}개 전체 보기` : '부원 앱 보기'}<ArrowRight size={15} aria-hidden="true" /></Link></p>
                </div>
              )}
              </div>
              {covers.length > 0 && (
                <ul className="fs-photos">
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
            </>
          )}
        </section>

        <section {...attrs('fs-try')} aria-labelledby="fs-try-h">
          <Rule />
          <div className="fs-head">
            <p className="fs-label" aria-hidden="true"><Count to={3} run={motion && inView('fs-try')} pad={2} /></p>
            <h2 id="fs-try-h" tabIndex={-1}>직접 풀어 보기</h2>
          </div>
          <p className="fs-try__lede">코드를 고치고 제출하면 {CASE_SIZES.length}개 테스트 케이스(최대 N={Math.max(...CASE_SIZES).toLocaleString('ko-KR')}, 케이스당 1,000 ms)가 이 브라우저 안에서 채점됩니다. 서버를 거치지 않고, 격리된 실행기가 케이스마다 새로 돌아갑니다. <Link className="fs-link" to="/study/algorithms">알고리즘 문제 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
          <div className="fs-try__panel" ref={tryRef}>
            {wide && nearJudge ? (
              <Suspense fallback={<JudgeStill compact={false} />}><FolioJudge auto={motion} /></Suspense>
            ) : (
              <JudgeStill compact={!wide} />
            )}
          </div>
        </section>

        <section {...attrs('fs-learn')} aria-labelledby="fs-learn-h">
          <Rule />
          <div className="fs-head"><p className="fs-label" aria-hidden="true"><Count to={4} run={motion && inView('fs-learn')} pad={2} /></p><h2 id="fs-learn-h" tabIndex={-1}>배울 것</h2></div>
          <div className="fs-const">
            <svg viewBox={`0 0 ${MAP_ASPECT[0]} ${MAP_ASPECT[1]}`} aria-hidden="true" focusable="false">
              <defs>
                <marker id="fs-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1.5 10 5 0 8.5z" /></marker>
              </defs>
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
                const d = flat
                  ? `M${x1} ${y1 + sy * 14}L${x2} ${y2 - sy * 14}`
                  : `M${x1 + sx * 14} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2 - sx * 16} ${y2}`
                return <path key={k} className="fs-edge" data-cross={e.cross || undefined} style={{ '--k': k } as React.CSSProperties} d={d} />
              })}
            </svg>
            <ul className="fs-tracks" aria-label="스터디 트랙과 권장 순서">
              {smap.groups.map((g) => (
                <Fragment key={g.id}>
                  <li className="fs-gl" style={{ left: `${g.x}%`, top: `${g.y}%` }}><span className="fs-label">{g.title}</span></li>
                  {g.courses.map((id) => {
                    const t = trackById.get(id)
                    const at = smap.pos[id]
                    if (!t || !at) return null
                    const i = tracks.indexOf(t)
                    const after = smap.edges.filter((e) => e.to === id).map((e) => trackById.get(e.from)?.title).filter(Boolean)
                    return (
                      <li key={id} style={{ left: `${at.x}%`, top: `${at.y}%`, '--i': i, '--d': 10 + Math.min(14, t.chapters) } as React.CSSProperties}>
                        <Link to={`/study/${t.id}`}>
                          <i className="fs-star" aria-hidden="true" />
                          <strong>{t.title}</strong>
                          <span className="fs-label">{t.chapters}단원</span>
                          {after.length > 0 && <span className="fs-sr">, 먼저 {after.join(', ')}</span>}
                        </Link>
                      </li>
                    )
                  })}
                </Fragment>
              ))}
            </ul>
          </div>
        </section>

        <section {...attrs('fs-join')} aria-labelledby="fs-join-h">
          <Rule />
          <div className="fs-head"><p className="fs-label" aria-hidden="true"><Count to={5} run={motion && inView('fs-join')} pad={2} /></p><h2 id="fs-join-h" tabIndex={-1}>함께하려면</h2></div>
          <div className="fs-join">
            <p className="fs-join__state">{cohortState}</p>
            <div>
              {(facts.length > 0 || contacts.length > 0) && (
                <dl className="fs-facts">
                  {facts.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
                  {contacts.length > 0 && <div><dt>문의</dt><dd>{contacts.map((link) => <a key={link.href} href={link.href}>{link.label}</a>)}</dd></div>}
                </dl>
              )}
              <div className="fs-actions">
                <Link className="apple-action-primary" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
                <Link className="apple-action-secondary" to="/recruit-notice">모집 공지 보기</Link>
              </div>
              {periodIsDefault && settings.recruitmentPeriod && <p className="fs-join__note">{settings.recruitmentPeriod}</p>}
            </div>
          </div>
        </section>

        <p className="fs-wordmark" aria-hidden="true">COM’s</p>
      </div>
    </main>
  )
}
