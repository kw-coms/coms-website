import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react'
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
import { useNear, useReveal, useScrollLoop, useWide } from '../../kit/useScroll'
import RoomNowCard from '../../RoomNowCard'
import { RoomPlan, RoomWorld, StationArt } from './RoomArt'
import { LEAD, SEG_W, WORLD_W } from './roomGeometry'
import RoomLight from './RoomLight'
import { newView } from './lightView'

// The scroll home of the 403호 theme: the club room, walked through by scrolling. One drawing of the room (RoomArt) sits behind
// the page; each station of the walk holds one kind of real content. Light and shadow are the effect (RoomLight). Without motion
// (reduced motion, lite, phones) the same stations are stacked, each under its own piece of the drawing.

const RoomJudge = lazy(() => import('../../kit/JudgePanel'))

type Props = {
  member: boolean
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
}

/** Section order is segment order. `at` is where in the segment the camera looks (segment-local x). */
const STATIONS = [
  { id: 'rm-door', label: '문', at: 760 },
  { id: 'rm-now', label: '지금', at: 610 },
  { id: 'rm-term', label: '이번 학기', at: 600 },
  { id: 'rm-works', label: '부원 작품', at: 620 },
  { id: 'rm-try', label: '직접 풀어 보기', at: 560 },
  { id: 'rm-learn', label: '배울 것', at: 600 },
  { id: 'rm-join', label: '함께하려면', at: 700 },
] as const
const PLAN_AT = [[36, 36], [108, 36], [180, 36], [180, 108], [108, 108], [36, 108]]
const FOCUS = 0.7
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const smooth = (v: number) => v * v * (3 - 2 * v)

function Letters({ text }: { text: string }) {
  return <>{[...text].map((ch, i) => <span key={i} className="rm-letter" style={{ '--i': i } as React.CSSProperties}>{ch}</span>)}</>
}

