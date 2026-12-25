import PageHeading from '../../components/PageHeading'
import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../../contexts/useAuth'
import { listStudyGroups } from '../../services/studyGroupApi'
import { listStudyCourseProgress } from '../../services/studyCourseProgressApi'
import { groupCounts, GROUPS_KEY } from './groups/studyGroupHelpers'
import { GroupCards } from './groups/StudyGroupCards'
import { ArrowRight, Binary, CircuitBoard, Code2, Coffee, Cpu, Database, FileSearch, Flag, GitBranch, Globe, Hash, LockKeyhole, Puzzle, ScrollText, Server, Smartphone, Sparkles, Terminal } from 'lucide-react'
import { STUDIES } from './studies'
import { studyOutline } from './studyOutline'
import { hasCoursePractice } from './practice/coursePracticeIds'
import { certificationCards } from './practice/certificationDirectory'
import { studyProgressKey } from './progress/useCourseProgress'
import { readProgress } from './exercises/progress'
import './study.css'
import './roadmap/roadmap.css'
import './units/unit.css'
import MapBoundary from './roadmap/MapBoundary'
import PathsSection from './units/PathsSection'
import { sanitizeProgress, type RoadmapStatus } from './roadmap/roadmapModel'

const StudyRoadmap = lazy(() => import('./roadmap/StudyRoadmap'))
const StudyPracticeSummary = lazy(() => import('./exercises/StudyPracticeSummary'))
const StudyHubOverview = lazy(() => import('./exercises/StudyPracticeSummary').then((m) => ({ default: m.StudyHubOverview })))

/** One mark per subject: a glyph on a tile, so the six cards are told apart at a glance. */
const GLYPHS: Record<string, ReactNode> = {
  'java-advanced': <Coffee size={22} strokeWidth={2} />,
  'web-advanced': <span className="study-glyph-text">&lt;/&gt;</span>,
  'sql-advanced': <Database size={22} strokeWidth={2} />,
  'algo-advanced': <Binary size={22} strokeWidth={2} />,
  'cpp-modern': <span className="study-glyph-text study-glyph-big">C++</span>,
  'linux-systems': <Terminal size={22} strokeWidth={2} />,
  web: <span className="study-glyph-text">&lt;/&gt;</span>,
  'web-intermediate': <span className="study-glyph-text">&lt;/&gt;</span>,
  arduino: <CircuitBoard size={22} strokeWidth={2} />,
  c: <span className="study-glyph-text study-glyph-big">C</span>,
  'c-intermediate': <span className="study-glyph-text study-glyph-big">C</span>,
  cpp: <span className="study-glyph-text study-glyph-big">C++</span>,
  'java-intermediate': <Coffee size={22} strokeWidth={2} />,
  java: <Coffee size={22} strokeWidth={2} />,
  python: <span className="study-glyph-text">Py</span>,
  'python-intermediate': <span className="study-glyph-text">Py</span>,
  'python-advanced': <span className="study-glyph-text">Py</span>,
  'algo-basics': <Binary size={22} strokeWidth={2} />,
  'algo-intermediate': <GitBranch size={22} strokeWidth={2} />,
  'algo-math': <Hash size={22} strokeWidth={2} />,
  sql: <Database size={22} strokeWidth={2} />,
  'sql-intermediate': <Database size={22} strokeWidth={2} />,
  android: <Smartphone size={22} strokeWidth={2} />,
  'app-intermediate': <Smartphone size={22} strokeWidth={2} />,
  app: <Smartphone size={22} strokeWidth={2} />,
  'git-intermediate': <GitBranch size={22} strokeWidth={2} />,
  git: <GitBranch size={22} strokeWidth={2} />,
  prompt: <Sparkles size={22} strokeWidth={2} />,
  security: <LockKeyhole size={22} strokeWidth={2} />,
  network: <Globe size={22} strokeWidth={2} />,
  'secure-coding': <LockKeyhole size={22} strokeWidth={2} />,
  crypto: <LockKeyhole size={22} strokeWidth={2} />,
  'crypto-math': <Hash size={22} strokeWidth={2} />,
  'cs-basics': <Hash size={22} strokeWidth={2} />,
  'linux-basics': <Terminal size={22} strokeWidth={2} />,
  'web-hacking': <Globe size={22} strokeWidth={2} />,
  'app-hacking': <Smartphone size={22} strokeWidth={2} />,
  'system-hacking': <Server size={22} strokeWidth={2} />,
  'pwnable': <Cpu size={22} strokeWidth={2} />,
  'reversing': <Binary size={22} strokeWidth={2} />,
  'log-analysis': <ScrollText size={22} strokeWidth={2} />,
  'forensics': <FileSearch size={22} strokeWidth={2} />,
  'misc': <Puzzle size={22} strokeWidth={2} />,
}

