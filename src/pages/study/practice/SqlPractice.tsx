import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { SQL_EXERCISES } from './sqlBank'
import { gradeSql, type SqlGrade } from './sqlRunner'
import { readSqlDraft, saveSqlDraft } from './sqlDraftStorage'
import './sql-practice.css'

const chapters = [
  ['start', '1. 표와 행'], ['read', '2. 행 찾기'], ['join', '3. 표 연결'],
  ['practice', '4. 응용'], ['analysis', '5. 출석 분석'], ['integrity', '6. 데이터 무결성'],
] as const

export default function SqlPractice({ draftScope, onPass, completedIds = [] }: { draftScope: string; onPass?: (exerciseId: string) => void | Promise<void>; completedIds?: string[] }) {
  const [selectedId, setSelectedId] = useState(SQL_EXERCISES[0].id)
  const selected = SQL_EXERCISES.find((exercise) => exercise.id === selectedId) ?? SQL_EXERCISES[0]
  const [query, setQuery] = useState(() => readSqlDraft(draftScope, selected.id, selected.starter))
  const [grade, setGrade] = useState<SqlGrade | null>(null)
  const [saveError, setSaveError] = useState(false)
  const [running, setRunning] = useState(false)
  const [completedThisVisit, setCompletedThisVisit] = useState<string[]>([])
  const completed = new Set([...completedIds, ...completedThisVisit])
  const controller = useRef<AbortController | null>(null)

  useEffect(() => () => controller.current?.abort(), [])

  function choose(id: string) {
    controller.current?.abort()
    const exercise = SQL_EXERCISES.find((item) => item.id === id)
    if (!exercise) return
    setSelectedId(id)
    setQuery(readSqlDraft(draftScope, exercise.id, exercise.starter))
    setGrade(null)
    setSaveError(false)
    setRunning(false)
  }

  function edit(value: string) {
    setQuery(value)
    setGrade(null)
    setSaveError(false)
    saveSqlDraft(draftScope, selected.id, value)
  }

  async function run() {
    if (running) return
    const next = new AbortController()
    controller.current = next
    setRunning(true)
    setGrade(null)
    try {
      const result = await gradeSql(selected, query, next.signal)
      if (next.signal.aborted) return
      setGrade(result)
      if (result.kind === 'graded' && result.passed) {
        try {
          await onPass?.(selected.id)
          if (!next.signal.aborted) setCompletedThisVisit((previous) => previous.includes(selected.id) ? previous : [...previous, selected.id])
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

  return <section className="sql-practice" aria-labelledby="sql-practice-title">
    <header className="sql-practice-head">
      <div><p>SQL 직접 풀기</p><h2 id="sql-practice-title">연습용 데이터로 쿼리 실행</h2></div>
      <span aria-live="polite">{completed.size} / {SQL_EXERCISES.length}개 통과</span>
    </header>
    <p>가상 동아리 활동과 출석 기록만 사용합니다. 코드를 실행하려면 회원 로그인이 필요합니다.</p>
    <details className="sql-fixture"><summary>연습용 표와 데이터 보기</summary>
      <p><strong>activity</strong> (id, name, held_on, kind) · 웹 세미나, 앱 제작, 보안 기초, 알고리즘 모임</p>
      <p><strong>attendance</strong> (id, activity_id, participant_code, status) · 가상 코드 A~F와 참여·취소·미확인 기록</p>
      <p>두 번째 검사에서는 데이터 세미나와 출석 두 건을 더해 결과를 확인합니다.</p>
    </details>
    <div className="sql-practice-layout">
      <nav aria-label="SQL 실습 문제">
        {chapters.map(([id, label]) => <div key={id} className="sql-chapter">
          <h3>{label}</h3>
          {SQL_EXERCISES.filter((exercise) => exercise.chapter === id).map((exercise) =>
            <button key={exercise.id} type="button" aria-current={selected.id === exercise.id ? 'true' : undefined}
              onClick={() => choose(exercise.id)}>{exercise.title}{completed.has(exercise.id) && <span> ✓</span>}</button>)}
        </div>)}
      </nav>
      <div className="sql-workspace">
        <h3>{selected.title}</h3>
        <p>{selected.task}</p>
        <label htmlFor="sql-answer">SQL 쿼리</label>
        <textarea id="sql-answer" value={query} onChange={(event) => edit(event.target.value)} spellCheck={false} rows={12} disabled={running} />
        <div className="sql-actions"><button type="button" onClick={() => void run()} disabled={running}>{running ? '검사 중…' : '실행하고 채점'}</button>
          <button type="button" onClick={() => edit(selected.starter)} disabled={running}>초기 쿼리</button></div>
        <div role="status" aria-live="polite" className="sql-result">
          {running && <p>연습용 데이터 두 세트에서 확인하는 중…</p>}
          {saveError && <p>쿼리는 통과했지만 진도를 저장하지 못했어요. 다시 실행해 주세요.</p>}
          {grade?.kind === 'login' && <p>코드를 실행하려면 <Link to="/login">로그인</Link>해 주세요.</p>}
          {grade?.kind === 'unavailable' && <p>{grade.message}</p>}
          {grade?.kind === 'graded' && <>
            <p><strong>{grade.passed ? '통과했습니다.' : '결과를 다시 확인해 보세요.'}</strong> {grade.error ?? (grade.passed ? selected.explanation : `${grade.dataSet}번째 데이터 세트에서 차이가 있습니다.`)}</p>
            {!grade.error && <><p>내 결과</p><pre>{JSON.stringify(grade.actual, null, 2)}</pre>
              {!grade.passed && <><p>기대 결과</p><pre>{JSON.stringify(grade.expected, null, 2)}</pre></>}</>}
          </>}
        </div>
      </div>
    </div>
  </section>
}