export default function Room403Scroll({ member, settings, activity, recentActivity }: Props) {
  const { recruit, periodIsDefault, cohortState } = useRecruit(settings)
  const calm = useCalm()
  const wide = useWide()
  const root = useRef<HTMLElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const tryRef = useRef<HTMLDivElement | null>(null)
  const view = useRef(newView())
  const nearJudge = useNear(tryRef, '700px 0px')
  const [active, setActive] = useState<string>(STATIONS[0].id)
  const { motion, seen, setSeen } = useReveal(root, calm)
  const stage = motion && wide
  const { ctf, projects, rollGo, latestNotice, covers, summary, allProjects, mix, ctfList, tracks, problemCount } = useHomeData()
  const projectRows = allProjects.slice(0, wide ? 3 : 2)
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

  // The camera: each station is a place in the strip, and between two stations it glides while the next section rises. Written as one
  // CSS number (--cam, px) in the kit's scroll batch; the canvas reads the same number from `view`.
  const stageOn = useRef(stage)
  useEffect(() => { stageOn.current = stage })
  useScrollLoop(root, {
    motion,
    deps: [stage],
    onActive: setActive,
    setSeen,
    read: ({ vh, tops, el }) => {
      if (!stageOn.current) return
      const vw = window.innerWidth
      const sh = stageRef.current?.clientHeight || vh
      const S = sh / 1000
      const camOf = (i: number) => clamp((LEAD + i * SEG_W + STATIONS[i].at) * S - FOCUS * vw, 0, Math.max(0, WORLD_W * S - vw))
      let k = 0
      tops.forEach((t, i) => { if (t <= 2) k = i })
      const next = k + 1 < tops.length ? tops[k + 1] : null
      const f = next === null ? 0 : clamp(-tops[k] / Math.max(1, next - tops[k]))
      const e = smooth(clamp((f - 0.28) / 0.5))
      const cam = next === null ? camOf(k) : camOf(k) + (camOf(k + 1) - camOf(k)) * e
      const u = k + e
      const v = view.current
      v.cam = cam
      v.vw = vw
      v.vh = sh
      v.focus = FOCUS
      const mon = tryRef.current?.getBoundingClientRect()
      v.monitor = mon && mon.bottom > 0 && mon.top < vh ? { x: mon.left, y: mon.top, w: mon.width, h: mon.height } : null
      const door = clamp(u / 0.75)
      const world = el.querySelector<HTMLElement>('.rm-world')
      const leaf = el.querySelector<SVGGElement>('.rm-leaf')
      const ext = el.querySelector<SVGGElement>('.rm-ext')
      return ({ motion: on }) => {
        if (!on) return
        if (world) world.style.transform = `translate3d(${(-cam).toFixed(1)}px,0,0)`
        if (leaf) leaf.style.transform = `scaleX(${(1 - door * 0.86).toFixed(3)})`
        if (ext) ext.style.transform = `translateX(${((cam - 2400 * S) * 0.12 / S).toFixed(1)}px)`
      }
    },
  })

  const onPointerMove = (event: React.PointerEvent) => {
    if (!motion) return
    view.current.px = event.clientX / window.innerWidth
    view.current.py = event.clientY / window.innerHeight
    root.current?.style.setProperty('--lx', ((view.current.px - 0.5) * 2).toFixed(2))
    const card = (event.target as Element).closest<HTMLElement>('.rm-pin, .rm-card, .rm-readout > div, .rm-figures a')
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
  const attrs = (id: string, extra = '') => ({ id, 'data-fs-section': '', className: `rm-st${extra}${inView(id) ? ' is-in' : ''}` })
  const art = (i: number) => (!stage ? <div className="rm-banner" aria-hidden="true"><StationArt index={i} /></div> : null)
  const activeIndex = Math.max(0, STATIONS.findIndex((s) => s.id === active))
  const run = (id: string) => motion && inView(id)

  return (
    <main className="rm-scroll theme-home" ref={root} data-motion={motion ? 'on' : undefined} data-stage={stage ? 'on' : undefined} data-station={active} onPointerMove={onPointerMove}>
      {stage && (
        <div className="rm-stage" ref={stageRef} aria-hidden="true">
          <div className="rm-zoom">
            <div className="rm-world"><RoomWorld seen={STATIONS.map((s) => seen.has(s.id))} /></div>
          </div>
          <RoomLight view={view} calm={calm} host={stageRef} watch={root} />
        </div>
      )}

      <div className="rm-inner">
        <header {...{ id: 'rm-door', 'data-fs-section': '' }} className="rm-opening">
          {art(0)}
          <div className="rm-opening__body">
            <p className="rm-label rm-opening__label">{settings.homeHeroTitle} / {settings.semesterLabel}</p>
            <p className="rm-opening__mark" aria-hidden="true"><Letters text="COM’s" /></p>
            <div className="rm-opening__rest">
              <h1>{String(settings.homeHeroCopy ?? '').split('\n').map((line, i, all) => <span key={i} className="rm-hline">{line}{i < all.length - 1 ? '\n' : ''}</span>)}</h1>
              <div className="rm-actions">
                <Link className="apple-action-primary" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
                <Link className="apple-action-secondary" to="/activities">활동 둘러보기</Link>
              </div>
              <dl className="rm-readout" aria-label="동아리 현재 상태">
                {readout.map(([term, value], i) => <div key={term} data-keep={term === '모집' || term === '동아리방' ? '' : undefined} style={{ '--i': i } as React.CSSProperties}><dt>{term}</dt><dd><Settle text={value} run={motion} prefix="rm" /></dd></div>)}
              </dl>
            </div>
          </div>
        </header>

        {member && <div className="rm-member"><RoomNowCard /></div>}

        <section {...attrs('rm-now')} aria-labelledby="rm-now-h">
          {art(1)}
          <div className="rm-st__body">
            <div className="rm-head"><p className="rm-label" aria-hidden="true"><Count to={1} run={run('rm-now')} pad={2} prefix="rm" /></p><h2 id="rm-now-h" tabIndex={-1}>지금</h2></div>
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
          </div>
        </section>

        <section {...attrs('rm-term')} aria-labelledby="rm-term-h">
          {art(2)}
          <div className="rm-st__body">
            <div className="rm-head"><p className="rm-label" aria-hidden="true"><Count to={2} run={run('rm-term')} pad={2} prefix="rm" /></p><h2 id="rm-term-h" tabIndex={-1}>이번 학기</h2></div>
            {summary.total === 0 ? (
              <p className="rm-empty">공개된 활동 기록이 올라오면 이곳에 나타납니다.</p>
            ) : (
              <>
                <p className="rm-label rm-term__label">{summary.term ? `${summary.term} · ` : ''}활동 {summary.total}개</p>
                <ol className="rm-rows" aria-label="이번 학기 활동">
                  {summary.rows.slice(0, 6).map((row, i) => (
                    <li key={row.id} data-s={row.status} style={{ '--i': i } as React.CSSProperties}>
                      <Link to="/activities">
                        <span className="rm-status">{STATUS_LABEL[row.status]}</span>
                        <strong>{row.title}</strong>
                        <small>{[row.kind, row.when].filter(Boolean).join(' · ')}</small>
                      </Link>
                    </li>
                  ))}
                </ol>
                <p className="rm-more"><Link to="/activities">활동 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
              </>
            )}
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
        </section>

        <section {...attrs('rm-works')} aria-labelledby="rm-works-h">
          {art(3)}
          <div className="rm-st__body">
            <div className="rm-head"><p className="rm-label" aria-hidden="true"><Count to={3} run={run('rm-works')} pad={2} prefix="rm" /></p><h2 id="rm-works-h" tabIndex={-1}>부원 작품</h2></div>
            {projectRows.length === 0 ? (
              <p className="rm-empty">공개된 부원 프로젝트가 올라오면 이곳에 나타납니다.</p>
            ) : (
              <>
                {mix.length > 0 && <p className="rm-mix">{mix.slice(0, 4).map((m) => <span key={m.key}>{m.name} <b>{m.count}</b></span>)}</p>}
                <ul className="rm-cards">
                  {projectRows.map((row, i) => {
                    const image = projectImageHref(row.images?.[0]?.url)
                    const href = safeProjectLinkUrl(row.linkUrl)
                    return (
                      <li key={row.id} className="rm-card" data-img={image ? '' : undefined} style={{ '--i': i } as React.CSSProperties}>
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
                <p className="rm-more"><Link to="/apps">{allProjects.length ? `부원 앱 ${allProjects.length}개 전체 보기` : '부원 앱 보기'}<ArrowRight size={15} aria-hidden="true" /></Link></p>
              </>
            )}
          </div>
        </section>

        <section {...attrs('rm-try', ' rm-st--wide')} aria-labelledby="rm-try-h">
          {art(4)}
          <div className="rm-st__body">
            <div className="rm-sheet" style={{ maxWidth: 640 }}>
            <div className="rm-head"><p className="rm-label" aria-hidden="true"><Count to={4} run={run('rm-try')} pad={2} prefix="rm" /></p><h2 id="rm-try-h" tabIndex={-1}>직접 풀어 보기</h2></div>
            <p className="rm-lede">코드를 고치고 제출하면 {CASE_SIZES.length}개 테스트 케이스(최대 N={Math.max(...CASE_SIZES).toLocaleString('ko-KR')}, 케이스당 1,000 ms)가 이 브라우저 안에서 채점됩니다. 서버를 거치지 않고, 격리된 실행기가 케이스마다 새로 돌아갑니다. <Link className="rm-link" to="/study/algorithms">알고리즘 문제 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
            </div>
            <div className="rm-monitor" ref={tryRef}>
              <div className="rm-monitor__bezel">
                {wide && nearJudge ? (
                  <Suspense fallback={<JudgeStill compact={false} prefix="rm" />}><RoomJudge auto={motion} prefix="rm" /></Suspense>
                ) : (
                  <JudgeStill compact={!wide} prefix="rm" />
                )}
              </div>
              <div className="rm-monitor__neck" aria-hidden="true" />
              <div className="rm-monitor__foot" aria-hidden="true" />
            </div>
          </div>
        </section>

        <section {...attrs('rm-learn', ' rm-st--wide')} aria-labelledby="rm-learn-h">
          {art(5)}
          <div className="rm-st__body">
            <div className="rm-sheet rm-chart">
              <div className="rm-head"><p className="rm-label" aria-hidden="true"><Count to={5} run={run('rm-learn')} pad={2} prefix="rm" /></p><h2 id="rm-learn-h" tabIndex={-1}>배울 것</h2></div>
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
                        const at = smap.pos[id]
                        if (!t || !at) return null
                        const i = tracks.indexOf(t)
                        const after = smap.edges.filter((e) => e.to === id).map((e) => trackById.get(e.from)?.title).filter(Boolean)
                        return (
                          <li key={id} style={{ left: `${at.x}%`, top: `${at.y}%`, '--i': i } as React.CSSProperties}>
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
            </div>
          </div>
        </section>

        <section {...attrs('rm-join')} aria-labelledby="rm-join-h">
          {art(6)}
          <div className="rm-st__body">
            <div className="rm-head"><p className="rm-label" aria-hidden="true"><Count to={6} run={run('rm-join')} pad={2} prefix="rm" /></p><h2 id="rm-join-h" tabIndex={-1}>함께하려면</h2></div>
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
          </div>
        </section>
        <p className="rm-wordmark" aria-hidden="true">COM’s</p>
      </div>

      <nav className="rm-map" aria-label="403호 안내도">
        <RoomPlan />
        <ol>
          {STATIONS.slice(1).map((s, i) => (
            <li key={s.id} style={{ left: PLAN_AT[i][0] - 22, top: PLAN_AT[i][1] - 22 }}>
              <a href={`#${s.id}`} onClick={goTo(s.id)} aria-current={active === s.id ? 'location' : undefined} aria-label={`${i + 1}. ${s.label}`}>
                <span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
              </a>
            </li>
          ))}
        </ol>
        <p className="rm-map__now" aria-hidden="true">{activeIndex > 0 ? STATIONS[activeIndex].label : ''}</p>
      </nav>
    </main>
  )
}