const tracks = [
  { id: 'foundation', title: '컴퓨터와 리눅스 기초', note: '비트와 터미널부터. 보안·시스템 공부의 첫 단계예요', ids: ['cs-basics', 'linux-basics'] },
  { id: 'programming', title: '프로그래밍과 데이터', note: '처음 쓰는 코드부터 데이터를 읽는 방법까지', ids: ['web', 'web-intermediate', 'web-advanced', 'c', 'c-intermediate', 'linux-systems', 'cpp', 'cpp-modern', 'java', 'java-intermediate', 'java-advanced', 'python', 'python-intermediate', 'python-advanced', 'sql', 'sql-intermediate', 'sql-advanced'] },
  { id: 'algorithm', title: '알고리즘', note: '풀이를 구현하고 원리까지 증명해요', ids: ['algo-basics', 'algo-intermediate', 'algo-advanced', 'algo-math'] },
  { id: 'making', title: '직접 만들기', note: '화면과 회로를 설계하고 결과를 확인해요', ids: ['arduino', 'android', 'app', 'app-intermediate'] },
  { id: 'working', title: '함께 만들고 지키기', note: '협업 도구와 AI 사용, 서비스 보안의 기본', ids: ['git', 'git-intermediate', 'prompt', 'security', 'network', 'secure-coding', 'crypto', 'crypto-math'] },
  { id: 'security-deep', title: '보안 심화', note: 'CTF 분야별로 공격 원리와 방어를 깊게 파고들어요', ids: ['web-hacking', 'app-hacking', 'system-hacking', 'pwnable', 'reversing', 'log-analysis', 'forensics', 'misc'] },
]

/** Problem id prefix -> studies it belongs to. Kept here so the hub can tell, without loading the problem lists, which cards will show a resume link. */
const ID_PREFIX_STUDIES: Array<[string, string[]]> = [['web-', ['web']], ['c-', ['c']], ['java-', ['java']], ['py-', ['python']], ['core-', ['c', 'java', 'python']], ['dc-', ['c', 'java', 'python']]]

/** Studies with a last-worked-on problem in saved progress; the Arduino card never has one. */
function studiesWithResume() {
  const ids = new Set<string>()
  for (const [id, entry] of Object.entries(readProgress())) {
    if (!(entry.lastAt > 0)) continue
    for (const [prefix, studies] of ID_PREFIX_STUDIES) if (id.startsWith(prefix)) studies.forEach((study) => ids.add(study))
  }
  return ids
}

const VIEW_KEY = 'coms-study-hub-view'
const readView = (): 'map' | 'list' | null => { try { const stored = localStorage.getItem(VIEW_KEY); return stored === 'list' || stored === 'map' ? stored : null } catch { return null } }

