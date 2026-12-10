import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import type { SiteSettings } from '../../services/siteSettingsApi'
import { listPublicNotices } from '../../services/noticeApi'
import { listAlbums, photoUrl, type AlbumSummary } from '../../services/albumApi'
import { listClubActivityTimeline } from '../../services/clubActivityApi'
import { listClubProjects } from '../../services/clubProjectApi'
import { useRecruitClock } from '../../hooks/useRecruitClock'
import { useCalm } from '../../hooks/useCalm'
import { recruitState } from '../../utils/recruitState'
import { numberedProblemPath } from '../study/exercises/problemNumbers'
import { CASE_SIZES, LIVE_PROBLEM_NUMBER, STARTER } from '../study/exercises/liveJudge/judgeCases'
import { FOLIO_SCROLL_SECTIONS, summarizeTimeline } from './folioScrollData'
import RoomNowCard from './RoomNowCard'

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
function Count({ to, run }: { to: number; run: boolean }) {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (!run) return
    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 700)
      setShown(Math.round(to * (1 - (1 - t) ** 3)))
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [to, run])
  return (
    <span className="fs-num">
      <span className="fs-num__sizer" aria-hidden="true">{to}</span>
      <span className="fs-num__live" aria-hidden="true">{run ? shown : to}</span>
      <span className="fs-sr">{to}</span>
    </span>
  )
}

function Rule() {
  return <span className="fs-rule" aria-hidden="true" />
}

