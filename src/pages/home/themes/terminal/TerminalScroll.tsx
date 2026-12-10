import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { type SiteSettings } from '../../../../services/siteSettingsApi'
import { photoUrl, type AlbumSummary } from '../../../../services/albumApi'
import { useCalm } from '../../../../hooks/useCalm'
import { projectAddressLabel, projectImageHref, safeProjectLinkUrl } from '../../../../utils/appProjectUrls'
import { FOUNDED_YEAR, STATUS_LABEL, studyMap } from '../../kit/summaries'
import { Count } from '../../kit/Count'
import JudgeStill from '../../kit/JudgeStill'
import { CASE_SIZES } from '../../../study/exercises/liveJudge/judgeCases'
import { useHomeData, useRecruit, shortDate } from '../../kit/useHomeData'
import { useNear, useReveal, useScrollLoop, useWide } from '../../kit/useScroll'
import RoomNowCard from '../../RoomNowCard'
import TerminalField from './TerminalField'

// The scroll home of the terminal theme: one shell session on a phosphor display, and scrolling runs it. Every scene is a command
// whose output is the real data (current activity, activities, member apps, the working judge, the study roadmap, recruitment).
// Nothing is invented: a block with no data says so. The judge is the kit's real one; the status line at the bottom is the
// section navigation. Under reduced motion or lite mode the page is the finished session (the component never sets data-motion).

const Judge = lazy(() => import('../../kit/JudgePanel'))

type Props = {
  member: boolean
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
}

const SECTIONS = [
  { id: 'tm-now', label: '지금', cmd: 'cat now.txt' },
  { id: 'tm-club', label: '활동·작품', cmd: 'ls -l activities/ apps/' },
  { id: 'tm-try', label: '직접 풀기', cmd: './judge solution.js' },
  { id: 'tm-learn', label: '배울 것', cmd: 'tree study/' },
  { id: 'tm-join', label: '가입', cmd: './join' },
] as const

// 5x7 dot-matrix wordmark. Pure SVG: scales exactly, needs no font, and every lit dot can glow like a phosphor.
const GLYPH: Record<string, string[]> = {
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#', '#...#', '#...#'],
  "'": ['.#', '.#', '#.', '..', '..', '..', '..'],
  s: ['.....', '.....', '.####', '#....', '.###.', '....#', '####.'],
}
const WORD = ['C', 'O', 'M', "'", 's']
const DOTS = (() => {
  const dots: { x: number; y: number }[] = []
  let x = 0
  for (const ch of WORD) {
    const g = GLYPH[ch]
    g.forEach((row, y) => [...row].forEach((c, i) => { if (c === '#') dots.push({ x: x + i, y }) }))
    x += g[0].length + 1
  }
  return { dots, cols: x - 1 }
})()

function Wordmark() {
  const { dots, cols } = DOTS
  return (
    <svg className="tm-mark" viewBox={`-0.5 -0.5 ${cols + 1} 8`} aria-hidden="true" focusable="false">
      {dots.map((d, k) => <rect key={k} x={d.x + 0.07} y={d.y + 0.07} width={0.86} height={0.86} rx={0.1} style={{ '--c': d.x } as React.CSSProperties} />)}
    </svg>
  )
}

function Prompt({ user, cmd, as: Tag = 'span' }: { user: string; cmd: string; as?: 'span' | 'p' }) {
  return (
    <Tag className="tm-line" aria-hidden="true">
      <span className="tm-ps">{user}@coms:~$</span>{' '}
      <span className="tm-typed" style={{ '--n': cmd.length } as React.CSSProperties}>{cmd}</span><i className="tm-caret" />
    </Tag>
  )
}

