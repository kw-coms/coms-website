import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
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
import { useNear, useReveal, useScrollLoop, useWide } from '../../kit/useScroll'
import RoomNowCard from '../../RoomNowCard'
import { Px, Wordmark } from './pixel'
import { ART } from './pixelData'

// The scroll home of the retro theme: a 1990s desktop the club has run since forever. The page is the desktop; scrolling opens its
// windows one after another. Every window shows real data (site settings, public timeline, projects, notices, albums, roadmap) and
// one really works (JUDGE.EXE, the browser judge). Calm gating comes from the kit: reduced motion / lite give the finished page.

const RetroJudge = lazy(() => import('../../kit/JudgePanel'))

type Props = {
  member: boolean
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
}

const SECTIONS = [
  { id: 'rs-now', label: '지금', icon: 'doc' },
  { id: 'rs-club', label: '활동', icon: 'folder' },
  { id: 'rs-apps', label: '부원 앱', icon: 'app' },
  { id: 'rs-try', label: '채점기', icon: 'term' },
  { id: 'rs-learn', label: '스터디', icon: 'book' },
  { id: 'rs-join', label: '지원', icon: 'app' },
] as const

const START_LINKS: [string, string][] = [['지원하기', '/recruit'], ['활동', '/activities'], ['부원 앱', '/apps'], ['스터디', '/study'], ['알고리즘 문제', '/study/algorithms'], ['CTF', '/study/ctf'], ['공지', '/notices'], ['앨범', '/albums']]
const TILE_COLORS = ['#2c63b8', '#b04a3a', '#2f7d4f', '#7a4aa8', '#b8860b', '#1f7f86']
const tileColor = (key: string) => TILE_COLORS[[...key].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % TILE_COLORS.length]

/** One window: title bar (heading, file name, a link to the full page, roll-up), body, status bar. Draggable by mouse on wide screens; it springs back on release. */
function Win({ id, file, title, icon, more, moreLabel, active, status, className = '', children, sectionProps, drag }: {
  id: string; file: string; title: string; icon: keyof typeof ART; more?: string; moreLabel?: string; active: boolean; status: ReactNode
  className?: string; children: ReactNode; sectionProps: Record<string, unknown>; drag: boolean
}) {
  const [rolled, setRolled] = useState(false)
  const win = useRef<HTMLDivElement | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = win.current
    if (!drag || !el || event.pointerType !== 'mouse' || event.button !== 0 || (event.target as Element).closest('a, button')) return
    start.current = { x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
    el.dataset.drag = ''
  }
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = win.current
    if (!start.current || !el) return
    const box = el.getBoundingClientRect()
    const home = { left: box.left - (parseFloat(el.style.getPropertyValue('--dx')) || 0), top: box.top - (parseFloat(el.style.getPropertyValue('--dy')) || 0) }
    const dx = Math.min(window.innerWidth - home.left - box.width, Math.max(-home.left, event.clientX - start.current.x))
    const dy = Math.min(window.innerHeight - home.top - 60, Math.max(44 - home.top, event.clientY - start.current.y))
    el.style.setProperty('--dx', `${Math.round(dx)}px`)
    el.style.setProperty('--dy', `${Math.round(dy)}px`)
  }
  const up = () => {
    const el = win.current
    if (!el) return
    start.current = null
    delete el.dataset.drag
    el.style.setProperty('--dx', '0px')
    el.style.setProperty('--dy', '0px')
  }
  return (
    <section {...sectionProps} id={id} aria-labelledby={`${id}-h`}>
      <div className={`rs-win ${className}`} ref={win} data-active={active || undefined} data-rolled={rolled || undefined}>
        <div className="rs-win__bar" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <Px className="rs-win__icon" art={ART[icon]} />
          <h2 id={`${id}-h`} tabIndex={-1}>{title}</h2>
          <span className="rs-win__file" aria-hidden="true">{file}</span>
          <span className="rs-win__ctl">
            {more && <Link className="rs-ctl" to={more} aria-label={moreLabel ?? `${title} 전체 보기`} title={moreLabel ?? '전체 보기'}>?</Link>}
            <button type="button" className="rs-ctl" aria-expanded={!rolled} aria-controls={`${id}-body`} aria-label={`${title} 창 ${rolled ? '펼치기' : '접기'}`} onClick={() => setRolled((v) => !v)}>{rolled ? '▭' : '_'}</button>
          </span>
        </div>
        <div className="rs-win__body" id={`${id}-body`} hidden={rolled}>{children}</div>
        <div className="rs-win__status" hidden={rolled}>{status}</div>
      </div>
    </section>
  )
}

