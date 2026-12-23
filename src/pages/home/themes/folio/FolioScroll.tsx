import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { type SiteSettings } from '../../../../services/siteSettingsApi'
import { photoUrl } from '../../../../services/albumApi'
import { useCalm } from '../../../../hooks/useCalm'
import { sponsorImageSrc } from '../../../../services/sponsorApi'
import { projectAddressLabel, projectImageHref, safeProjectLinkUrl } from '../../../../utils/appProjectUrls'
import { FOLIO_SCROLL_SECTIONS, FOUNDED_YEAR, MAP_ASPECT, STATUS_LABEL, studyMap } from '../../kit/summaries'
import { Count, Settle } from '../../kit/Count'
import JudgeStill from '../../kit/JudgeStill'
import { CASE_SIZES } from '../../../study/exercises/liveJudge/judgeCases'
import { useHomeData, useRecruit, shortDate } from '../../kit/useHomeData'
import { usePhone } from '../../../../hooks/usePhone'
import { useNear, useReveal, useScrollLoop, useWide } from '../../kit/useScroll'
import Shelf from '../../kit/Shelf'
import { studyPanes } from '../../kit/studyPanes'
import RoomNowCard from '../../RoomNowCard'
import FolioField from './FolioField'

// The scroll-type home of the folio theme (folio + home layout "scenes"). One dark surface, one accent, one left edge.
// Every block is real: the site settings, the public timeline, notices, albums and projects a visitor may read, and one
// working piece (a code judge that runs in this browser). A block with nothing to show says so instead of inventing content.

const FolioJudge = lazy(() => import('../../kit/JudgePanel'))

type Props = {
  member: boolean
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
}

function Letters({ text }: { text: string }) {
  return <>{[...text].map((ch, i) => <span key={i} className="fs-letter" style={{ '--i': i } as React.CSSProperties}>{ch}</span>)}</>
}

function Rule() {
  return <span className="fs-rule" aria-hidden="true" />
}