export default function TerminalScroll({ member, settings, activity, recentActivity }: Props) {
  const { recruit, periodIsDefault, cohortState } = useRecruit(settings)
  const calm = useCalm()
  const wide = useWide()
  const root = useRef<HTMLElement | null>(null)
  const tryRef = useRef<HTMLDivElement | null>(null)
  const nearJudge = useNear(tryRef, '700px 0px')
  const [active, setActive] = useState<string>(SECTIONS[0].id)
  const { motion, seen, setSeen } = useReveal(root, calm)
  const { ctf, projects, rollGo, latestNotice, covers, summary, allProjects, mix, ctfList, tracks, problemCount } = useHomeData()
  const user = member ? 'member' : 'guest'
  const liveRows = summary.rows.filter((row) => row.status === 'live')
  const projectRows = allProjects.slice(0, wide ? 5 : 3)
  const smap = studyMap()
  const trackById = new Map(tracks.map((t) => [t.id, t]))
  const year = new Date().getFullYear()
  const nextText = activity ? `${activity.title} · ${activity.live ? '진행 중' : activity.days === 0 ? '오늘' : `D-${activity.days}`}` : ''

  // The boot log: facts the club's own settings and timeline state.
  const boot: [string, string][] = [
    ['창립', `${FOUNDED_YEAR}년 · ${year - FOUNDED_YEAR}주년`],
    ...(summary.total ? [['이번 학기', `${summary.term ? `${summary.term} · ` : ''}활동 ${summary.total}건`] as [string, string]] : []),
    ...(nextText ? [['다음', nextText] as [string, string]] : []),
    ['모집', cohortState],
    ...(settings.recruitRoom ? [['동아리방', settings.recruitRoom] as [string, string]] : []),
  ]

  const liveNow = liveRows[0]
  const nowItem = liveNow
    ? { title: liveNow.title, tag: STATUS_LABEL.live, meta: [liveNow.kind, liveNow.when].filter(Boolean).join(' · '), to: '/activities' }
    : activity ? { title: activity.title, tag: activity.live ? STATUS_LABEL.live : activity.days === 0 ? '오늘' : `D-${activity.days}`, meta: summary.term, to: '/activities#act-upcoming' } : null
  const featuredWork = [...allProjects].sort((a, b) => (b.images?.length ? 1 : 0) - (a.images?.length ? 1 : 0) || (Number(b.viewCount) || 0) - (Number(a.viewCount) || 0))[0]
  const recruitMeta = settings.recruitCohort ? `${settings.recruitCohort}${periodIsDefault ? '' : ` · ${settings.recruitmentPeriod}`}` : periodIsDefault ? '' : settings.recruitmentPeriod

  const figures: { key: string; value: number | null; label: string; hint: string; to: string }[] = [
    { key: 'problems', value: problemCount, label: '알고리즘 문제', hint: '브라우저에서 바로 채점', to: '/study/algorithms' },
    ...(ctfList.length ? [{ key: 'ctf', value: ctfList.length, label: 'CTF 문제', hint: `${new Set(ctfList.map((c) => c.category)).size}개 분야`, to: '/study/ctf' }] : ctf.isPending ? [{ key: 'ctf', value: null, label: 'CTF 문제', hint: ' ', to: '/study/ctf' }] : []),
    { key: 'tracks', value: tracks.length, label: '스터디 트랙', hint: `${tracks.reduce((n, t) => n + t.chapters, 0)}개 단원`, to: '/study' },
    ...(allProjects.length ? [{ key: 'apps', value: allProjects.length, label: '부원 앱', hint: `${mix.length}개 분야`, to: '/apps' }] : projects.isPending ? [{ key: 'apps', value: null, label: '부원 앱', hint: ' ', to: '/apps' }] : []),
  ]
  const facts: [string, string][] = ([
    ...(periodIsDefault ? [] : [['모집 기간', settings.recruitmentPeriod]]),
    ['회비', settings.recruitFee],
    ['동아리방', settings.recruitRoom],
  ] as [string, string][]).filter(([, value]) => value?.trim())
  const contacts = (settings.contactLinks ?? []).filter((link) => link?.label && /^(https?:|mailto:)/.test(link.href))

  useScrollLoop(root, { motion, deps: [wide], onActive: setActive, setSeen })

  // The judge drives the whole screen's mood while it runs (a data attribute, no render).
  useEffect(() => {
    const el = root.current
    if (!el) return
    const on = (event: Event) => {
      const stage = (event as CustomEvent).detail?.stage
      if (stage === 'start') el.dataset.judge = 'run'
      else if (stage === 'verdict') { el.dataset.judge = 'done'; window.setTimeout(() => { if (el.dataset.judge === 'done') delete el.dataset.judge }, 1600) }
    }
    window.addEventListener('fs:judge', on)
    return () => window.removeEventListener('fs:judge', on)
  }, [])

  const onPointerMove = (event: React.PointerEvent) => {
    if (!motion) return
    if (event.clientY < window.innerHeight && root.current) {
      root.current.style.setProperty('--lx', ((event.clientX / window.innerWidth - 0.5) * 2).toFixed(2))
      root.current.style.setProperty('--ly', ((event.clientY / window.innerHeight - 0.4) * 2).toFixed(2))
    }
  }
  const goTo = (id: string) => (event: React.MouseEvent) => {
    event.preventDefault()
    const target = document.getElementById(id)
    if (!target) return
    target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
    target.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
  }
  const inView = (id: string) => (motion ? seen.has(id) : true)
  const attrs = (id: string) => ({ id, 'data-fs-section': '', className: `tm-section${inView(id) ? ' is-in' : ''}` })
  const head = (id: string, title: string, cmd: string) => (
    <h2 id={`${id}-h`} tabIndex={-1} className="tm-h">
      <span className="tm-sr">{title}</span>
      <Prompt user={user} cmd={cmd} />
    </h2>
  )

  return (
    <main className="tm-scroll theme-home" ref={root} data-motion={motion ? 'on' : undefined} onPointerMove={onPointerMove}>
      <TerminalField calm={calm} />
      <nav className="tm-status" aria-label="이 페이지의 구성">
        <span className="tm-status__host" aria-hidden="true">[coms]</span>
        <ol>
          {SECTIONS.map((section, i) => (
            <li key={section.id}>
              <a href={`#${section.id}`} onClick={goTo(section.id)} aria-current={active === section.id ? 'location' : undefined}>
                <span aria-hidden="true">{i + 1}:</span>{section.label}
              </a>
            </li>
          ))}
        </ol>
        <span className="tm-status__pos" aria-hidden="true"><i /></span>
      </nav>

      <div className="tm-inner">
        <header className="tm-opening">
          <p className="tm-label">{settings.homeHeroTitle} / {settings.semesterLabel}</p>
          <dl className="tm-boot" aria-label="동아리 현재 상태">
            {boot.map(([term, value], i) => <div key={term} style={{ '--i': i } as React.CSSProperties}><dt>{term}</dt><dd>{value}</dd></div>)}
          </dl>
          <Wordmark />
          <div className="tm-opening__rest">
            <h1>{String(settings.homeHeroCopy ?? '').split('\n').map((line, i, all) => <span key={i} className="tm-hline">{line}{i < all.length - 1 ? '\n' : ''}</span>)}</h1>
            <div className="tm-actions">
              <Link className="tm-cta tm-cta--go" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
              <Link className="tm-cta" to="/activities">활동 둘러보기</Link>
            </div>
          </div>
        </header>

        {member && <RoomNowCard />}

        <section {...attrs('tm-now')} aria-labelledby="tm-now-h">
          {head('tm-now', '지금', 'cat now.txt')}
          <div className="tm-out">
            {nowItem && (
              <Link className="tm-now" to={nowItem.to} style={{ '--i': 0 } as React.CSSProperties}>
                <span className="tm-key">지금 하는 일</span>
                <b className="tm-tag">{nowItem.tag}</b>
                <strong className="tm-big">{nowItem.title}</strong>
                {nowItem.meta && <small>{nowItem.meta}</small>}
              </Link>
            )}
            {featuredWork && (
              <Link className="tm-now" to={`/apps/${featuredWork.id}`} style={{ '--i': 1 } as React.CSSProperties}>
                <span className="tm-key">부원 작품{featuredWork.madeBy ? ` · ${featuredWork.madeBy}` : ''}</span>
                <strong className="tm-big">{featuredWork.title}</strong>
                {featuredWork.description && <small>{featuredWork.description}</small>}
              </Link>
            )}
            <Link className="tm-now tm-now--recruit" to="/recruit" style={{ '--i': 2 } as React.CSSProperties}>
              <span className="tm-key">모집</span>
              <strong className="tm-mid">{recruit.label}</strong>
              {recruitMeta && <small>{recruitMeta}</small>}
              {latestNotice && <small>최근 공지 · {shortDate(latestNotice.createdAt)} {latestNotice.title}</small>}
            </Link>
          </div>
          <p className="tm-cmd2"><Prompt user={user} cmd="wc -l problems ctf study apps" as="span" /></p>
          <ul className="tm-figs" aria-label="COM’s에서 할 수 있는 것">
            {figures.map((f) => (
              <li key={f.key} data-pending={f.value === null ? '' : undefined} aria-hidden={f.value === null ? true : undefined}>
                <Link to={f.to} tabIndex={f.value === null ? -1 : undefined}>
                  <b className="tm-figs__n">{f.value === null ? '00' : <Count to={f.value} run={motion && inView('tm-now')} wait={!rollGo} prefix="tm" />}</b>
                  <span className="tm-figs__label">{f.label}</span>
                  <small>{f.hint}</small>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section {...attrs('tm-club')} aria-labelledby="tm-club-h">
          {head('tm-club', '활동과 작품', 'ls -l activities/')}
          {summary.total + allProjects.length === 0 ? (
            <p className="tm-empty">공개된 활동 기록과 프로젝트가 올라오면 이곳에 나타납니다.</p>
          ) : (
            <>
              {summary.total > 0 ? (
                <div className="tm-out">
                  <p className="tm-total">total {summary.total}{summary.term ? ` · ${summary.term}` : ''}</p>
                  <ol className="tm-ls" aria-label="이번 학기 활동">
                    {summary.rows.slice(0, 7).map((row, i) => (
                      <li key={row.id} data-s={row.status} style={{ '--i': i } as React.CSSProperties}>
                        <Link to="/activities">
                          <span className="tm-st">{STATUS_LABEL[row.status]}</span>
                          <span className="tm-kind">{row.kind}</span>
                          <span className="tm-when">{row.when}</span>
                          <strong>{row.title}/</strong>
                        </Link>
                      </li>
                    ))}
                  </ol>
                  <p className="tm-more"><Link to="/activities">활동 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
                </div>
              ) : <p className="tm-empty">이번 학기 공개 활동이 아직 없습니다.</p>}
              {projectRows.length > 0 && (
                <>
                  <p className="tm-cmd2"><Prompt user={user} cmd="ls -l apps/" as="span" /></p>
                  <div className="tm-out">
                    <p className="tm-total">total {allProjects.length}{mix.length ? ` · ${mix.slice(0, 4).map((m) => `${m.name} ${m.count}`).join(' · ')}` : ''}</p>
                    <ul className="tm-ls tm-ls--apps" aria-label="부원 앱">
                      {projectRows.map((row, i) => {
                        const href = safeProjectLinkUrl(row.linkUrl)
                        const image = projectImageHref(row.images?.[0]?.url)
                        return (
                          <li key={row.id} style={{ '--i': i } as React.CSSProperties}>
                            <span className="tm-kind">{row.eyebrow || row.categoryName || row.category || 'app'}</span>
                            <span className="tm-by">{row.madeBy}</span>
                            <div className="tm-app">
                              <Link className="tm-app__title" to={`/apps/${row.id}`}>{row.title}/</Link>
                              {row.description && <small>{row.description}</small>}
                              {href && <a className="tm-app__url" href={href} target="_blank" rel="noreferrer noopener">{projectAddressLabel(row.linkUrl, row.displayUrl)}</a>}
                            </div>
                            {image && <img src={image} alt="" loading="lazy" decoding="async" width={160} height={100} />}
                          </li>
                        )
                      })}
                    </ul>
                    <p className="tm-more"><Link to="/apps">{`부원 앱 ${allProjects.length}개 전체 보기`}<ArrowRight size={15} aria-hidden="true" /></Link></p>
                  </div>
                </>
              )}
              {covers.length > 0 && (
                <>
                  <p className="tm-cmd2"><Prompt user={user} cmd="ls albums/" as="span" /></p>
                  <ul className="tm-photos" aria-label="공개 앨범">
                    {covers.slice(0, 3).map((album: AlbumSummary, i) => (
                      <li key={album.id} style={{ '--i': i } as React.CSSProperties}>
                        <Link to={`/albums/${album.id}`}>
                          <img src={photoUrl(album.coverPhotoId as number, 'thumb')} alt="" loading="lazy" decoding="async" width={480} height={360} />
                          <span>{album.title}/</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </section>

        <section {...attrs('tm-try')} aria-labelledby="tm-try-h">
          {head('tm-try', '직접 풀어 보기', './judge solution.js')}
          <p className="tm-lede"># 코드를 고치고 제출하면 {CASE_SIZES.length}개 테스트 케이스(최대 N={Math.max(...CASE_SIZES).toLocaleString('ko-KR')}, 케이스당 1,000 ms)가 이 브라우저 안에서 채점됩니다. 서버를 거치지 않고, 격리된 실행기가 케이스마다 새로 돌아갑니다. <Link className="tm-link" to="/study/algorithms">알고리즘 문제 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
          <div className="tm-try__panel" ref={tryRef}>
            {wide && nearJudge ? (
              <Suspense fallback={<JudgeStill compact={false} prefix="tm" />}><Judge auto={motion} prefix="tm" /></Suspense>
            ) : (
              <JudgeStill compact={!wide} prefix="tm" />
            )}
          </div>
        </section>

        <section {...attrs('tm-learn')} aria-labelledby="tm-learn-h">
          {head('tm-learn', '배울 것', 'tree study/')}
          <div className="tm-tree">
            {smap.groups.map((g) => (
              <Fragment key={g.id}>
                <div className="tm-grp">
                  <p className="tm-grp__name">{g.title}/</p>
                  <ul aria-label={`${g.title} 트랙`}>
                    {g.courses.map((id, k) => {
                      const t = trackById.get(id)
                      if (!t) return null
                      const after = smap.edges.filter((e) => e.to === id).map((e) => trackById.get(e.from)?.title).filter(Boolean)
                      return (
                        <li key={id} style={{ '--i': k } as React.CSSProperties}>
                          <span className="tm-br" aria-hidden="true">{k === g.courses.length - 1 ? '└──' : '├──'}</span>
                          <Link to={`/study/${t.id}`}>
                            <strong>{t.title}</strong>
                            <span className="tm-n">{t.chapters}단원</span>
                            {after.length > 0 && <small>← 먼저 {after.join(', ')}</small>}
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              </Fragment>
            ))}
          </div>
        </section>

        <section {...attrs('tm-join')} aria-labelledby="tm-join-h">
          {head('tm-join', '함께하려면', './join')}
          <div className="tm-join">
            <p className="tm-join__state">{cohortState}</p>
            {(facts.length > 0 || contacts.length > 0) && (
              <dl className="tm-facts">
                {facts.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
                {contacts.length > 0 && <div><dt>문의</dt><dd>{contacts.map((link) => <a key={link.href} href={link.href}>{link.label}</a>)}</dd></div>}
              </dl>
            )}
            <div className="tm-actions">
              <Link className="tm-cta tm-cta--go" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
              <Link className="tm-cta" to="/recruit-notice">모집 공지 보기</Link>
            </div>
            {periodIsDefault && settings.recruitmentPeriod && <p className="tm-join__note"># {settings.recruitmentPeriod}</p>}
          </div>
        </section>

        <p className="tm-end" aria-hidden="true"><span className="tm-ps">{user}@coms:~$</span> <i className="tm-caret tm-caret--on" /></p>
      </div>
    </main>
  )
}