export default function StudyHubPage() {
  // Decided before the lazy summaries arrive, so each card reserves its "이어서 풀기" row only when it will be shown.
  const { user, loading: authLoading } = useAuth()
  const memberId = String(user?.studentId ?? '')
  const progress = useQuery({ queryKey: studyProgressKey(memberId), queryFn: listStudyCourseProgress, enabled: Boolean(memberId) })
  // The whole reply is checked first (rows that are null or have no chapter list are dropped); anything but a list counts as a failed load.
  const safe = progress.isSuccess ? sanitizeProgress(progress.data) : null
  const practiceCount = (id: string) => { const row = Array.isArray(progress.data) ? progress.data.find((r) => r?.courseId === id) : undefined; return Array.isArray(row?.practices) ? row.practices.length : 0 }
  const nextChapter = Object.entries(safe ?? {}).filter(([, chapters]) => chapters.length > 0).map(([id, chapters]) => ({
    id,
    section: studyOutline[id]?.find((chapter) => !chapters.includes(chapter.id)),
  })).find((entry) => entry.section)
  // What the map may show: nothing while the account or the rows load, a retry on failure, the login hint only for guests.
  const roadmapProgress = user ? safe : null
  const roadmapStatus: RoadmapStatus = authLoading ? 'loading' : !user ? 'guest' : progress.isError || (progress.isSuccess && !roadmapProgress) ? 'error' : roadmapProgress ? 'ready' : 'loading'
  const [stored, setStored] = useState(readView)
  const [picked, setPicked] = useState<{ view: 'map' | 'list'; hash: string } | null>(null)
  const { hash } = useLocation()
  // A link to one track (#study-track-...) points into the list, so it opens that tab (without remembering it) until the visitor picks a tab.
  const wantsTrack = hash.startsWith('#study-track-')
  const view: 'map' | 'list' = picked && picked.hash === hash ? picked.view : wantsTrack ? 'list' : (picked?.view ?? stored ?? 'map')
  const chooseView = (next: 'map' | 'list') => { setPicked({ view: next, hash }); setStored(next); try { localStorage.setItem(VIEW_KEY, next) } catch { /* private mode: the choice just is not remembered */ } }
  useEffect(() => { if (wantsTrack && view === 'list') document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }) }, [wantsTrack, view, hash])
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const order: Array<'map' | 'list'> = ['map', 'list']
    const at = order.indexOf(view)
    const next = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? order[(at + 1) % 2] : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? order[(at + 1) % 2] : event.key === 'Home' ? 'map' : event.key === 'End' ? 'list' : null
    if (!next) return
    event.preventDefault()
    chooseView(next)
    tabRefs.current[next]?.focus()
  }
  const goList = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    chooseView('list')
    window.setTimeout(() => { const list = document.getElementById('study-hub-list'); list?.focus({ preventScroll: true }); list?.scrollIntoView({ block: 'start' }) }, 60)
  }
  const groups = useQuery({ queryKey: [...GROUPS_KEY, user?.studentId], queryFn: () => listStudyGroups() })
  const resumable = studiesWithResume()
  const hasProgress = resumable.size > 0
  return (
    <div className="study-hub" role="main">
      <div className="study-hub-inner">
        <div className="study-hub-head">
          <div className="study-hub-title">
            <PageHeading>스터디 자료</PageHeading>
          </div>
        </div>
        <section className={view === 'map' ? 'rm-section' : 'rm-section rm-section--list'} aria-labelledby="study-map-title">
          <h2 id="study-map-title" className="sr-only">스터디 지도</h2>
          <a className="rm-skip" href="#study-hub-list" onClick={goList}>강의 목록으로 이동</a>
          <div className="rm-section-head">
            <div className="rm-seg" role="tablist" aria-label="스터디 보기">
              {(['map', 'list'] as const).map((id) => <button key={id} ref={(node) => { tabRefs.current[id] = node }} type="button" role="tab" id={`study-tab-${id}`} aria-selected={view === id} aria-controls={`study-panel-${id}`} tabIndex={view === id ? 0 : -1} onClick={() => chooseView(id)} onKeyDown={onTabKey}>{id === 'map' ? '지도' : '과목 목록'}</button>)}
            </div>
            <div className="rm-quick">
              {view === 'map' && nextChapter?.section && <Link to={`/study/${nextChapter.id}#${nextChapter.section.id}`} title={`${STUDIES.find((study) => study.id === nextChapter.id)?.title} · ${nextChapter.section.title}`}><ArrowRight size={16} aria-hidden="true" />강의 이어가기<span className="sr-only"> {STUDIES.find((study) => study.id === nextChapter.id)?.title} · {nextChapter.section.title}</span></Link>}
              <Link to="/study/algorithms"><Code2 size={16} aria-hidden="true" />알고리즘 문제<span className="sr-only"> 오늘의 문제 · 주간 문제</span></Link>
              <Link to="/study/ctf"><Flag size={16} aria-hidden="true" />CTF 문제실<span className="sr-only"> 문제 자료 분석 · 플래그 제출</span></Link>
            </div>
          </div>
          <div role="tabpanel" id="study-panel-map" aria-labelledby="study-tab-map" hidden={view !== 'map'}>
            {view === 'map' && <MapBoundary onList={() => chooseView('list')}>
              <Suspense fallback={<div className="rm"><div className="rm-stage" aria-hidden="true" /></div>}><StudyRoadmap status={roadmapStatus} progress={roadmapProgress} onRetry={() => { void progress.refetch() }} /></Suspense>
            </MapBoundary>}
          </div>
        </section>
        <div role="tabpanel" id="study-panel-list" aria-labelledby="study-tab-list" hidden={view !== 'list'}>
          {/* The map already draws the tracks (= Paths); the list view gets them as cards. */}
          <PathsSection />
          <div className="study-hub-list-head">
            <Suspense fallback={<div className="study-overview" aria-hidden="true" />}><StudyHubOverview reserveResume={hasProgress} /></Suspense>
            {nextChapter?.section && <Link className="study-overview-resume" to={`/study/${nextChapter.id}#${nextChapter.section.id}`}>
              <ArrowRight size={18} aria-hidden="true" /><span><b>강의 이어가기</b> {STUDIES.find((study) => study.id === nextChapter.id)?.title} · {nextChapter.section.title}</span>
            </Link>}
          </div>
        <nav id="study-hub-list" tabIndex={-1} className="study-hub-track-links" aria-label="스터디 분야">
          {tracks.map((track) => <a key={track.id} href={`#study-track-${track.id}`}>{track.title}</a>)}
          <a href="#study-track-certifications">자격증 준비</a>
        </nav>
        {tracks.map((track) => <section key={track.id} className="study-hub-track" aria-labelledby={`study-track-${track.id}`}>
          <div className="study-hub-track-head"><h2 id={`study-track-${track.id}`}>{track.title}</h2><p>{track.note}</p></div>
          <ul className="study-hub-grid">{STUDIES.filter((study) => track.ids.includes(study.id)).map((study) => {
            const done = safe?.[study.id]?.length ?? 0
            const practices = practiceCount(study.id)
            return (
              <li key={study.id} className="study-card">
                {/* One card, several links: the title link is stretched over the card (::after), the practice links sit above it. */}
                <span className="study-card-head">
                  <span className="study-tile" aria-hidden="true">{GLYPHS[study.id]}</span>
                  <span className="study-card-titles">
                    <h2 className="study-card-title"><Link to={`/study/${study.id}`} className="study-card-link">{study.title}</Link></h2>
                    <span className="study-card-sub">{study.subtitle}</span>
                  </span>
                </span>
                <ArrowRight className="study-card-go" size={16} aria-hidden="true" />
                <span className="study-card-desc">{study.description}</span>
                {done > 0 && <span className="study-card-done">강의 {done}개 완료</span>}
                <Link className="study-card-unit" to={`/study/units/${study.id}`}>Unit 상세 보기<span className="sr-only"> {study.title}</span></Link>
                {hasCoursePractice(study.id)
                  ? <Link className="study-card-practice" to={`/study/${study.id}/practice`}>실습 문제{practices ? ` · ${practices}개 완료` : ''}</Link>
                  : <Suspense fallback={<div className="ex-hub-summary" data-reserve={resumable.has(study.id) || undefined} aria-hidden="true" />}><StudyPracticeSummary studyId={study.id} reserveResume={resumable.has(study.id)} /></Suspense>}
              </li>
            )
          })}</ul>
        </section>)}
        <section className="study-hub-track" aria-labelledby="study-track-certifications">
          <div className="study-hub-track-head study-hub-groups-head">
            <div><h2 id="study-track-certifications">자격증 준비</h2><p>시험 과목별 정리를 읽고 필기·실무형 문제로 확인해요</p></div>
            <Link className="apple-action-secondary" to="/study/certifications">자격증 전체 보기</Link>
          </div>
          <ul className="study-hub-grid">{certificationCards.map((card) => <li key={card.id} className="study-card">
            <span className="study-card-head">
              <span className="study-tile" aria-hidden="true"><span className="study-glyph-text">{card.mark}</span></span>
              <span className="study-card-titles">
                <h3 className="study-card-title"><Link to={`/study/certifications/${card.id}`} className="study-card-link">{card.title}</Link></h3>
                <span className="study-card-sub">{card.provider}</span>
              </span>
            </span>
            <ArrowRight className="study-card-go" size={16} aria-hidden="true" />
            <span className="study-card-desc">{card.focus}</span>
          </li>)}</ul>
        </section>
        <section className="study-hub-groups" aria-labelledby="study-groups-title">
          <div className="study-hub-groups-head"><div><h2 id="study-groups-title">스터디 모임</h2><p>함께 배우고 출석과 자료를 한곳에서 확인하세요.</p></div><Link className="apple-action-secondary" to="/study/groups">모임 전체 보기</Link></div>
          {groups.isPending && <p role="status">모임을 불러오는 중…</p>}
          {groups.isError && <p role="alert" className="ui-error">모임을 불러오지 못했습니다. <button type="button" className="study-group-link-button" onClick={() => void groups.refetch()}>다시 불러오기</button></p>}
          {groups.data && <><div className="study-group-counts"><span>진행 중 {groupCounts(groups.data).ACTIVE}</span><span>모집 중 {groupCounts(groups.data).RECRUITING}</span>{user && <span>제안 {groupCounts(groups.data).PROPOSED}</span>}</div><GroupCards groups={groups.data.slice(0, 3)} /></>}
          {user && user.role !== 'ASSOCIATE' && <Link className="apple-action-primary study-hub-propose" to="/study/groups?propose=1">스터디 제안하기</Link>}
        </section>
        </div>
      </div>
    </div>
  )
}