export default function FolioScroll({ member, settings, activity, recentActivity }: Props) {
  const { recruit, periodIsDefault, cohortState } = useRecruit(settings)
  const calm = useCalm()
  const wide = useWide()
  const phone = usePhone()
  const root = useRef<HTMLElement | null>(null)
  const tryRef = useRef<HTMLDivElement | null>(null)
  const nearJudge = useNear(tryRef, '700px 0px')
  const [active, setActive] = useState<string>(FOLIO_SCROLL_SECTIONS[0].id)
  const { motion, seen, setSeen } = useReveal(root, calm)
  const { ctf, projects, timeline, rollGo, latestNotice, blocks, summary, allProjects, mix, ctfList, tracks, problemCount } = useHomeData()
  const mixMax = Math.max(1, ...mix.map((m) => m.count))
  const projectRows = allProjects.slice(0, wide ? 4 : 2)
  // On a phone the club section with nothing to show is not drawn, nor in the index (once its data has arrived). While it loads it holds
  // its space, so nothing above the reader moves when the answer comes. The numbers of the other sections close the gap.
  const clubEmpty = summary.total + allProjects.length === 0
  const hideClub = phone && clubEmpty && !timeline.isPending && !projects.isPending
  const holdClub = phone && clubEmpty && (timeline.isPending || projects.isPending)
  const sections = FOLIO_SCROLL_SECTIONS.filter((x) => !(x.id === 'fs-club' && hideClub))
  const no = (id: string) => sections.findIndex((x) => x.id === id) + 1
  const panes = studyPanes(tracks)
  const clubRows = summary.rows.slice(0, 6)
  const clubChunks = phone ? [clubRows.slice(0, 3), clubRows.slice(3, 6)].filter((c) => c.length) : [clubRows]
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

  // The first screen after the opening is what the club is doing now: one current activity and one member work, both from real data.
  const liveNow = liveRows[0]
  const nowItem = liveNow
    ? { title: liveNow.title, tag: STATUS_LABEL.live, meta: [liveNow.kind, liveNow.when].filter(Boolean).join(' · '), to: '/activities' }
    : activity ? { title: activity.title, tag: activity.live ? STATUS_LABEL.live : activity.days === 0 ? '오늘' : `D-${activity.days}`, meta: summary.term, to: '/activities#act-upcoming' } : null
  const featuredWork = [...allProjects].sort((a, b) => (b.images?.length ? 1 : 0) - (a.images?.length ? 1 : 0) || (Number(b.viewCount) || 0) - (Number(a.viewCount) || 0))[0]
  const featuredImage = projectImageHref(featuredWork?.images?.[0]?.url)
  // Each number comes from its own source; a number that is not available yet or not at all is left out of the band.
  const smap = studyMap()
  const trackById = new Map(tracks.map((t) => [t.id, t]))
  // The two API-backed figures keep their place (hidden) while the request is in flight, so a late answer never moves the others.
  const figures: { key: string; value: number | null; label: string; hint: string; to: string }[] = [
    { key: 'problems', value: problemCount, label: '알고리즘 문제', hint: '브라우저에서 바로 채점', to: '/study/algorithms' },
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

  // The folio's own writes ride in the kit's scroll batch: the opening mark's squeeze (--mp) and the closing wordmark's wipe (--wp).
  // The mark is squeezed exactly as far as the content rising from below leaves room for it.
  const wideRef = useRef(wide)
  useEffect(() => { wideRef.current = wide })
  useScrollLoop(root, {
    motion,
    deps: [wide, hideClub],
    onActive: setActive,
    setSeen,
    read: ({ el, vh }) => {
      const mark = el.querySelector<HTMLElement>('.fs-opening__mark')
      const rest = el.querySelector<HTMLElement>('.fs-opening__rest')
      const word = el.querySelector<HTMLElement>('.fs-wordmark')
      const restTop = rest ? rest.getBoundingClientRect().top : 0
      const markH = mark ? mark.offsetHeight : 0
      const wordTop = word ? word.getBoundingClientRect().top : 0
      const stick = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--apple-nav-height')) || 44) + 54
      const clamp = (v: number) => Math.min(1, Math.max(0, v))
      return ({ put, motion: on }) => {
        if (!on) return
        if (word) put(el, '--wp', clamp((vh * 1.02 - wordTop) / (vh * 0.4)).toFixed(3))
        put(el, '--mp', mark && wideRef.current ? (1 - Math.min(1, Math.max(0.14, markH ? (restTop - stick - 12) / markH : 1))).toFixed(3) : '0')
      }
    },
  })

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

  const dots = ({ index, count, go }: { index: number; count: number; go: (to: number) => void }) => (
    <div className="fs-dots">
      <button type="button" onClick={() => go(index - 1)} disabled={index === 0} aria-label="이전 칸">‹</button>
      <span aria-hidden="true">{Array.from({ length: count }, (_, k) => <i key={k} data-on={k === index ? '' : undefined} />)}<b>{String(index + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}</b></span>
      <button type="button" onClick={() => go(index + 1)} disabled={index === count - 1} aria-label="다음 칸">›</button>
    </div>
  )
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
            {sections.map((section, i) => (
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
          <div className="fs-head"><p className="fs-label" aria-hidden="true"><Count to={no('fs-now')} run={motion && inView('fs-now')} pad={2} /></p><h2 id="fs-now-h" tabIndex={-1}>지금</h2></div>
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

        {blocks.albums && (
          <div className="fs-band fs-band--photos">
            <ul className="fs-photos" aria-label="동아리 사진">
              {blocks.albums.photos.slice(0, wide ? 4 : 2).map((p) => (
                <li key={p.photoId}>
                  <Link to={p.to}>
                    <img src={photoUrl(p.photoId, 'thumb')} alt="" loading="lazy" decoding="async" width={480} height={360} />
                    <span>{p.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="fs-more"><Link to="/albums">사진 {blocks.albums.photoTotal}장 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
          </div>
        )}

        {!hideClub && (
        <section {...attrs('fs-club')} aria-labelledby="fs-club-h">
          <Rule />
          <div className="fs-head"><p className="fs-label" aria-hidden="true"><Count to={no('fs-club')} run={motion && inView('fs-club')} pad={2} /></p><h2 id="fs-club-h" tabIndex={-1}>활동과 작품</h2></div>
          {holdClub ? <div className="fs-hold" aria-hidden="true" /> : clubEmpty ? (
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
                  {clubChunks.length > 1 ? (
                    <Shelf className="fs-shelf" label="이번 학기 활동" calm={calm} hint={dots} panes={clubChunks.map((rows, k) => ({ key: String(k), label: `${k + 1}`, node: (
                  <ol className="fs-rows" aria-label="이번 학기 활동">
                    {rows.map((row, i) => (
                      <li key={row.id} data-s={row.status} style={{ '--i': i } as React.CSSProperties}>
                        <span className="fs-status">{STATUS_LABEL[row.status]}</span>
                        <strong>{row.title}</strong>
                        <small>{[row.kind, row.when].filter(Boolean).join(' · ')}</small>
                      </li>
                    ))}
                  </ol>
                    ) }))} />
                  ) : (
                  <ol className="fs-rows" aria-label="이번 학기 활동">
                    {clubChunks[0].map((row, i) => (
                      <li key={row.id} data-s={row.status} style={{ '--i': i } as React.CSSProperties}>
                        <span className="fs-status">{STATUS_LABEL[row.status]}</span>
                        <strong>{row.title}</strong>
                        <small>{[row.kind, row.when].filter(Boolean).join(' · ')}</small>
                      </li>
                    ))}
                  </ol>
                  )}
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
            </>
          )}
        </section>
        )}

        {(blocks.cohorts || blocks.records || blocks.hackathon) && (
          <div className="fs-band fs-record">
            <Rule />
            <p className="fs-label">기록</p>
            <ul aria-label="동아리 기록">
              {blocks.cohorts && <li><Link to={blocks.cohorts.to}><strong>{blocks.cohorts.founded}년 창립 · {blocks.cohorts.oldest}기부터 {blocks.cohorts.newest}기까지</strong><small>{blocks.cohorts.generations}개 기수 · 부원 {blocks.cohorts.members}명</small></Link></li>}
              {blocks.records && <li><Link to={blocks.records.to}><strong>수상·대회 기록 {blocks.records.total}건</strong><small>{blocks.records.latest[0]?.title}</small></Link></li>}
              {blocks.hackathon && <li><Link to={blocks.hackathon.to}><strong>{blocks.hackathon.title}</strong><small>해커톤 · {blocks.hackathon.state}</small></Link></li>}
            </ul>
          </div>
        )}

        <section {...attrs('fs-try')} aria-labelledby="fs-try-h">
          <Rule />
          <div className="fs-head">
            <p className="fs-label" aria-hidden="true"><Count to={no('fs-try')} run={motion && inView('fs-try')} pad={2} /></p>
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
          <div className="fs-head"><p className="fs-label" aria-hidden="true"><Count to={no('fs-learn')} run={motion && inView('fs-learn')} pad={2} /></p><h2 id="fs-learn-h" tabIndex={-1}>배울 것</h2></div>
          {phone ? (
            <Shelf className="fs-shelf fs-shelf--nodes" label="분야별 스터디 트랙" calm={calm} hint={dots} panes={panes.map((p) => ({
              key: p.id,
              label: p.title,
              node: (
                <div className="fs-pane">
                  <p className="fs-pane__head"><strong>{p.title}</strong><span className="fs-label">{p.total}</span></p>
                  <ul aria-label={`${p.title} 트랙`}>
                    {p.shown.map((t, i) => (
                      <li key={t.id}>
                        <Link to={`/study/${t.id}`}>
                          <span className="fs-pane__node"><i className="fs-star" style={{ '--d': 6 + Math.min(8, t.chapters), '--i': i } as React.CSSProperties} aria-hidden="true" /></span>
                          <strong>{t.title}</strong>
                          <span className="fs-label">{t.chapters}단원</span>
                          {t.after.length > 0 && <span className="fs-sr">, 먼저 {t.after.join(', ')}</span>}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <p className="fs-more"><Link to="/study">{p.title} {p.total}개 모두 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
                </div>
              ),
            }))} />
          ) : (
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
          )}
        </section>

        <section {...attrs('fs-join')} aria-labelledby="fs-join-h">
          <Rule />
          <div className="fs-head"><p className="fs-label" aria-hidden="true"><Count to={no('fs-join')} run={motion && inView('fs-join')} pad={2} /></p><h2 id="fs-join-h" tabIndex={-1}>함께하려면</h2></div>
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

        {blocks.sponsors && (
          <ul className="fs-band fs-sponsors" aria-label="후원">
            {blocks.sponsors.sponsors.slice(0, 8).map((sp) => {
              const body = sp.logoUrl ? <img src={sponsorImageSrc(sp.logoUrl)} alt={sp.name} loading="lazy" decoding="async" height={28} /> : sp.name
              return <li key={sp.name}>{sp.href ? <a href={sp.href} target="_blank" rel="noreferrer noopener">{body}</a> : <Link to={blocks.sponsors!.to}>{body}</Link>}</li>
            })}
          </ul>
        )}

        <p className="fs-wordmark" aria-hidden="true">COM’s</p>
      </div>
    </main>
  )
}
