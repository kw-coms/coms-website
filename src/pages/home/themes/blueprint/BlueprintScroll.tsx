import { Fragment, lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { type SiteSettings } from '../../../../services/siteSettingsApi'
import { photoUrl, type AlbumSummary } from '../../../../services/albumApi'
import { useCalm } from '../../../../hooks/useCalm'
import { projectImageHref } from '../../../../utils/appProjectUrls'
import { FOUNDED_YEAR, STATUS_LABEL, studyMap, type StatusKey } from '../../kit/summaries'
import { Count } from '../../kit/Count'
import JudgeStill from '../../kit/JudgeStill'
import { CASE_SIZES } from '../../../study/exercises/liveJudge/judgeCases'
import { useHomeData, useRecruit, shortDate } from '../../kit/useHomeData'
import { useNear, useReveal, useScrollLoop, useWide } from '../../kit/useScroll'
import RoomNowCard from '../../RoomNowCard'
import Sheet, { Refs, TitleBlockView, type TitleBlock } from './Sheet'
import Wordmark from './Wordmark'
import Bench from './Bench'
import Assembly from './Assembly'

// The scroll home of the blueprint theme: the club as a set of engineering drawings. Everything is drafted and scrolling draws it.
// Each sheet shows only real data (site settings, the public timeline, projects, notices, the roadmap data) and one working piece,
// the judge. A sheet with nothing to show says so. Motion is switched on by the kit only when allowed; otherwise every line is drawn.

const BpJudge = lazy(() => import('../../kit/JudgePanel'))

type Props = {
  member: boolean
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
}

const SHEETS = [
  { id: 'bp-cover', no: 'A-00', label: '표지' },
  { id: 'bp-now', no: 'A-01', label: '지금' },
  { id: 'bp-club', no: 'A-02', label: '활동' },
  { id: 'bp-apps', no: 'A-03', label: '작품' },
  { id: 'bp-try', no: 'A-04', label: '채점' },
  { id: 'bp-learn', no: 'A-05', label: '배울 것' },
  { id: 'bp-join', no: 'A-06', label: '가입' },
] as const

const NODE_W = 108
const NODE_H = 34
const MAP_W = 1000
const MAP_H = 520

const todayText = () => new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Seoul' }).format(new Date()).replace(/\.\s*/g, '.').replace(/\.$/, '')
const ISO = /^\d{4}-\d{2}-\d{2}$/
const clamp = (v: number) => Math.min(1, Math.max(0, v))

const LANES: StatusKey[] = ['planned', 'live', 'done']

export default function BlueprintScroll({ member, settings, activity, recentActivity }: Props) {
  const { recruit, periodIsDefault, cohortState } = useRecruit(settings)
  const calm = useCalm()
  const wide = useWide()
  const root = useRef<HTMLElement | null>(null)
  const tryRef = useRef<HTMLDivElement | null>(null)
  const nearJudge = useNear(tryRef, '700px 0px')
  const [active, setActive] = useState<string>(SHEETS[0].id)
  const { motion, seen, setSeen } = useReveal(root, calm)
  const { ctf, projects, rollGo, latestNotice, covers, summary, allProjects, mix, ctfList, tracks, problemCount } = useHomeData()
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

  const categories = mix.map((m) => m.key)
  const apps = allProjects.slice(0, 8)

  const smap = studyMap()
  const trackById = new Map(tracks.map((t) => [t.id, t]))

  const facts: [string, string][] = ([
    ...(periodIsDefault ? [] : [['모집 기간', settings.recruitmentPeriod]]),
    ['회비', settings.recruitFee],
    ['동아리방', settings.recruitRoom],
  ] as [string, string][]).filter(([, value]) => value?.trim())
  const contacts = (settings.contactLinks ?? []).filter((link) => link?.label && /^(https?:|mailto:)/.test(link.href))

  // Scroll batch: page parallax (the grid lags the linework) and each drawing's own progress (--dp), read first and written after.
  useScrollLoop(root, {
    motion,
    deps: [wide],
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

  // A drafting cursor: crosshair lines and the pointer's position on the sheet under it, in grid cells of the coarse grid.
  const cross = useRef<HTMLDivElement | null>(null)
  const readout = useRef<HTMLSpanElement | null>(null)
  const onPointerMove = (event: React.PointerEvent) => {
    const box = cross.current
    if (!motion || !box || event.pointerType !== 'mouse') return
    const sheet = (event.target as Element).closest<HTMLElement>('.bp-sheet__paper')
    box.style.setProperty('--cx', `${event.clientX}px`)
    box.style.setProperty('--cy', `${event.clientY}px`)
    if (!sheet) { delete box.dataset.on; return }
    box.dataset.on = ''
    const r = sheet.getBoundingClientRect()
    const x = event.clientX - r.left
    const y = event.clientY - r.top
    const col = Math.min(8, Math.floor((x / r.width) * 8) + 1)
    const row = 'ABCD'[Math.min(3, Math.floor((y / r.height) * 4))]
    if (readout.current) readout.current.textContent = `${row}${col} · X ${(x / 80).toFixed(1)} Y ${(y / 80).toFixed(1)}`
  }
  const onPointerLeave = () => { if (cross.current) delete cross.current.dataset.on }

  const goTo = (id: string) => (event: React.MouseEvent) => {
    event.preventDefault()
    const target = document.getElementById(id)
    if (!target) return
    target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
    target.querySelector<HTMLElement>('h1, h2')?.focus({ preventScroll: true })
  }
  const inView = (id: string) => (motion ? seen.has(id) : true)
  const attrs = (id: string) => ({ 'data-fs-section': id, className: inView(id) ? 'is-in' : '' })
  const run = motion && inView('bp-now')

  // Phone: the same sheets, one column, no pinning. Hide the wiring and fall back to a grouped list.
  const wideMap = wide

  return (
    <main className="bp-scroll theme-home" ref={root} data-motion={motion ? 'on' : undefined} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave}>
      <div className="bp-paper" aria-hidden="true"><i className="bp-paper__fine" /><i className="bp-paper__coarse" /></div>
      <div className="bp-cross" ref={cross} aria-hidden="true"><i className="bp-cross__v" /><i className="bp-cross__h" /><span ref={readout} /></div>

      <section id="bp-cover" data-fs-section="" className={`bp-sheet bp-sheet--cover ${inView('bp-cover') ? 'is-in' : ''}`} aria-labelledby="bp-cover-h">
        <div className="bp-sheet__paper">
          <i className="bp-sheet__grid" aria-hidden="true" />
          <Refs />
          <div className="bp-sheet__in">
            <p className="bp-label bp-cover__label"><span className="bp-no">A-00</span>{settings.homeHeroTitle}{rev ? ` / ${rev}` : ''}</p>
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
            <TitleBlockView tb={tb('A-00', '표지')} project="COM’s" />
          </div>
        </div>
      </section>

      <nav className="bp-index" aria-label="도면 목록">
        <div className="bp-wrap">
          <span className="bp-index__title" aria-hidden="true">도면 목록 {SHEETS.length}매</span>
          <ol>
            {SHEETS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} onClick={goTo(s.id)} aria-current={active === s.id ? 'location' : undefined}><span className="bp-index__n">{s.no}</span>{s.label}</a>
              </li>
            ))}
          </ol>
        </div>
        <span className="bp-index__bar" aria-hidden="true" />
      </nav>

      {member && <div className="bp-wrap"><RoomNowCard /></div>}

      <Sheet id="bp-now" attrs={attrs('bp-now')} project="COM’s" tb={tb('A-01', '지금')} heading={<h2 id="bp-now-h" tabIndex={-1}>지금</h2>}>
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
            ) : <p className="bp-empty">진행 중인 활동이 올라오면 이곳에 나타납니다.</p>}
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
            ) : <p className="bp-empty">부원 작품이 올라오면 이곳에 나타납니다.</p>}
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
      </Sheet>

      <Sheet id="bp-club" attrs={attrs('bp-club')} project="COM’s" tb={tb('A-02', '활동 일정', byDate ? '1칸 = 1개월' : 'NTS')} heading={<h2 id="bp-club-h" tabIndex={-1}>활동 일정</h2>}>
        {rows.length === 0 ? (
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
      </Sheet>

      <Sheet id="bp-apps" attrs={attrs('bp-apps')} project="COM’s" tb={tb('A-03', '부원 작품')} heading={<h2 id="bp-apps-h" tabIndex={-1}>부원 작품</h2>}>
        {apps.length === 0 ? (
          <p className="bp-empty">부원 앱이 올라오면 이곳에 나타납니다.</p>
        ) : (
          <>
            <Assembly apps={apps} categories={categories} />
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
      </Sheet>

      <Sheet id="bp-try" attrs={attrs('bp-try')} project="COM’s" tb={tb('A-04', '채점 시험대')} heading={<h2 id="bp-try-h" tabIndex={-1}>직접 풀어 보기</h2>}>
        <p className="bp-lede">코드를 고치고 제출하면 {CASE_SIZES.length}개 테스트 케이스(최대 N={Math.max(...CASE_SIZES).toLocaleString('ko-KR')}, 케이스당 1,000 ms)가 이 브라우저 안에서 채점됩니다. 서버를 거치지 않고, 격리된 실행기가 케이스마다 새로 돌아갑니다. <Link className="bp-link" to="/study/algorithms">알고리즘 문제 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
        {wide && <Bench />}
        <div className="bp-fixture" ref={tryRef}>
          {wide && nearJudge ? (
            <Suspense fallback={<JudgeStill compact={false} prefix="bp" />}><BpJudge auto={motion} prefix="bp" /></Suspense>
          ) : (
            <JudgeStill compact={!wide} prefix="bp" />
          )}
        </div>
      </Sheet>

      <Sheet id="bp-learn" attrs={attrs('bp-learn')} project="COM’s" tb={tb('A-05', '배선도: 스터디 순서')} heading={<h2 id="bp-learn-h" tabIndex={-1}>배울 것</h2>}>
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
                const vertical = Math.abs(bx - ax) < NODE_W * 0.9
                let d: string
                let p: [number, number, number, number]
                if (vertical) {
                  const s = Math.sign(by - ay) || 1
                  p = [ax, ay + (s * NODE_H) / 2, bx, by - (s * NODE_H) / 2]
                  d = `M${p[0]} ${p[1]}V${p[3]}`
                } else {
                  const s = Math.sign(bx - ax)
                  const x1 = ax + (s * NODE_W) / 2
                  const x2 = bx - (s * NODE_W) / 2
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
                    <li key={id} style={{ left: `${at.x}%`, top: `${at.y}%` }}>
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
      </Sheet>

      <Sheet id="bp-join" attrs={attrs('bp-join')} project="COM’s" tb={tb('A-06', '승인란')} heading={<h2 id="bp-join-h" tabIndex={-1}>함께하려면</h2>}>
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
      </Sheet>
    </main>
  )
}
