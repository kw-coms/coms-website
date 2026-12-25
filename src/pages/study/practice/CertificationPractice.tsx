import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import PageHeading from '../../../components/PageHeading'
import { Link } from 'react-router-dom'
import type { CertificationTrack } from './certificationTypes'
import { certificationLoaders } from './certificationLoaders'
import { matchesPracticalAnswer } from './certificationAnswers'
import { examFacts, practicalsSolved, useCertProgress, writtenTotals } from './certificationProgress'
import { CertificationHub } from './CertificationHub'
import { StudyMaterial } from './CertificationMaterial'
import { WrittenPractice, type WrittenScope } from './CertificationWritten'
import './certification.css'
import './practice.css'
import { useDocumentTitle } from '../../../hooks/useDocumentTitle'

function PracticalPractice({ track, hidden, solved, onSolved }: { track: CertificationTrack; hidden: boolean; solved: readonly string[]; onSolved: (id: string) => void }) {
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  return <section className="cert-panel" aria-label="실무 연습" hidden={hidden}>
    <p className="cert-lede">실제 프로그램을 흉내 낸 화면 대신 작은 원본 자료를 직접 계산하고 판단합니다. 결과를 입력하면 이유를 확인할 수 있습니다.</p>
    <div className="cert-practicals">{track.practicals.map((problem) => <article key={problem.id} className="cert-practical">
      <h2>{problem.title}{solved.includes(problem.id) && <span className="cert-done">완료</span>}</h2>
      <pre tabIndex={0} aria-label={`${problem.title} 연습 자료`}>{problem.data}</pre>
      <p>{problem.prompt}</p>
      <form onSubmit={(event) => {
        event.preventDefault()
        setChecked((current) => ({ ...current, [problem.id]: true }))
        if (matchesPracticalAnswer(problem, answers[problem.id] ?? '')) onSolved(problem.id)
      }}>
        <label htmlFor={`cert-${problem.id}`}>결과 입력</label>
        <input id={`cert-${problem.id}`} value={answers[problem.id] ?? ''} onChange={(event) => {
          setAnswers((current) => ({ ...current, [problem.id]: event.target.value }))
          setChecked((current) => ({ ...current, [problem.id]: false }))
        }} autoComplete="off" />
        <button type="submit" disabled={!answers[problem.id]?.trim()}>결과 확인</button>
      </form>
      {checked[problem.id] && <p className={matchesPracticalAnswer(problem, answers[problem.id]) ? 'study-practice-correct' : 'study-practice-incorrect'} role="status">
        <strong>{matchesPracticalAnswer(problem, answers[problem.id]) ? '맞았습니다.' : '다시 확인해 보세요.'}</strong> {problem.explanation}
      </p>}
    </article>)}</div>
  </section>
}

function ExamPanel({ track }: { track: CertificationTrack }) {
  const facts = examFacts(track.examNote)
  return <details className="cert-exam">
    <summary>시험 정보 <span>합격 기준 · 시험 구성 · 개편 일정</span></summary>
    <ol className="cert-facts">{facts.map((fact) => <li key={fact}>{fact}</li>)}</ol>
  </details>
}

type Tab = 'material' | 'written' | 'practical'

export function CertificationPractice({ trackId, owner }: { trackId?: string; owner: string }) {
  const [tab, setTab] = useState<Tab>('material')
  // A practice tab stays mounted once opened (just hidden), so going back to 학습 자료 does not reset the quiz to question 1.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [request, setRequest] = useState<{ scope: WrittenScope; nonce: number }>({ scope: 'all', nonce: 0 })
  const open = (next: Tab) => { setTab(next); setOpened((current) => new Set(current).add(next)) }
  const { progress, recordAnswers, recordPractical } = useCertProgress(owner, trackId ?? '')
  const load = trackId ? certificationLoaders[trackId] : undefined
  const loaded = useQuery({ queryKey: ['certification-track', trackId], queryFn: () => load!(), enabled: Boolean(load), staleTime: Infinity, retry: 1 })
  useDocumentTitle(loaded.data?.title)
  const track = loaded.data
  if (trackId && !load) return <p role="alert">해당 자격증 자료를 찾지 못했습니다. <Link to="/study/certifications">목록 보기</Link></p>
  if (!trackId) return <CertificationHub owner={owner} />
  if (loaded.isError) return <p role="alert">자격증 자료를 불러오지 못했습니다. <button type="button" onClick={() => void loaded.refetch()}>다시 불러오기</button></p>
  if (!track) return <p role="status" className="cert-loading">자격증 자료를 불러오는 중…</p>
  const totals = writtenTotals(track.questions, progress)
  const solvedCount = practicalsSolved(track, progress)
  const practiceTopic = (title: string) => { setRequest((current) => ({ scope: `topic:${title}`, nonce: current.nonce + 1 })); open('written') }
  return <div className="cert-course">
    <header className="cert-head">
      <nav aria-label="현재 위치" className="cert-crumbs"><Link to="/study">스터디 자료</Link><span aria-hidden="true">/</span><Link to="/study/certifications">자격증</Link><span aria-hidden="true">/</span><span aria-current="page">{track.title}</span></nav>
      <div className="cert-head-main">
        <div>
          <PageHeading>{track.title}</PageHeading>
          <p className="cert-chips"><span>{track.provider}</span><span>학습 주제 {track.sections.length}</span><span>필기 {track.questions.length}문항</span><span>실무 {track.practicals.length}문항</span></p>
        </div>
        <a className="cert-official" href={track.officialUrl} target="_blank" rel="noopener noreferrer">시행기관 안내 보기 ↗</a>
      </div>
      <ExamPanel track={track} />
    </header>
    <nav className="cert-tabs" aria-label="자격증 학습 단계">
      <button type="button" aria-current={tab === 'material' ? 'page' : undefined} onClick={() => open('material')}>학습 자료</button>
      <button type="button" aria-current={tab === 'written' ? 'page' : undefined} onClick={() => open('written')}>필기 연습<small>{totals.correct}/{track.questions.length}</small></button>
      <button type="button" aria-current={tab === 'practical' ? 'page' : undefined} onClick={() => open('practical')}>실무 연습<small>{solvedCount}/{track.practicals.length}</small></button>
    </nav>
    {tab === 'material' && <StudyMaterial track={track} progress={progress} onPractice={practiceTopic} />}
    {opened.has('written') && <WrittenPractice key={`${track.id}:${request.nonce}`} track={track} hidden={tab !== 'written'} progress={progress} record={recordAnswers} initialScope={request.scope} focusStart={request.nonce > 0} />}
    {opened.has('practical') && <PracticalPractice key={track.id} track={track} hidden={tab !== 'practical'} solved={progress.p} onSolved={recordPractical} />}
  </div>
}

export default CertificationPractice
