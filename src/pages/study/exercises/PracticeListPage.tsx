import PageHeading from '../../../components/PageHeading'
import { lazy, Suspense } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import NotFoundPage from '../../../components/NotFoundPage'
import { useAuth } from '../../../contexts/useAuth'
import { findStudy } from '../studies'
import { useCourseProgress } from '../progress/useCourseProgress'
import { exercisesFor } from './problems'
import { useProgress } from './progress'
import { labMissions, missionUrl } from './labMissions'
import Dots from './Dots'
import MemberLock from '../../../components/MemberLock'
import { chapterOf, chapters, isProblemSolved, problemStatus, recommendProblem } from './navigation'
import { useJudgeProgress } from './judgeProgress'
import { exercisePath, numberedProblemNumber } from './problemNumbers'
import { studyOutline } from '../studyOutline'
import { CourseChapterProblems } from '../ChapterProblemCards'
import { ctfLinkFor } from './ctfLink'
import { hasCoursePractice } from '../practice/coursePracticeIds'
import { hasChapterProblems } from '../chapterProblems'
import '../study.css'
import './exercises.css'

const LANG_LABEL: Record<string, string> = { c: 'C', java: 'Java', python: 'Python' }
/** One label per problemStatus() string: the row pill, the screen-reader text and the filter option all read from here. */
const STATUS: Record<string, { key: string; label: string }> = {
  new: { key: 'new', label: '미시도' },
  '◐ 도전 중': { key: 'trying', label: '시도 중' },
  '👀 답 확인': { key: 'viewed', label: '답 확인' },
  '✓ 해결': { key: 'solved', label: '✓ 해결' },
}
const STATUS_OPTIONS = Object.values(STATUS)
const CoursePracticePage = lazy(() => import('../practice/CoursePracticePage'))

export default function PracticeListPage() {
  const { id = '' } = useParams()
  if (hasCoursePractice(id)) {
    return <Suspense fallback={<p role="status" className="study-loading">실습을 불러오는 중…</p>}><CoursePracticePage key={id} id={id} /></Suspense>
  }
  return <ExerciseCatalog key={id} id={id} />
}