const Cell = ({ children }: { children: ReactNode }) => <span className="rs-cell">{children}</span>

export default function RetroScroll({ member, settings, activity, recentActivity }: Props) {
  const { recruit, periodIsDefault, cohortState } = useRecruit(settings)
  const calm = useCalm()
  const wide = useWide()
  const root = useRef<HTMLElement | null>(null)
  const tryRef = useRef<HTMLDivElement | null>(null)
  const nearJudge = useNear(tryRef, '700px 0px')
  const [active, setActive] = useState<string>(SECTIONS[0].id)
  const [menu, setMenu] = useState(false)
  const { motion, seen, setSeen } = useReveal(root, calm)
  const { ctf, projects, rollGo, latestNotice, covers, summary, allProjects, ctfList, tracks, problemCount } = useHomeData()
  const [pick, setPick] = useState<number | null>(null)
  const appRows = allProjects.slice(0, wide ? 12 : 6)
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

  // Scroll writes (kit batch): the wallpaper wordmark drifts and its shadows open with the opening's progress (--op).
  useScrollLoop(root, {
    motion,
    deps: [wide],
    onActive: setActive,
    setSeen,
    read: ({ el, vh }) => {
      const top = el.getBoundingClientRect().top
      return ({ put, motion: on }) => { if (on) put(el, '--op', Math.min(1, Math.max(0, -top / (vh * 0.8))).toFixed(3)) }
    },
  })

  // The judge's run is real work: the page shows it (disk LED, hourglass) while it lasts.
  useEffect(() => {
    const el = root.current
    if (!el) return
    const on = (event: Event) => {
      const stage = (event as CustomEvent).detail?.stage
      if (stage === 'start') el.dataset.judge = 'run'
      else if (stage === 'verdict') el.dataset.judge = (event as CustomEvent).detail.verdict?.kind === 'ac' ? 'ac' : 'bad'
    }
    window.addEventListener(JUDGE_EVENT, on)
    return () => window.removeEventListener(JUDGE_EVENT, on)
  }, [])

  useEffect(() => {
    if (!menu) return
    const close = (event: Event) => { if (!(event.target as Element).closest?.('.rs-start, .rs-startmenu')) setMenu(false) }
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', key) }
  }, [menu])

  const onPointerMove = (event: React.PointerEvent) => {
    if (!motion || !root.current || event.clientY > window.innerHeight) return
    root.current.style.setProperty('--lx', ((event.clientX / window.innerWidth - 0.5) * 2).toFixed(2))
    root.current.style.setProperty('--ly', ((event.clientY / window.innerHeight - 0.4) * 2).toFixed(2))
  }
  const goTo = (id: string) => (event: React.MouseEvent) => {
    event.preventDefault()
    const target = document.getElementById(id)
    if (!target) return
    target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
    target.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
  }
  const inView = (id: string) => (motion ? seen.has(id) : true)
  const sp = (id: string) => ({ 'data-fs-section': '', className: `rs-section${inView(id) ? ' is-in' : ''}` })
  const act = (id: string) => active === id
  const drag = wide
  const run = motion && inView('rs-club')

  const post: [string, ReactNode][] = [
    ['FOUNDED', `${FOUNDED_YEAR} · ${year - FOUNDED_YEAR}주년`],
    ['TERM', settings.semesterLabel || summary.term || '—'],
    ['RECRUIT', cohortState],
    ...(allProjects.length ? [['MEMBER APPS', `${allProjects.length}개`] as [string, ReactNode]] : []),
    ['ALGORITHMS', `${problemCount.toLocaleString('ko-KR')}문제`],
    ['STUDY TRACKS', `${tracks.length}개`],
  ]

  return (
    <main className="rs-scroll theme-home" ref={root} data-motion={motion ? 'on' : undefined} onPointerMove={onPointerMove}>
      <div className="rs-wall" aria-hidden="true"><i /><i /><i /><b /></div>
      <div className="rs-crt" aria-hidden="true" />

      <header className="rs-opening">
        <div className="rs-desk">
          <nav className="rs-icons" aria-label="바탕화면 바로가기">
            {([['활동', '/activities', 'folder'], ['부원 앱', '/apps', 'app'], ['스터디', '/study', 'book'], ['문제 풀기', '/study/algorithms', 'term']] as const).map(([label, to, icon], i) => (
              <Link key={to} to={to} style={{ '--i': i } as CSSProperties}><Px art={ART[icon]} /><span>{label}</span></Link>
            ))}
          </nav>
          <div className="rs-opening__main">
            <p className="rs-opening__mark"><Wordmark /></p>
            <div className="rs-opening__row">
              <div className="rs-post" aria-label="시스템 점검 기록">
                <p className="rs-post__head">COM’s BIOS (C) {FOUNDED_YEAR}–{year}</p>
                <p className="rs-post__mem">MEMORY TEST <Count to={FOUNDED_YEAR} run={motion} prefix="rs" />K OK</p>
                {post.map(([k, v], i) => <p key={k} className="rs-post__line" style={{ '--i': i } as CSSProperties}><span>{k}</span><i aria-hidden="true" /><b>{v}</b></p>)}
                <p className="rs-post__boot">Starting COM’s<span aria-hidden="true" className="rs-post__cursor" /></p>
              </div>
              <div className="rs-win rs-welcome" data-active>
                <div className="rs-win__bar">
                  <Px className="rs-win__icon" art={ART.doc} />
                  <p className="rs-win__name">{settings.homeHeroTitle || 'COM’s'}</p>
                  <span className="rs-win__file" aria-hidden="true">WELCOME.TXT</span>
                </div>
                <div className="rs-win__body">
                  <p className="rs-welcome__label">{settings.homeHeroTitle} / {settings.semesterLabel}</p>
                  <h1>{String(settings.homeHeroCopy ?? '').split('\n').map((line, i, all) => <span key={i} className="rs-hline">{line}{i < all.length - 1 ? '\n' : ''}</span>)}</h1>
                  <div className="rs-actions">
                    <Link className="rs-btn rs-btn--go" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
                    <Link className="rs-btn" to="/activities">활동 둘러보기</Link>
                  </div>
                </div>
                <div className="rs-win__status">
                  <Cell>{cohortState}</Cell>
                  {settings.recruitRoom && <Cell>{settings.recruitRoom}</Cell>}
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="rs-wrap">
        {member && <RoomNowCard />}

        <Win id="rs-now" file="README.TXT" title="지금" icon="doc" more="/activities" moreLabel="활동 전체 보기" active={act('rs-now')} sectionProps={sp('rs-now')} drag={drag}
          status={<><Cell>{nowItem ? '진행 중인 활동 1' : '활동 없음'}</Cell><Cell>{featuredWork ? `부원 작품 ${allProjects.length}` : '부원 작품 없음'}</Cell><Cell>{cohortState}</Cell></>}>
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
                  <b>{f.value === null ? '00' : <Count to={f.value} run={motion} wait={!rollGo} prefix="rs" />}</b>
                  <span>{f.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Win>

        <Win id="rs-club" file={`C:\\COMS\\${summary.term || 'ACTIVITY'}`} title="활동" icon="folder" more="/activities" moreLabel="활동 전체 보기" active={act('rs-club')} sectionProps={sp('rs-club')} drag={drag}
          status={<><Cell>{summary.total}개 개체</Cell><Cell>진행 중 {summary.live}</Cell><Cell>예정 {summary.planned}</Cell><Cell>마침 {summary.done}</Cell></>}>
          {summary.total === 0 ? (
            <p className="rs-empty">공개된 활동 기록이 올라오면 이곳에 나타납니다.</p>
          ) : (
            <div className="rs-explorer">
              <ul className="rs-tree" aria-label="분류">
                <li><Px art={ART.folder} /><span>{summary.term || '활동'}</span><b><Count to={summary.total} run={run} prefix="rs" /></b></li>
                <li data-s="live"><span>{STATUS_LABEL.live}</span><b><Count to={summary.live} run={run} prefix="rs" /></b></li>
                <li data-s="planned"><span>{STATUS_LABEL.planned}</span><b><Count to={summary.planned} run={run} prefix="rs" /></b></li>
                <li data-s="done"><span>{STATUS_LABEL.done}</span><b><Count to={summary.done} run={run} prefix="rs" /></b></li>
              </ul>
              <div className="rs-files">
                <p className="rs-files__head" aria-hidden="true"><span>이름</span><span>종류</span><span>상태</span><span>날짜</span></p>
                <ol aria-label="이번 학기 활동">
                  {summary.rows.slice(0, 8).map((row, i) => (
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

        <Win id="rs-apps" file="C:\COMS\APPS" title="부원 앱" icon="app" more="/apps" moreLabel="부원 앱 전체 보기" active={act('rs-apps')} sectionProps={sp('rs-apps')} drag={drag}
          status={<><Cell>{allProjects.length}개 프로그램</Cell>{picked && <Cell>{picked.title}</Cell>}</>}>
          {appRows.length === 0 ? (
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

        <Win id="rs-try" file="JUDGE.EXE" title="직접 풀어 보기" icon="term" more="/study/algorithms" moreLabel="알고리즘 문제 전체 보기" active={act('rs-try')} className="rs-judgewin" sectionProps={sp('rs-try')} drag={drag}
          status={<><Cell>테스트 케이스 {CASE_SIZES.length}개</Cell><Cell>최대 N={Math.max(...CASE_SIZES).toLocaleString('ko-KR')}</Cell><Cell>케이스당 1,000 ms</Cell></>}>
          <p className="rs-lede">코드를 고치고 제출하면 이 브라우저 안에서 채점합니다. 서버를 거치지 않고, 격리된 실행기가 케이스마다 새로 돌아갑니다. <Link className="rs-link" to="/study/algorithms">알고리즘 문제 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
          <div className="rs-try__panel" ref={tryRef}>
            {wide && nearJudge ? (
              <Suspense fallback={<JudgeStill compact={false} prefix="rs" />}><RetroJudge auto={motion} prefix="rs" /></Suspense>
            ) : (
              <JudgeStill compact={!wide} prefix="rs" />
            )}
          </div>
        </Win>

        <Win id="rs-learn" file="STUDY.HLP" title="배울 것" icon="book" more="/study" moreLabel="스터디 전체 보기" active={act('rs-learn')} sectionProps={sp('rs-learn')} drag={drag}
          status={<><Cell>트랙 {tracks.length}개</Cell><Cell>단원 {tracks.reduce((n, t) => n + t.chapters, 0)}개</Cell><Cell>권장 순서 {smap.edges.length}</Cell></>}>
          <div className="rs-help">
            <div className="rs-help__tree">
              <p className="rs-help__k">목차</p>
              <ul aria-label="스터디 트랙과 권장 순서">
                {smap.groups.map((g) => (
                  <li key={g.id} className="rs-group">
                    <p><Px art={ART.folder} /><span>{g.title}</span></p>
                    <ul>
                      {g.courses.map((id) => {
                        const t = trackById.get(id)
                        if (!t) return null
                        const after = smap.edges.filter((e) => e.to === id).map((e) => trackById.get(e.from)?.title).filter(Boolean)
                        return (
                          <li key={id}>
                            <Link to={`/study/${t.id}`}>
                              <Px art={ART.doc} />
                              <strong>{t.title}</strong>
                              <small>{t.chapters}단원</small>
                              {after.length > 0 && <span className="rs-sr">, 먼저 {after.join(', ')}</span>}
                            </Link>
                          </li>
                        )
                      })}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rs-help__page">
              <p className="rs-help__k">권장 순서</p>
              <ol className="rs-order" aria-label="이어서 배우면 좋은 순서">
                {smap.edges.map((e) => {
                  const a = trackById.get(e.from)
                  const b = trackById.get(e.to)
                  if (!a || !b) return null
                  return <li key={`${e.from}-${e.to}`} data-cross={e.cross || undefined}><Link to={`/study/${a.id}`}>{a.title}</Link><span aria-hidden="true">▶</span><Link to={`/study/${b.id}`}>{b.title}</Link><small>{e.why}</small></li>
                })}
              </ol>
            </div>
          </div>
        </Win>

        <Win id="rs-join" file="SETUP.EXE" title="함께하려면" icon="app" more="/recruit-notice" moreLabel="모집 공지 보기" active={act('rs-join')} className="rs-setup" sectionProps={sp('rs-join')} drag={drag}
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
      </div>

      <nav className="rs-taskbar" aria-label="이 페이지의 창 목록">
        <button type="button" className="rs-start" aria-expanded={menu} aria-controls="rs-startmenu" onClick={() => setMenu((v) => !v)} data-open={menu || undefined}><Px art={ART.app} /><span>시작</span></button>
        <ul className="rs-tasks">
          {SECTIONS.map((s) => (
            <li key={s.id}><a href={`#${s.id}`} onClick={goTo(s.id)} aria-current={active === s.id ? 'location' : undefined}><Px art={ART[s.icon]} /><span>{s.label}</span></a></li>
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
    </main>
  )
}
