import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { studyOutline } from '../studyOutline'
import { SQL_EXERCISES_BY_COURSE, type SqlCourseId } from './sqlBank'
import { gradeSql, type SqlGrade } from './sqlRunner'
import { readSqlDraft, saveSqlDraft } from './sqlDraftStorage'
import './sql-practice.css'

const basicChapters = [
  { id: 'start', title: '1. 표와 행' }, { id: 'read', title: '2. 행 찾기' }, { id: 'join', title: '3. 표 연결' },
  { id: 'practice', title: '4. 응용' }, { id: 'analysis', title: '5. 출석 분석' }, { id: 'integrity', title: '6. 데이터 무결성' },
]

type Props = {
  courseId: SqlCourseId
  draftScope: string
  onPass?: (exerciseId: string) => void | Promise<void>
  completedIds?: string[]
}

export default function SqlPractice({ courseId, draftScope, onPass, completedIds = [] }: Props) {
  const exercises = SQL_EXERCISES_BY_COURSE[courseId]
  const intermediate = courseId === 'sql-intermediate'
  const chapters = (intermediate ? studyOutline[courseId] : basicChapters)
    .filter(({ id }) => exercises.some((exercise) => exercise.chapter === id))
  const [search, setSearch] = useSearchParams()
  const { hash } = useLocation()
  const workspaceHeading = useRef<HTMLHeadingElement>(null)
  const selected = exercises.find(({ id }) => id === search.get('problem')) ?? exercises[0]
  const [completedThisVisit, setCompletedThisVisit] = useState<string[]>([])
  const completed = new Set([...completedIds, ...completedThisVisit])
  const completedCount = exercises.filter(({ id }) => completed.has(id)).length

  useEffect(() => {
    if (hash === '#sql-practice-title') workspaceHeading.current?.scrollIntoView({ block: 'start' })
  }, [hash, selected.id])

  function choose(id: string) {
    if (id === selected.id) return
    setSearch((current) => {
      const next = new URLSearchParams(current)
      next.set('problem', id)
      return next
    }, { replace: true, preventScrollReset: true })
  }

  async function recordPass() {
    await onPass?.(selected.id)
    setCompletedThisVisit((previous) => previous.includes(selected.id) ? previous : [...previous, selected.id])
  }

  return <section className="sql-practice" aria-labelledby="sql-practice-title">
    <header className="sql-practice-head">
      <div><p>SQL 직접 풀기</p><h2 id="sql-practice-title" ref={workspaceHeading}>연습용 데이터로 쿼리 실행</h2></div>
      <span aria-live="polite">{completedCount} / {exercises.length}개 통과</span>
    </header>
    <p>가상 동아리 활동과 출석 기록만 사용합니다. 코드를 실행하려면 회원 로그인이 필요합니다.</p>
    <details className="sql-fixture"><summary>연습용 표와 데이터 보기</summary>
      {intermediate ? <>
        <p><strong>activity</strong> (id, name, held_on, kind, place, capacity)</p>
        <p><strong>member</strong> (code, grade, track, joined_on, mentor_code, email_opt_in)</p>
        <p><strong>attendance</strong> (id, activity_id, member_code, status) · present, late, absent</p>
        <p><strong>signup</strong> (id, activity_id, member_code, guest_name)</p>
        <p><strong>venue</strong> (place, manager)</p>
        <p><strong>tag</strong> (id, name) · <strong>activity_tag</strong> (activity_id, tag_id) · <strong>track</strong> (name, leader)</p>
        <p>기본 데이터는 SQL 중급 강의의 확장 예제를 사용합니다. 두 번째 검사에서는 활동, 회원, 신청, 출석 기록을 바꿔 확인합니다.</p>
      </> : <>
        <p><strong>activity</strong> (id, name, held_on, kind) · 웹 세미나, 앱 제작, 보안 기초, 알고리즘 모임</p>
        <p><strong>attendance</strong> (id, activity_id, participant_code, status) · 가상 코드 A~F와 참여·취소·미확인 기록</p>
        <p>두 번째 검사에서는 데이터 세미나와 출석 두 건을 더해 결과를 확인합니다.</p>
      </>}
    </details>
    <div className="sql-practice-layout">
      <nav aria-label="SQL 실습 문제">
        {chapters.map(({ id, title }) => <div key={id} className="sql-chapter">
          <h3>{title}</h3>
          {exercises.filter((exercise) => exercise.chapter === id).map((exercise) =>
            <button key={exercise.id} type="button" aria-current={selected.id === exercise.id ? 'true' : undefined}
              onClick={() => choose(exercise.id)}>{exercise.title}{completed.has(exercise.id) && <span> ✓</span>}</button>)}
        </div>)}
      </nav>
      <SqlPracticeWorkspace key={selected.id} courseId={courseId} draftScope={draftScope} selected={selected} onPass={recordPass} />
    </div>
  </section>
}