function ExerciseCatalog({ id }: { id: string }) {
  const study = findStudy(id)
  const { user } = useAuth()
  const courseProgress = useCourseProgress(study && id !== 'arduino' ? String(user?.studentId ?? '') : '', id)
  const local = useProgress()
  const verified = useJudgeProgress(Boolean(user))
  const [searchParams, setSearchParams] = useSearchParams()
  const chapter = searchParams.get('chapter') ?? ''
  const rawTopic = searchParams.get('topic') ?? ''
  // 메뉴에 없는 값은 버린다: 메뉴는 '전체'인데 목록만 비는 일이 없게.
  const rawLevel = searchParams.get('level') ?? ''
  const level = ['1', '2', '3', '4', '5'].includes(rawLevel) ? rawLevel : ''
  const rawStatus = searchParams.get('status') ?? ''
  const status = STATUS_OPTIONS.some((o) => o.key === rawStatus) ? rawStatus : ''
  // Filters live in the address, so reload and Back from a problem keep them.
  // 장은 예전처럼 기록에 남긴다(뒤로가기로 이전 장 목록에 돌아간다). 나머지 필터는 기록을 쌓지 않는다.
  const setFilter = (key: 'chapter' | 'topic' | 'level' | 'status', value: string, replace = true) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      if (value) next.set(key, value)
      else next.delete(key)
      return next
    }, { replace })
  }
  const setChapter = (value: string) => setFilter('chapter', value, false)
  if (!study) return <NotFoundPage />
  const problems = exercisesFor(id)
  // The judge list shows the server's record for numbered problems: merge it so both lists tick the same rows.
  const progress = Object.fromEntries(problems.map((p) => {
    const solvedHere = isProblemSolved(p.id, local[p.id], verified?.solved)
    return [p.id, local[p.id] ? { ...local[p.id], solved: solvedHere } : solvedHere ? { solved: true, tries: 0, lastAt: 0, code: {}, solvedLangs: [] } : undefined]
  })) as typeof local
  const stateOf = (entry: typeof local[string] | undefined) => STATUS[problemStatus(entry)]
  const solved = problems.filter((p) => progress[p.id]?.solved).length
  // The lesson's own chapter titles already carry their numbers ("0. 시작하기"), so show them as written.
  const chapterTitle = (slug: string) => studyOutline[id]?.find((c) => c.id === slug)?.title ?? slug
  const ctf = ctfLinkFor(id)
  const next = recommendProblem(problems, id, progress, courseProgress.data?.chapters ?? [])
  const nextNumber = next ? numberedProblemNumber(next.id) : undefined
  const topics = [...new Set(problems.flatMap((p) => p.topics))]
  const topic = topics.includes(rawTopic) ? rawTopic : ''
  const mixedLangs = new Set(problems.map((p) => ('langs' in p ? p.langs.join('/') : 'web'))).size > 1
  const visible = problems.filter((p) => (!chapter || chapterOf(p, id) === chapter) && (!topic || p.topics.includes(topic)) && (!level || p.level === Number(level)) && (!status || stateOf(progress[p.id]).key === status))
  return <div role="main" className="study-page ex-page"><div className="ex-container">
    <Link to={`/study/${id}`}>← {study.title} 자료</Link>
    <header className="ex-head"><div className="ex-head-copy"><PageHeading>{study.title} 실습 문제</PageHeading>
      <p>{id === 'arduino' ? 'Circuit Lab에서 회로를 만들고 미션에 도전해 보세요.' : '직접 코드를 작성하고, 테스트를 통과하며 한 걸음씩 익혀 보세요.'}</p></div>
      {id !== 'arduino' && problems.length > 0 && <div className="ex-progress"><label htmlFor="exercise-progress"><b>{solved}</b> / {problems.length} 해결</label><progress id="exercise-progress" value={solved} max={problems.length || 1} /></div>}
    </header>
    <CourseChapterProblems courseId={id} chapters={studyOutline[id] ?? []} />
    {id === 'arduino' ? <ul className="ex-list">{labMissions.map((mission) => <li key={mission.id}><a className="ex-row" href={missionUrl(mission.id)}><strong>{mission.title}</strong><Dots level={mission.level} /><span className="ex-go">Circuit Lab →</span></a></li>)}</ul> : problems.length === 0 ? <div className="ex-empty">
      {!hasChapterProblems(id) && <p>이 강의에는 아직 실습 문제가 없어요.{ctf ? ` 대신 CTF 문제실의 ${ctf.label} 문제를 풀어 볼 수 있어요.` : ' 강의 자료를 읽으며 직접 해 보세요.'}</p>}
      <p>{ctf && <><Link to={ctf.to}>CTF 문제 풀기 →</Link>{' · '}</>}<Link to={`/study/${id}`}>{study.title} 자료로 돌아가기 →</Link></p>
    </div> : <>
      {next && <aside className="ex-recommend"><p>다음 문제 추천</p><Link to={exercisePath(id, next.id)}><strong>{nextNumber === undefined ? next.title : `${nextNumber}번 · ${next.title}`}</strong> · 난이도 {next.level} →</Link></aside>}
      <div className="ex-filters" aria-label="문제 필터">
        <label>장<select value={chapter} onChange={(e) => setChapter(e.target.value)}><option value="">전체 장</option>{(chapters[id] ?? []).filter((c) => problems.some((p) => chapterOf(p, id) === c)).map((c) => <option key={c} value={c}>{chapterTitle(c)}</option>)}</select></label>
        <label>주제<select value={topic} onChange={(e) => setFilter('topic', e.target.value)}><option value="">전체 주제</option>{topics.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label>난이도<select value={level} onChange={(e) => setFilter('level', e.target.value)}><option value="">전체 난이도</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        <label>상태<select value={status} onChange={(e) => setFilter('status', e.target.value)}><option value="">전체 상태</option>{STATUS_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
      </div>
      {chapter && <button type="button" className="ex-filter-chip" onClick={() => setChapter('')} aria-label={`장 필터 해제: ${chapterTitle(chapter)}`}>장: {chapterTitle(chapter)} ×</button>}
      <p role="status">{visible.length}개 문제</p>
      <ul className="ex-list"><li className="ex-list-head" aria-hidden="true"><span>문제</span><span>난이도</span><span>주제</span>{mixedLangs && <span>언어</span>}<span>상태</span></li>{visible.map((p) => { const state = stateOf(progress[p.id]); const number = numberedProblemNumber(p.id); return <li key={p.id}><Link className="ex-row" data-lang={mixedLangs || undefined} to={exercisePath(id, p.id)}><strong>{number === undefined ? p.title : `${number}번 · ${p.title}`} <MemberLock /></strong><Dots level={p.level} /><span className="ex-topics">{p.topics.join(' · ')}</span>{mixedLangs && <span className="ex-lang">{('langs' in p ? p.langs.map((l) => LANG_LABEL[l] ?? l) : ['HTML', 'CSS', 'JS']).join(' / ')}</span>}<span className="ex-state" data-state={state.key}>{state.key === 'new' ? <span className="ex-sr">{state.label}</span> : state.label}</span></Link></li> })}</ul>
      {visible.length === 0 && <p className="ex-empty">{problems.length ? '조건에 맞는 문제가 없어요. 필터를 바꿔 보세요.' : '실습 문제를 준비하고 있어요.'}</p>}
      {problems.length > 0 && <details className="ex-stats"><summary>주제·난이도별 진행 상황</summary><ul>{topics.map((t) => { const group = problems.filter((p) => p.topics.includes(t)); return <li key={t}>{t}: {group.filter((p) => progress[p.id]?.solved).length} / {group.length}</li> })}{[1, 2, 3, 4, 5].map((n) => { const group = problems.filter((p) => p.level === n); return <li key={n}>난이도 {n}: {group.filter((p) => progress[p.id]?.solved).length} / {group.length}</li> })}</ul></details>}
    </>}
  </div></div>
}