function JudgeStill({ compact }: { compact: boolean }) {
  const lines = STARTER.trimEnd().split('\n')
  return (
    <div className="fs-judge" data-state="still" data-compact={compact || undefined}>
      <div className="fs-judge__bar">
        <code>solution.js</code>
        <Link className="fs-judge__prob" to={numberedProblemPath(LIVE_PROBLEM_NUMBER)}><code>{LIVE_PROBLEM_NUMBER}</code><span>가장 긴 증가하는 부분 수열</span></Link>
      </div>
      <div className="fs-judge__body">
        <pre className="fs-judge__code" aria-label="풀이 코드 예시"><code>{lines.map((line, i) => <span key={i} className="fs-line" data-n={i + 1}>{line}{'\n'}</span>)}</code></pre>
        <div className="fs-judge__panel">
          <p className="fs-judge__head">테스트 케이스 {CASE_SIZES.length}개</p>
          <ol className="fs-cases">
            {CASE_SIZES.map((n, i) => <li key={i} className="fs-case" data-c="idle"><b>{i + 1}</b><span>N={n.toLocaleString('ko-KR')}</span><i>대기</i></li>)}
          </ol>
          <p className="fs-judge__verdict">{compact ? '편집과 채점은 화면이 넓은 곳에서 열립니다.' : '제출하면 이 브라우저 안에서 채점합니다.'}</p>
        </div>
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

  const notices = useQuery({ queryKey: ['home', 'folio-notices'], queryFn: listPublicNotices, retry: false, refetchOnWindowFocus: false })
  const albums = useQuery({ queryKey: ['home', 'folio-albums'], queryFn: () => listAlbums(), retry: false, refetchOnWindowFocus: false })
  const timeline = useQuery({ queryKey: ['home', 'activity-timeline'], queryFn: async () => { const items = await listClubActivityTimeline(); return Array.isArray(items) ? items : [] }, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false })
  const projects = useQuery({ queryKey: ['home', 'folio-projects'], queryFn: listClubProjects, retry: false, refetchOnWindowFocus: false })

  const latestNotice = (Array.isArray(notices.data) ? notices.data : [])[0] as { id: number | string; title: string; createdAt?: string } | undefined
  const publicAlbums = (albums.data ?? []).filter((a: AlbumSummary) => a.publicAlbum)
  const covers = publicAlbums.filter((a: AlbumSummary) => a.coverPhotoId).slice(0, 3)
  const photoTotal = publicAlbums.reduce((sum: number, a: AlbumSummary) => sum + (Number(a.photoCount) || 0), 0)
  const summary = summarizeTimeline(timeline.data)
  const projectRows = (Array.isArray(projects.data) ? projects.data : []).slice(0, 4) as { id: number; title: string; description?: string; madeBy?: string; displayUrl?: string; linkUrl?: string; categoryName?: string }[]

  const facts: [string, string][] = ([
    ['모집 기수', settings.recruitCohort],
    ['모집 기간', settings.recruitmentPeriod],
    ['회비', settings.recruitFee],
    ['동아리방', settings.recruitRoom],
  ] as [string, string][]).filter(([, value]) => value?.trim())

  const now: { key: string; label: string; title: string; meta: string; to: string }[] = [
    { key: 'recruit', label: '모집', title: recruit.label, meta: settings.recruitmentPeriod, to: '/recruit' },
  ]
  if (activity) now.push({ key: 'next', label: '다음 일정', title: activity.title, meta: activity.live ? '진행 중' : activity.days === 0 ? '오늘' : `D-${activity.days}`, to: '/activities#act-upcoming' })
  else if (recentActivity) now.push({ key: 'recent', label: '최근 활동', title: recentActivity.title, meta: shortDate(recentActivity.date), to: '/activities#timeline' })
  if (latestNotice) now.push({ key: 'notice', label: '공지', title: latestNotice.title, meta: shortDate(latestNotice.createdAt), to: `/notices/${encodeURIComponent(latestNotice.id)}` })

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

  // Which section is current, and the page's own progress: a scroll-linked index, no animation of its own.
  useEffect(() => {
    const el = root.current
    if (!el) return
    const sections = [...el.querySelectorAll<HTMLElement>('[data-fs-section]')]
    let frame = 0
    const measure = () => {
      frame = 0
      const range = el.scrollHeight - window.innerHeight
      const top = el.getBoundingClientRect().top
      el.style.setProperty('--fs-p', String(range > 0 ? Math.min(1, Math.max(0, -top / range)) : 0))
      const line = window.innerHeight * 0.35
      let current = sections[0]?.id
      for (const s of sections) if (s.getBoundingClientRect().top <= line) current = s.id
      if (current) setActive(current)
      setSeen((prev) => {
        let next: Set<string> | null = null
        for (const s of sections) if (!prev.has(s.id) && s.getBoundingClientRect().top < window.innerHeight * 0.85) { next = next ?? new Set(prev); next.add(s.id) }
        return next ?? prev
      })
    }
    const on = () => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    window.addEventListener('scroll', on, { passive: true })
    window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); if (frame) cancelAnimationFrame(frame) }
  }, [])

  const goTo = (id: string) => (event: React.MouseEvent) => {
    event.preventDefault()
    const target = document.getElementById(id)
    if (!target) return
    target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
    target.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
  }
  const inView = (id: string) => (motion ? seen.has(id) : true)
  const attrs = (id: string) => ({ id, 'data-fs-section': '', className: `fs-section${inView(id) ? ' is-in' : ''}` })

  return (
    <main className="fs-scroll theme-home" ref={root} data-motion={motion ? 'on' : undefined}>
      <div className="fs-scroll__inner">
        <header className="fs-opening">
          <p className="fs-label">{settings.homeHeroTitle} / {settings.semesterLabel}</p>
          <h1>{settings.homeHeroCopy}</h1>
          <div className="fs-actions">
            <Link className="apple-action-primary" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
            <Link className="apple-action-secondary" to="/activities">활동 둘러보기</Link>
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
          <div className="fs-head"><p className="fs-label">01</p><h2 id="fs-now-h" tabIndex={-1}>지금</h2></div>
          <ul className="fs-ledger">
            {now.map((item) => (
              <li key={item.key}>
                <Link to={item.to}>
                  <span className="fs-label">{item.label}</span>
                  <strong>{item.title}</strong>
                  <small>{item.meta}</small>
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section {...attrs('fs-club')} aria-labelledby="fs-club-h">
          <Rule />
          <div className="fs-head"><p className="fs-label">02</p><h2 id="fs-club-h" tabIndex={-1}>동아리가 한 일</h2></div>
          {summary.total + photoTotal === 0 ? (
            <p className="fs-empty">공개된 활동 기록이 아직 없습니다. 기록이 올라오면 이곳에 숫자와 함께 나타납니다.</p>
          ) : (
            <>
              <dl className="fs-figures">
                {summary.total > 0 && <div><dt>공개된 활동</dt><dd><Count to={summary.total} run={motion && inView('fs-club')} /></dd></div>}
                {summary.done > 0 && <div><dt>마친 활동</dt><dd><Count to={summary.done} run={motion && inView('fs-club')} /></dd></div>}
                {summary.upcoming > 0 && <div><dt>예정</dt><dd><Count to={summary.upcoming} run={motion && inView('fs-club')} /></dd></div>}
                {photoTotal > 0 && <div><dt>공개 사진</dt><dd><Count to={photoTotal} run={motion && inView('fs-club')} /></dd></div>}
              </dl>
              {summary.recent.length > 0 && (
                <ol className="fs-rows" aria-label="최근에 마친 활동">
                  {summary.recent.map((item) => (
                    <li key={item.id}>
                      <span className="fs-label">{item.kind || '활동'}</span>
                      <strong>{item.title}</strong>
                      <small>{shortDate(item.date)}</small>
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
          <p className="fs-more"><Link to="/activities">활동 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
        </section>

        <section {...attrs('fs-try')} aria-labelledby="fs-try-h">
          <Rule />
          <div className="fs-head"><p className="fs-label">03</p><h2 id="fs-try-h" tabIndex={-1}>직접 풀어 보기</h2></div>
          <div className="fs-try">
            <div className="fs-try__side">
              <p>코드를 고치고 제출하면 {CASE_SIZES.length}개 테스트 케이스가 이 브라우저 안에서 채점됩니다. 서버를 거치지 않고, 격리된 실행기가 케이스마다 새로 돌아갑니다.</p>
              <ul className="fs-try__facts">
                <li><span className="fs-label">케이스</span>{CASE_SIZES.length}개, 최대 N={Math.max(...CASE_SIZES).toLocaleString('ko-KR')}</li>
                <li><span className="fs-label">제한</span>케이스당 1,000 ms</li>
                <li><span className="fs-label">언어</span>JavaScript</li>
              </ul>
              <Link className="fs-link" to="/study/algorithms">알고리즘 문제 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
            <div className="fs-try__panel" ref={tryRef}>
              {wide && nearJudge ? (
                <Suspense fallback={<JudgeStill compact={false} />}><FolioJudge /></Suspense>
              ) : (
                <JudgeStill compact={!wide} />
              )}
            </div>
          </div>
        </section>

        <section {...attrs('fs-made')} aria-labelledby="fs-made-h">
          <Rule />
          <div className="fs-head"><p className="fs-label">04</p><h2 id="fs-made-h" tabIndex={-1}>부원이 만든 것</h2></div>
          {projectRows.length === 0 && covers.length === 0 ? (
            <p className="fs-empty">공개된 프로젝트와 사진이 아직 없습니다.</p>
          ) : (
            <>
              {projectRows.length > 0 && (
                <ul className="fs-rows fs-rows--projects">
                  {projectRows.map((row) => (
                    <li key={row.id}>
                      <span className="fs-label">{row.categoryName || '프로젝트'}</span>
                      <div><strong>{row.title}</strong>{row.description && <p>{row.description}</p>}</div>
                      <small>{row.madeBy}</small>
                    </li>
                  ))}
                </ul>
              )}
              {covers.length > 0 && (
                <ul className="fs-photos">
                  {covers.map((album: AlbumSummary) => (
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
          <p className="fs-more"><Link to="/projects">프로젝트 보기<ArrowRight size={15} aria-hidden="true" /></Link><Link to="/albums">사진첩 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
        </section>

        <section {...attrs('fs-join')} aria-labelledby="fs-join-h">
          <Rule />
          <div className="fs-head"><p className="fs-label">05</p><h2 id="fs-join-h" tabIndex={-1}>함께하려면</h2></div>
          <div className="fs-join">
            <p>{settings.recruitHeadline}</p>
            <div>
              {facts.length > 0 && (
                <dl className="fs-facts">
                  {facts.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
                </dl>
              )}
              <div className="fs-actions">
                <Link className="apple-action-primary" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
                <Link className="apple-action-secondary" to="/recruit-notice">모집 공지 보기</Link>
              </div>
            </div>
          </div>
        </section>

        <p className="fs-wordmark" aria-hidden="true">COM’s</p>
      </div>
    </main>
  )
}