type WorkspaceProps = Pick<Props, 'courseId' | 'draftScope'> & {
  selected: (typeof SQL_EXERCISES_BY_COURSE)[SqlCourseId][number]
  onPass: () => Promise<void>
}

function SqlPracticeWorkspace({ courseId, draftScope, selected, onPass }: WorkspaceProps) {
  const [query, setQuery] = useState(() => readSqlDraft(draftScope, selected.id, selected.starter))
  const [grade, setGrade] = useState<SqlGrade | null>(null)
  const [saveError, setSaveError] = useState(false)
  const [running, setRunning] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const location = useLocation()

  useEffect(() => () => {
    const pending = controller.current
    controller.current = null
    pending?.abort()
  }, [])

  function edit(value: string) {
    setQuery(value)
    setGrade(null)
    setSaveError(false)
    saveSqlDraft(draftScope, selected.id, value)
  }

  function reset() {
    if (running || !window.confirm('쿼리를 처음 상태로 되돌릴까요?')) return
    edit(selected.starter)
  }

  async function run() {
    if (running) return
    const next = new AbortController()
    controller.current = next
    setRunning(true)
    setGrade(null)
    try {
      const result = await gradeSql(selected, query, next.signal, courseId)
      if (next.signal.aborted) return
      setGrade(result)
      if (result.kind === 'graded' && result.passed) {
        try {
          await onPass()
        } catch {
          if (!next.signal.aborted) setSaveError(true)
        }
      }
    } catch {
      if (!next.signal.aborted) setGrade({ kind: 'unavailable', message: '실행을 마치지 못했어요. 다시 시도해 주세요.' })
    } finally {
      if (controller.current === next) { controller.current = null; setRunning(false) }
    }
  }

  return <div className="sql-workspace">
    <h3>{selected.title}</h3>
    <p>{selected.task}</p>
    <label htmlFor="sql-answer">SQL 쿼리</label>
    <textarea id="sql-answer" value={query} onChange={(event) => edit(event.target.value)} spellCheck={false} rows={12} disabled={running} />
    <div className="sql-actions"><button type="button" onClick={() => void run()} disabled={running}>{running ? '검사 중…' : '실행하고 채점'}</button>
      <button type="button" onClick={reset} disabled={running}>초기 쿼리</button></div>
    <div role="status" aria-live="polite" className="sql-result">
      {running && <p>연습용 데이터 두 세트에서 확인하는 중…</p>}
      {saveError && <p>쿼리는 통과했지만 진도를 저장하지 못했어요. 다시 실행해 주세요.</p>}
      {grade?.kind === 'login' && <p>코드를 실행하려면 <Link to="/login" state={{ from: { pathname: location.pathname, search: location.search, hash: location.hash } }}>로그인</Link>해 주세요.</p>}
      {grade?.kind === 'unavailable' && <p>{grade.message}</p>}
      {grade?.kind === 'graded' && <>
        <p><strong>{grade.passed ? '통과했습니다.' : '결과를 다시 확인해 보세요.'}</strong> {grade.error ?? (grade.passed ? selected.explanation : `${grade.dataSet}번째 데이터 세트에서 차이가 있습니다.`)}</p>
        {!grade.error && <><p>내 결과</p><pre>{JSON.stringify(grade.actual, null, 2)}</pre>
          {!grade.passed && <><p>기대 결과</p><pre>{JSON.stringify(grade.expected, null, 2)}</pre></>}</>}
      </>}
    </div>
  </div>
}
