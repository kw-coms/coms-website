import PageHeading from '../../../components/PageHeading'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Settings2 } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../../contexts/useAuth'
import { useFavorites } from '../../../hooks/useFavorites'
import FavoriteButton from '../../../components/FavoriteButton'
import MembersGate, { AuthCheckFailed } from '../../../components/MembersGate'
import { useDocumentTitle } from '../../../hooks/useDocumentTitle'
import NotFoundPage from '../../../components/NotFoundPage'
import type { PgEditor } from '../playground/editor'
import { chooseCodingLanguage, problemStarter, readCodingSettings } from './codingSettings'
import type { BlockLang } from '../playground/classify'
import { runRemote, type RunOutput, type TournamentSubmission } from '../playground/runner'
import { decodeShareHash, encodeShareHash } from '../playground/storage'
import { buildProgram, gradeExercise, gradeOutput, mapDiagnostics, type CaseVerdict, type GradeReport, type MappedDiagnostic } from './grade'
import { runTests } from './api'
import { MiniMarkdown } from './markdown'
import { exercisesFor, findExercise, findNumberedExercise } from './problems'
import { exercisePath, numberedProblemPath } from './problemNumbers'
import { flushSaves, markOpened, readProgress, recordAttempt, saveCode, scheduleSaveCode, useProgress } from './progress'
import { LANG_NAMES, type ExLang, type Exercise, type WebExercise } from './types'
import { numberedLanguages } from './judgeLanguages'
import WebWorkspace from './WebWorkspace'
import { JudgeTierBadge } from './JudgeTierBadge'
import { judgeTier, votedProblem } from './judgeTiers'
import ProblemHeader from './ProblemHeader'
import ProblemLimits from './ProblemLimits'
import ProblemStatement from './ProblemStatement'
import ProblemRail from './ProblemRail'
import ProblemStepNav from './ProblemStepNav'
import { algorithmSteps } from './algorithmFilter'
import ProblemStatus, { type Attempt } from './ProblemStatus'
import SubmitScreen from './SubmitScreen'
import { CaseDetails, CodePane, OutputBox, SaveStatus, VerdictCaseList } from './ProblemParts'
import { chapterOf } from './navigation'
import ProblemHelp from './ProblemHelp'
import ProblemAnswer from './ProblemAnswer'
import ProblemSolvers from './ProblemSolvers'
import SubmissionsTable from './SubmissionsTable'
import { SUBMISSIONS_KEY, fetchSubmissions, useSubmissions, verdictOfGrade } from './submissions'
import { JudgeVote } from './ClubVote'
import { JudgeReviews } from './ClubReviews'
import ProblemReport from './ProblemReport'
import ProblemLike from './ProblemLike'
import RelatedChapters from '../RelatedChapters'
import { relatedChaptersFor } from '../chapterProblems'
import ClubBattleBanner from './ClubBattleBanner'
import { catalogStatsQuery, requestJudgeClub } from './clubApi'
import type { TournamentDetail, TournamentMatch } from './tournamentApi'
import { CLUB_PROBLEM_START, useNumberedCatalog, usePublishedProblems } from './useNumberedCatalog'
import { shareJudgeResult, useJudgeProgress } from './judgeProgress'
import '../study.css'
import './exercises.css'
import './problem-workspace.css'
import './judge-submissions.css'
import './judge-workspace.css'
import './problem-page.css'

const LEVEL_NAME = ['입문', '기초', '응용', '심화', '도전']
const isWeb = (problem: Exercise | WebExercise): problem is WebExercise => 'checks' in problem
const TOURNAMENT_ID = /^[a-f0-9]{24}$/
const tournamentPath = (id: string) => `/study/algorithms/tournaments/${id}`

type TournamentRoundContext = TournamentSubmission & {
  title: string; round: number; endsAt: number; match: TournamentMatch; activeProblem: number;
  problems: { number: number; points: number }[]
}

export type JudgeView = 'problem' | 'submit' | 'status' | 'solvers' | 'reviews' | 'help'
const JUDGE_VIEWS: readonly string[] = ['submit', 'status', 'solvers', 'reviews', 'help']
const MAX_EXAMPLE_RUNS = 10

type ProblemProps = { studyId: string; problem: Exercise | WebExercise; fromAlgorithms: boolean; number?: number; view: JudgeView }

function ProblemBackLink({ studyId, fromAlgorithms, battleLink, tournamentLink }: { studyId: string; fromAlgorithms: boolean; battleLink?: string; tournamentLink?: string }) {
  return <nav className="ex-back">{tournamentLink ? <Link to={tournamentLink}>← 대진표로 돌아가기</Link> : battleLink ? <Link to={battleLink}>← 배틀로 돌아가기</Link> : fromAlgorithms
    ? <Link to="/study/algorithms">← 알고리즘 문제 목록</Link>
    : <Link to={`/study/${studyId}/practice`}>← 실습 문제 목록</Link>}
  </nav>
}

function TournamentBanner({ title, round, endsAt, match, activeProblem, problems, tournamentId, matchId }: TournamentRoundContext) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!match.canSubmit) return undefined
    const timer = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(timer)
  }, [match.canSubmit])
  const seconds = Math.max(0, Math.ceil((endsAt - now) / 1_000))
  return <aside className="judge-battle-banner" aria-label="대회 경기 상태">
    <strong>{title} · {round}라운드</strong>
    {match.canSubmit ? <span role="timer" aria-label="남은 경기 시간">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
      : <span role="status">{match.status === 'settling' ? '제한 시간 내 제출의 채점 결과를 확인 중입니다.' : '이 경기의 제출이 마감됐습니다.'}</span>}
    {problems.length > 1 && <nav className="judge-tournament-problems" aria-label="경기 문제">
      {problems.map(({ number, points }) => <Link key={number} className="judge-tools-link"
        to={`/study/algorithms/${number}?tournament=${tournamentId}&match=${matchId}`}
        aria-current={number === activeProblem ? 'page' : undefined}>{number}번 · {points}점</Link>)}
    </nav>}
  </aside>
}

function TournamentProblem({ entry, ...props }: ProblemProps & { entry: TournamentSubmission }) {
  const { user } = useAuth()
  const { tournamentId, matchId } = entry
  const query = useQuery({
    queryKey: ['judge-tournament-match', user.studentId, tournamentId],
    queryFn: ({ signal }) => requestJudgeClub<{ event: TournamentDetail }>({ action: 'tournament-get', id: tournamentId }, signal),
    refetchInterval: (state) => state.state.data?.event.status === 'running' ? 3_000 : false,
    retry: false,
  })
  const event = query.data?.event
  const round = event?.rounds.find((candidate) => (candidate.problems
    ? candidate.problems.some(({ number }) => number === props.number)
    : candidate.problemNumber === props.number) && candidate.matches.some((match) => match.id === matchId && match.isMine))
  const match = round?.matches.find((candidate) => candidate.id === matchId)
  if (event && round && match && props.number !== undefined && match.status !== 'waiting') {
    return <ProblemBody {...props} tournament={{ ...entry, title: event.title, round: round.number,
      endsAt: round.endsAt, match, activeProblem: props.number, problems: round.problems ?? [] }} />
  }
  return <main className="study-page ex-page judge-problem">
    <ProblemBackLink {...props} tournamentLink={tournamentPath(tournamentId)} />
    {query.isPending ? <p role="status">대회 참가 기록을 확인하는 중입니다.</p>
      : query.isError ? <p role="alert">대회 정보를 확인하지 못했습니다. <button type="button" onClick={() => void query.refetch()}>다시 시도</button></p>
      : <p role="status">내 경기가 시작되면 대진표에서 문제를 열 수 있습니다.</p>}
  </main>
}

function ProblemBody({ studyId, problem, fromAlgorithms, number, view, battleCode, tournament }: ProblemProps & { battleCode?: string; tournament?: TournamentRoundContext }) {
  useDocumentTitle(problem.title)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useAuth()
  const battleLink = battleCode ? `/study/algorithms/battles?room=${battleCode}` : undefined
  const tournamentLink = tournament ? tournamentPath(tournament.tournamentId) : undefined
  const competing = Boolean(battleCode || tournament)
  const canSubmit = tournament?.match.canSubmit ?? true
  const draftKey = tournament ? `${problem.id}:tournament:${tournament.matchId}:${user.studentId}`
    : battleCode ? `${problem.id}:battle:${battleCode}:${user.studentId}` : problem.id
  const [settings] = useState(() => readCodingSettings(user?.studentId))
  const progress = useProgress()
  const judgeProgress = useJudgeProgress(number !== undefined)
  const record = progress[problem.id]
  const web = isWeb(problem)
  // Practice problems with a number get separate 문제 / 제출 / 내 제출 screens; battles, tournaments and course exercises keep one page.
  const split = number !== undefined && !web && !competing
  const favorites = useFavorites('algorithm', String(user.studentId))
  const catalogStats = useQuery({ ...catalogStatsQuery(), enabled: number !== undefined }).data?.stats
  const catalog = useNumberedCatalog()
  // Links from before the split screens (#judge-workspace, shared code #pg=…, #judge-results, #judge-help) open the editor, the status table or the question tab.
  useEffect(() => {
    if (!split || view !== 'problem') return
    const target = /^#(?:judge-workspace|pg=)/.test(location.hash) ? 'submit' : location.hash === '#judge-results' ? 'status' : location.hash === '#judge-help' ? 'help' : null
    if (!target) return
    navigate({ pathname: `${numberedProblemPath(number ?? 0)}/${target}`, search: location.search, hash: target === 'submit' ? location.hash : '' }, { replace: true })
  }, [split, view, number, location.search, location.hash, navigate])
  // The submit screen opens with the cursor in the editor (not on touch screens: the keyboard would cover it).
  useEffect(() => {
    if (!split || view !== 'submit' || !window.matchMedia('(pointer: fine)').matches) return
    let frame = 0
    let tries = 0
    const focus = () => { if (editorRef.current) editorRef.current.focus(); else if (tries++ < 60) frame = window.requestAnimationFrame(focus) }
    frame = window.requestAnimationFrame(focus)
    return () => window.cancelAnimationFrame(frame)
  }, [split, view])
  const [narrowView, setNarrowView] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches)
  const [separateView, setSeparateView] = useState(false)
  const [activePanel, setActivePanel] = useState<'statement' | 'code' | 'results'>(() =>
    location.hash === '#judge-workspace' ? 'code' : location.hash === '#judge-results' ? 'results' : 'statement')
  const tabMode = number !== undefined && !web && !split && (narrowView || separateView)
  const langs = web ? [] : [...numberedLanguages(problem)]
    .sort((a, b) => Number(b === studyId) - Number(a === studyId) ||
      Number(problem.langs.includes(b)) - Number(problem.langs.includes(a)))
  const [initialContext] = useState(() => {
    const share = competing ? null : decodeShareHash(location.hash)
    return { saved: readProgress()[draftKey]?.code ?? {}, share, sharedLang: share ? langs[share.index] : undefined }
  })
  const [lang, setLang] = useState<ExLang>(() => initialContext.sharedLang ?? chooseCodingLanguage(
    langs, number === undefined ? studyId : new URLSearchParams(location.search).get('lang'), settings.preferredLanguage, studyId,
  ))
  const sharedLang = initialContext.sharedLang
  const [shared, setShared] = useState(Boolean(sharedLang))
  const [codeByLang, setCodeByLang] = useState<Partial<Record<ExLang, string>>>(() => {
    if (web) return {}
    const next: Partial<Record<ExLang, string>> = {}
    for (const language of langs) next[language] = initialContext.saved[language] ?? problemStarter(problem, language, settings)
    if (sharedLang && initialContext.share) next[sharedLang] = initialContext.share.code
    return next
  })
  const [stdin, setStdin] = useState(web ? '' : problem.examples[0]?.stdin ?? '')
  const [shownHints, setShownHints] = useState(0)
  const [busy, setBusy] = useState(false)
  const [runningKind, setRunningKind] = useState<'run' | 'grade' | 'examples'>('run')
  const [exampleReport, setExampleReport] = useState<GradeReport | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [tall, setTall] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [message, setMessage] = useState('')
  const [needsLogin, setNeedsLogin] = useState(false)
  const [single, setSingle] = useState<RunOutput | null>(null)
  const [grade, setGrade] = useState<GradeReport | null>(null)
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [solved, setSolved] = useState(Boolean(record?.solved))
  const editorRef = useRef<PgEditor | null>(null)
  const summaryRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const codeRef = useRef(codeByLang)
  const currentCode = codeByLang[lang] ?? ''
  const studyProblems = exercisesFor(studyId)
  const next = studyProblems[studyProblems.findIndex((item) => item.id === problem.id) + 1]

  useEffect(() => { markOpened(problem.id); return () => { flushSaves(); abortRef.current?.abort() } }, [problem.id])
  useEffect(() => {
    const media = window.matchMedia('(max-width: 900px)')
    const update = () => setNarrowView(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    if (!countdown) return
    const timer = window.setInterval(() => setCountdown((remaining) => Math.max(0, remaining - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [countdown])
  useEffect(() => { if (grade) summaryRef.current?.focus() }, [grade])
  // Coming back to 제출 after a submission: mark the failing lines again once the editor is there.
  const lastGrade = attempt?.grade
  useEffect(() => {
    if (!split || view !== 'submit' || !lastGrade) return
    const marks = lastGrade.diagnostics.filter((item) => item.source === 'student')
    if (!marks.length) return
    let tries = 0
    let frame = 0
    const apply = () => {
      if (editorRef.current) editorRef.current.setDiagnostics(marks)
      else if (tries++ < 60) frame = window.requestAnimationFrame(apply)
    }
    frame = window.requestAnimationFrame(apply)
    return () => window.cancelAnimationFrame(frame)
  }, [split, view, lastGrade])

  const updateCode = (value: string) => {
    codeRef.current = { ...codeRef.current, [lang]: value }
    setCodeByLang(codeRef.current)
    if (!shared || lang !== sharedLang) { scheduleSaveCode(draftKey, lang, value); setSavedAt(Date.now()) }
  }
  const dropSharedHash = () => { if (location.hash.startsWith('#pg=')) history.replaceState(history.state, '', location.pathname + location.search) }
  const leaveShared = (keep: boolean) => {
    const value = keep ? codeRef.current[lang] ?? '' : initialContext.saved[lang] ?? (!web ? problemStarter(problem, lang, settings) : '')
    if (keep) saveCode(draftKey, lang, value)
    codeRef.current = { ...codeRef.current, [lang]: value }
    setCodeByLang(codeRef.current)
    editorRef.current?.setValue(value)
    setShared(false)
    dropSharedHash()
  }
  const finish = (kind: 'run' | 'grade', result: { kind: string; messageKo?: string; retryAfterSec?: number }) => {
    if (result.kind === 'login') { setNeedsLogin(true); setMessage('로그인한 동아리원만 실행할 수 있어요.'); return false }
    if (result.kind === 'busy') { setCountdown(result.retryAfterSec ?? 5); setMessage(result.messageKo ?? '지금 실행 요청이 많아요.'); return false }
    if (result.kind !== 'output' && result.kind !== 'graded') { setMessage(result.messageKo ?? `${kind === 'run' ? '실행' : '채점'}에 실패했어요.`); return false }
    setMessage(''); setNeedsLogin(false); return true
  }
  const run = useCallback(async (input = stdin) => {
    if (web || busy || countdown) return
    setActivePanel('results')
    setRunningKind('run')
    setBusy(true); setSingle(null); setGrade(null); setExampleReport(null); setMessage('')
    editorRef.current?.clearDiagnostics()
    const controller = new AbortController(); abortRef.current = controller
    try {
      const code = buildProgram(problem, lang, codeRef.current[lang] ?? '')
      const result = await runRemote(lang, code, input, controller.signal)
      if (!finish('run', result)) return
      if (result.kind === 'output') {
        setSingle(result.output)
        if (result.output.stage === 'compile') editorRef.current?.setDiagnostics(mapDiagnostics(result.output.diagnostics, problem, lang, codeRef.current[lang] ?? '').filter((diagnostic) => diagnostic.source === 'student'))
      }
    } catch (error) { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : '실행에 실패했어요.') }
    finally { setBusy(false); abortRef.current = null }
  }, [web, busy, countdown, problem, lang, stdin])
  const runExamples = useCallback(async () => {
    if (web || busy || countdown) return
    setActivePanel('results')
    setRunningKind('examples')
    setBusy(true); setSingle(null); setGrade(null); setExampleReport(null); setMessage('')
    editorRef.current?.clearDiagnostics()
    const controller = new AbortController(); abortRef.current = controller
    try {
      const student = codeRef.current[lang] ?? ''
      const examples = problem.examples.slice(0, MAX_EXAMPLE_RUNS)
      const result = await runTests(lang, buildProgram(problem, lang, student), examples.map((example) => example.stdin), controller.signal)
      if (!finish('run', result)) return
      if (result.kind === 'output') {
        const report = gradeOutput({ ...problem, examples, tests: [] }, lang, student, result.output)
        setExampleReport(report)
        editorRef.current?.setDiagnostics(report.diagnostics.filter((diagnostic) => diagnostic.source === 'student'))
      }
    } catch (error) { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : '예제 실행에 실패했어요.') }
    finally { setBusy(false); abortRef.current = null }
  }, [web, busy, countdown, problem, lang])
  const submit = useCallback(async () => {
    if (web || busy || countdown || !canSubmit) return
    setActivePanel('results')
    setRunningKind('grade')
    setBusy(true); setGrade(null); setSingle(null); setExampleReport(null); setMessage('')
    editorRef.current?.clearDiagnostics()
    const controller = new AbortController(); abortRef.current = controller
    // On the split screens a submission goes straight to 채점 현황 and shows up there as 채점 중.
    const key = Date.now()
    const endAttempt = (patch: Partial<Attempt>) => setAttempt((current) => current?.key === key ? { ...current, ...patch } : current)
    if (split && number !== undefined) {
      setAttempt({ key, at: key, lang, knownIds: null, state: 'pending' })
      navigate({ pathname: `${numberedProblemPath(number)}/status`, search: location.search })
      // The ids on the server just before this run: only a row that is not among them can be this submission.
      try {
        const before = await fetchSubmissions(number, controller.signal)
        setAttempt((current) => current?.key === key ? { ...current, knownIds: before.map((row) => row.id) } : current)
      } catch { /* the 30 second time window is the fallback */ }
    }
    try {
      const result = await gradeExercise(problem, lang, codeRef.current[lang] ?? '', controller.signal, number, battleCode, tournament)
      if (!finish('grade', result)) {
        endAttempt({ state: 'failed' })
        // A timed-out run may still have been recorded: read the table again.
        if (number !== undefined) void queryClient.invalidateQueries({ queryKey: [SUBMISSIONS_KEY] })
        return
      }
      if (result.kind === 'graded') {
        setGrade(result.grade)
        endAttempt({ state: 'done', grade: result.grade })
        if (number !== undefined) {
          void queryClient.invalidateQueries({ queryKey: ['judge-catalog-stats'] })
          void queryClient.invalidateQueries({ queryKey: [SUBMISSIONS_KEY] })
          if (result.grade.solved) {
            void queryClient.invalidateQueries({ queryKey: ['judge-solvers', user.studentId, number] })
            void queryClient.invalidateQueries({ queryKey: ['judge-progress'] })
          }
        }
        editorRef.current?.setDiagnostics(result.grade.diagnostics.filter((diagnostic) => diagnostic.source === 'student'))
        recordAttempt(problem.id, lang, result.grade.solved)
        if (result.grade.solved) setSolved(true)
      }
    } catch (error) {
      endAttempt({ state: 'failed' })
      // The request may have reached the server before the connection failed: read the table again.
      if (number !== undefined) void queryClient.invalidateQueries({ queryKey: [SUBMISSIONS_KEY] })
      if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : '채점에 실패했어요.')
    }
    finally { setBusy(false); abortRef.current = null }
  }, [web, busy, countdown, canSubmit, split, problem, lang, number, battleCode, tournament, queryClient, navigate, location.search, user.studentId])
  const reset = () => {
    if (web || busy || !window.confirm('코드를 처음 상태로 되돌릴까요?')) return
    const starter = problemStarter(problem, lang, settings)
    if (shared && lang === sharedLang) {
      codeRef.current = { ...codeRef.current, [lang]: starter }
      setCodeByLang(codeRef.current)
      editorRef.current?.setValue(starter)
      editorRef.current?.clearDiagnostics()
      setGrade(null); setSingle(null); setExampleReport(null)
      return
    }
    codeRef.current = { ...codeRef.current, [lang]: starter }
    setCodeByLang(codeRef.current)
    editorRef.current?.setValue(starter)
    editorRef.current?.clearDiagnostics()
    saveCode(draftKey, lang, starter)
    setGrade(null); setSingle(null); setExampleReport(null)
  }
  const share = () => {
    const index = langs.indexOf(lang)
    const hash = encodeShareHash(index, codeRef.current[lang] ?? '')
    if (!hash) { setMessage('공유할 코드가 너무 길어요.'); return }
    // A numbered problem's link always opens the editor view, whichever tab the sender is on.
    const path = split ? `${numberedProblemPath(number ?? 0)}/submit` : location.pathname
    const url = `${window.location.origin}${path}${location.search}${hash}`
    if (!navigator.clipboard) { setMessage('링크를 복사하지 못했어요.'); return }
    void navigator.clipboard.writeText(url).then(() => { history.replaceState(history.state, '', hash); setMessage('공유 링크를 복사했어요.') }).catch(() => setMessage('링크를 복사하지 못했어요.'))
  }
  const shareAchievement = async () => {
    const verified = grade?.progress ?? judgeProgress
    if (number === undefined || !verified?.solved.includes(number)) return
    try {
      await shareJudgeResult({ number, title: problem.title, progress: verified })
      setMessage(navigator.share ? '공유 화면을 열었어요.' : '성취 내용을 복사했어요.')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setMessage('성취 내용을 공유하지 못했어요.')
    }
  }
  const login = () => navigate('/login', { state: { from: { pathname: location.pathname, search: location.search, hash: location.hash } } })
  const focusDiagnostic = (diagnostic: MappedDiagnostic) => {
    if (diagnostic.source !== 'student') return
    setActivePanel('code')
    // The status screen has no editor: open the submit screen, mark the lines again and jump once the editor is there.
    const reveal = split && view !== 'submit'
    if (reveal) navigate(viewTo('submit'))
    const marks = (attempt?.grade?.diagnostics ?? []).filter((item) => item.source === 'student')
    let tries = 0
    const jump = () => {
      const editor = editorRef.current
      if (!editor) { if (tries++ < 60) window.requestAnimationFrame(jump); return }
      if (reveal && marks.length) editor.setDiagnostics(marks)
      editor.goToLine(diagnostic.line, diagnostic.column)
    }
    window.requestAnimationFrame(() => window.requestAnimationFrame(jump))
  }
  const openHints = () => {
    setActivePanel('statement')
    window.requestAnimationFrame(() => document.getElementById('judge-help')?.scrollIntoView({ block: 'start' }))
  }

  const viewTo = (target: JudgeView, hash = '') => ({
    pathname: target === 'problem' ? numberedProblemPath(number ?? 0) : `${numberedProblemPath(number ?? 0)}/${target}`, search: location.search, hash,
  })
  const statementCore = <>
    <MiniMarkdown text={problem.statement} />
    {!web && <>{problem.constraints && <section className="ex-spec"><h2>제한 조건</h2><MiniMarkdown text={problem.constraints} /></section>}
      {problem.inputSpec && <section className="ex-spec"><h2>입력</h2><MiniMarkdown text={problem.inputSpec} /></section>}{problem.outputSpec && <section className="ex-spec"><h2>출력</h2><MiniMarkdown text={problem.outputSpec} /></section>}
      <section className="ex-examples"><h2>예제</h2>{problem.examples.map((example, index) => <div className="ex-example" key={index}><h3>예제 {index + 1}</h3><OutputBox title="입력" value={example.stdin} /><button type="button" onClick={() => void navigator.clipboard.writeText(example.stdin)}>입력 복사</button><button type="button" onClick={() => { setStdin(example.stdin); void run(example.stdin) }} disabled={busy || countdown > 0}>이 입력으로 실행</button><OutputBox title="출력" value={example.expected} /><button type="button" onClick={() => void navigator.clipboard.writeText(example.expected)}>출력 복사</button>{example.explain && <p>{example.explain}</p>}</div>)}</section></>}
  </>
  const favorite = number !== undefined && favorites.enabled
    ? <FavoriteButton active={favorites.has(String(number))} label={`${number}번 ${problem.title}`} onToggle={() => favorites.toggle(String(number))} /> : null
  const solvedHere = number !== undefined ? (grade?.progress ?? judgeProgress)?.solved.includes(number) ?? solved : solved
  const report = number !== undefined && !competing ? <ProblemReport label={`알고리즘 ${number}번 ${problem.title}`} /> : null
  const practiceTools = number !== undefined && !competing && <div className="judge-practice-tools">
    <Link className="judge-tools-link" to={`/study/algorithms/problem-sets?problem=${number}`}>문제집에 담기</Link>
    <ProblemLike number={number} />
    <JudgeVote number={number} solved={solvedHere} />
  </div>
  const answer = !competing && Object.keys(problem.solution).length > 0 &&
    <ProblemAnswer key={problem.id} problemId={problem.id} lang={web ? 'html' : lang} web={web} studentId={user.studentId} confirmFirst={!solved && !record?.viewed} />
  const langTabs = langs.length > 1 && <div className="ex-tabs" role="tablist" aria-label="프로그래밍 언어">{langs.map((language) => <button key={language} type="button" role="tab" aria-selected={lang === language} disabled={busy} onClick={() => { flushSaves(); setLang(language); setGrade(null); setSingle(null); setExampleReport(null) }}>{LANG_NAMES[language]}</button>)}</div>
  const sharedNotice = shared && lang === sharedLang && <div className="ex-shared" role="region" aria-label="공유된 코드"><p>공유된 코드를 보고 있어요. 내 코드는 그대로 보관됩니다.</p><button type="button" onClick={() => leaveShared(false)}>내 코드로 돌아가기</button><button type="button" onClick={() => leaveShared(true)}>이 코드로 저장</button></div>
  const actionButtons = web ? null : <>
    <button type="button" className="ui-btn ui-btn--secondary" onClick={() => void run()} disabled={busy || countdown > 0}>실행</button>{problem.examples.length > 0 && <button type="button" className="ui-btn ui-btn--secondary" onClick={() => void runExamples()} disabled={busy || countdown > 0}>예제 전체 실행</button>}<button type="button" className="ui-btn ui-btn--primary" onClick={() => void submit()} disabled={busy || countdown > 0 || !canSubmit}>{tournament ? '대회 제출' : battleCode ? '배틀 제출' : '제출'}</button><span className="ex-actions-gap" aria-hidden="true" /><button type="button" className="ui-btn ui-btn--quiet" onClick={reset} disabled={busy}>초기화</button>{!competing && <button type="button" className="ui-btn ui-btn--quiet" onClick={share}>내 풀이 공유</button>}
  </>
  const stdinBox = <label className="ex-stdin">직접 실행 입력 (stdin)<textarea value={stdin} onChange={(event) => setStdin(event.target.value)} rows={3} /></label>
  const codeEditor = <CodePane key={lang} lang={lang} initial={currentCode} appearance={settings.appearance} editorRef={editorRef} onChange={updateCode} onRun={() => void run()} onSubmit={() => void submit()} />
  const shareButton = number !== undefined && !tournament && (grade?.progress ?? judgeProgress)?.solved.includes(number) && <button type="button" className="judge-share" onClick={() => void shareAchievement()}>해결 성취 공유하기</button>
  const resultsPanel = web ? null : <section id="judge-results" className="judge-results-panel" aria-label="실행 결과" hidden={tabMode && activePanel !== 'results'}>
    {!busy && !message && !single && !grade && !exampleReport && <p className="judge-result-empty">{split ? '실행하면 결과가 여기에 표시돼요. 제출 결과는 채점 현황에서 볼 수 있어요.' : '실행하거나 제출하면 결과가 여기에 표시됩니다.'}</p>}
    {busy && !(split && runningKind === 'grade') && <p role="status">{runningKind === 'grade' ? '채점 중...' : runningKind === 'examples' ? '예제를 실행하는 중...' : '실행 중...'}</p>}
    {message && <div className="ex-busy" role={needsLogin ? 'alert' : 'status'}><p>{message}{countdown > 0 && ` ${countdown}초 후 다시 시도할 수 있어요.`}</p>{needsLogin && <button type="button" onClick={login}>로그인하러 가기</button>}</div>}
    {single && <div className="ex-results" role="status"><h2>{single.stage === 'compile' && !single.ok ? '컴파일 오류' : single.timedOut ? '시간 초과' : single.exitCode ? '실행 오류' : '실행 결과'}</h2><OutputBox title="출력" value={single.stdout} />{single.stderr && <OutputBox title="오류 출력" value={single.stderr} />}{mapDiagnostics(single.diagnostics, problem, lang, currentCode).map((diagnostic, index) => <button key={index} type="button" onClick={() => focusDiagnostic(diagnostic)}>{diagnostic.source === 'harness' ? '채점 코드' : `${diagnostic.line}번째 줄`}: {diagnostic.message}{diagnostic.hintKo && <small className="ex-diag-hint">힌트: {diagnostic.hintKo}</small>}</button>)}</div>}
    {exampleReport && <div className="ex-results" aria-live="polite" data-example-results><div className={`ex-summary${exampleReport.solved ? ' ex-success' : ''}`} role="status"><h2>{exampleReport.compileError ? '컴파일 에러' : `예제 ${exampleReport.passed}/${exampleReport.total} 통과`}</h2>{problem.examples.length > MAX_EXAMPLE_RUNS && <p>예제가 많아 앞의 {MAX_EXAMPLE_RUNS}개만 실행했어요.</p>}</div>{exampleReport.compileError && <OutputBox title="컴파일 오류" value={exampleReport.stderr} />}{exampleReport.diagnostics.map((diagnostic, index) => <button key={index} type="button" onClick={() => focusDiagnostic(diagnostic)}>{diagnostic.source === 'harness' ? '채점 코드' : `${diagnostic.line}번째 줄`}: {diagnostic.message}{diagnostic.hintKo && <small className="ex-diag-hint">힌트: {diagnostic.hintKo}</small>}</button>)}<CaseDetails cases={exampleReport.cases} label="예제" /></div>}
    {grade && !split && <div className="ex-results" aria-live="polite"><div ref={summaryRef} tabIndex={-1} data-ex-result-summary className={`ex-summary${grade.solved ? ' ex-success' : ''}`} role="status"><h2>{grade.compileError ? '컴파일 에러' : `${grade.passed}/${grade.total} 통과`}</h2>{grade.solved && <p>문제를 해결했어요!</p>}{grade.progress && <p>누적 {grade.progress.solved.length}문제 해결{grade.progress.streak > 0 && ` · ${grade.progress.streak}일 연속 풀이`}</p>}</div>{grade.compileError && <OutputBox title="컴파일 오류" value={grade.stderr} />}{grade.diagnostics.map((diagnostic, index) => <button key={index} type="button" onClick={() => focusDiagnostic(diagnostic)}>{diagnostic.source === 'harness' ? '채점 코드' : `${diagnostic.line}번째 줄`}: {diagnostic.message}{diagnostic.hintKo && <small className="ex-diag-hint">힌트: {diagnostic.hintKo}</small>}</button>)}{grade.privateCases
      ? <VerdictCaseList cases={grade.cases} />
      : <CaseDetails cases={grade.cases} label="테스트" />}
    </div>}
    {!split && shareButton}
  </section>
  const nextLink = tournamentLink ? <Link className="ex-next" to={tournamentLink}>대회 대진표 보기</Link> : battleLink ? <Link className="ex-next" to={battleLink}>배틀 현황 보기</Link> : solved && (fromAlgorithms
    ? <Link className="ex-next" to="/study/algorithms">과제 확인 →</Link>
    : next && <Link className="ex-next" to={exercisePath(studyId, next.id)}>다음 문제 →</Link>)

  if (split && number !== undefined) {
    const family = judgeTier(votedProblem(problem, catalogStats?.[number])).family
    const stats = catalogStats?.[number]
    const lessonLang = [studyId, ...problem.langs].find((candidate) => chapterOf(problem, candidate))
    const lesson = lessonLang && relatedChaptersFor('algorithm', number).length === 0
      ? { to: `/study/${lessonLang}#${chapterOf(problem, lessonLang)}`, label: '관련 강의 보기' } : undefined
    const solvedNumbers = new Set(judgeProgress?.solved ?? catalog.filter((entry) => progress[entry.problem.id]?.solved).map((entry) => entry.number))
    const steps = algorithmSteps(catalog, number, location.search, solvedNumbers, (value) => favorites.has(String(value)), catalogStats, favorites.enabled)
    const stepTo = (entry: { number: number; problem: { title: string } } | undefined) => entry && { to: `${numberedProblemPath(entry.number)}${steps.linkSearch}`, title: entry.problem.title }
    const tabs: [JudgeView, string][] = [['problem', '문제'], ['submit', '제출'], ['status', '채점 현황'], ['solvers', '푼 사람'], ['reviews', '후기'], ['help', '힌트·질문']]
    const statement = <ProblemStatement problem={problem} onRunExample={(input) => { setStdin(input); if (view !== 'submit') navigate(viewTo('submit')); void run(input) }} runDisabled={busy || countdown > 0} />
    const statusNotice = <>
      {message && <div className="ex-busy" role={needsLogin ? 'alert' : 'status'}><p>{message}{countdown > 0 && ` ${countdown}초 후 다시 시도할 수 있어요.`}</p>{needsLogin && <button type="button" onClick={login}>로그인하러 가기</button>}</div>}
      {grade?.solved && <div className="ex-busy" role="status"><p>문제를 해결했어요!{grade.progress && ` 누적 ${grade.progress.solved.length}문제 해결${grade.progress.streak > 0 ? `, ${grade.progress.streak}일 연속 풀이` : ''}`}</p>{nextLink}</div>}
      {shareButton}
    </>
    return <main className="study-page ex-page pj" data-view={view} data-pid={number} data-lang={lang} data-verdict={attempt?.state === 'pending' ? 'RUN' : attempt?.state === 'done' ? (attempt.grade?.solved ? 'AC' : 'WA') : '--'}>
      <ProblemHeader backTo={`/study/algorithms${location.search}`} backLabel="알고리즘 문제" number={number} title={problem.title} family={family}
        badge={<JudgeTierBadge problem={problem} stats={stats} />} chips={problem.topics} limits={<ProblemLimits problem={problem} stats={stats} />}
        actions={<>{favorite}{report}</>} compact={view === 'submit'}
        tabs={tabs.map(([target, label]) => ({ to: `${viewTo(target).pathname}${location.search}`, label, current: target === view }))} />
      <RelatedChapters kind="algorithm" id={number} />
      {view === 'submit' ? <SubmitScreen
        languages={langTabs}
        saveStatus={<SaveStatus at={savedAt} paused={shared && lang === sharedLang} />}
        settings={<Link className="pj-quiet-link" to="/study/algorithms/settings" state={{ from: location.pathname + location.search + location.hash }}><Settings2 size={16} aria-hidden="true" />코딩 설정</Link>}
        statement={statement} sharedNotice={sharedNotice} editor={codeEditor} actions={actionButtons} stdin={stdinBox} results={resultsPanel} />
        : <div className="pj-body" data-view={view}>
          {view === 'status' && <ProblemStatus number={number} attempt={attempt} onDiagnostic={focusDiagnostic} notice={statusNotice} />}
          {/* 문제, 푼 사람, 후기, 힌트·질문 share the reading column and the rail, as the CTF screens do; 채점 현황 is a wide table. */}
          {view !== 'status' && <>
            <div className="pj-main coms-page-enter" key={view}>
              {view === 'problem' ? <>{statement}{answer}</>
                : view === 'solvers' ? <ProblemSolvers number={number} />
                  : view === 'reviews' ? <JudgeReviews number={number} studentId={user.studentId} solved={solvedHere} />
                    : <ProblemHelp number={number} title={problem.title} hints={problem.hints} />}
            </div>
            <RailWithLatest number={number} attempt={attempt} solved={solvedHere} lesson={lesson} submitTo={viewTo('submit')} statusTo={viewTo('status')}>
              <ProblemStepNav prev={stepTo(steps.prev)} next={stepTo(steps.next)} />
              {view === 'problem' && <>
                <ProblemLike number={number} />
                <Link className="pj-quiet-link" to={`/study/algorithms/problem-sets?problem=${number}`}>문제집에 담기</Link>
                <JudgeVote number={number} solved={solvedHere} />
              </>}
            </RailWithLatest>
          </>}
        </div>}
    </main>
  }

  return <main className="study-page ex-page judge-problem" data-tab-mode={tabMode || undefined}>
    <ProblemBackLink studyId={studyId} fromAlgorithms={fromAlgorithms} battleLink={battleLink} tournamentLink={tournamentLink} />
    {number !== undefined && <RelatedChapters kind="algorithm" id={number} />}
    {battleCode && <ClubBattleBanner code={battleCode} />}
    {tournament && <TournamentBanner {...tournament} />}
    <header className="ex-head"><div><p className="ex-eyebrow">{number === undefined ? '실습 문제' : `문제 ${number}번`}</p><div className="judge-title-row"><PageHeading>{problem.title}</PageHeading>{favorite}{report}</div><div className="ex-meta"><JudgeTierBadge problem={problem} stats={number === undefined ? undefined : catalogStats?.[number]} />{number === undefined && <span>{LEVEL_NAME[problem.level - 1]}</span>}{problem.topics.map((topic) => <span key={topic}>{topic}</span>)}</div></div>
    </header>
    {number !== undefined && !web ? <nav className="judge-view-nav" aria-label="문제 화면">
      <button type="button" className="judge-layout-toggle" aria-pressed={separateView} onClick={() => setSeparateView((value) => !value)}>{separateView ? '나란히 보기' : '한 화면씩 보기'}</button>
      {tabMode && <div className="judge-view-tabs" role="group" aria-label="표시할 화면">
        {([['statement', '문제'], ['code', '코드 작성'], ['results', '결과']] as const).map(([panel, label]) => <button key={panel} type="button" aria-controls={panel === 'statement' ? 'judge-statement' : panel === 'code' ? 'judge-code' : 'judge-results'} aria-pressed={activePanel === panel} onClick={() => setActivePanel(panel)}>{label}</button>)}
      </div>}
    </nav> : <nav className="judge-mobile-nav" aria-label="문제 화면 이동">
      <a href="#judge-statement">문제 설명</a><a href="#judge-workspace">코드 작성</a><a href="#judge-results">실행 결과</a>
      {number !== undefined && !competing && <a href="#judge-help">힌트·질문</a>}
    </nav>}
    <div className="ex-columns">
      <section id="judge-statement" className="ex-panel ex-statement" aria-label="문제 설명" hidden={tabMode && activePanel !== 'statement'}>
        {statementCore}
        {number !== undefined && !competing && <>
          {practiceTools}
          <ProblemHelp number={number} title={problem.title} hints={problem.hints} />
        </>}
        {number === undefined &&
          (problem.hints.length > 0 && <section className="ex-hints"><h2>힌트</h2>{problem.hints.slice(0, shownHints).map((hint, index) => <div key={index}><MiniMarkdown text={hint} /></div>)}{shownHints < problem.hints.length && <button type="button" onClick={() => setShownHints((count) => count + 1)}>힌트 하나 보기</button>}</section>)}
        {answer}
      </section>
      <section id="judge-workspace" className="ex-panel ex-workspace" aria-label="코드 작성 및 채점" hidden={tabMode && activePanel === 'statement'}>
        {web ? <WebWorkspace exercise={problem} onSolved={() => setSolved(true)} /> : <>
          <div id="judge-code" data-tall={tall || undefined} hidden={tabMode && activePanel !== 'code'}>
          {langTabs}
          {sharedNotice}
          <div className="judge-editor-tools">
            <strong>{LANG_NAMES[lang]} 코드</strong>
            <SaveStatus at={savedAt} paused={shared && lang === sharedLang} />
            <button type="button" className="judge-tools-link" aria-pressed={tall} onClick={() => setTall((value) => !value)}>{tall ? '기본 크기' : '넓게 보기'}</button>
            {number !== undefined && !competing && (tabMode ? <button type="button" className="judge-tools-link" onClick={openHints}>힌트·질문</button> : <a className="judge-tools-link" href="#judge-help">힌트·질문</a>)}
            <Link className="judge-tools-link" to="/study/algorithms/settings" state={{ from: location.pathname + location.search + location.hash }}><Settings2 size={16} aria-hidden="true" />코딩 설정</Link>
          </div>
          <div className="ex-actions">{actionButtons}</div>
          {codeEditor}
          {stdinBox}
          <p className="ex-shortcuts">⌘/Ctrl+Enter 실행 · ⌘/Ctrl+Shift+Enter 제출</p>
          </div>
          {resultsPanel}
        </>}
        {web && <span id="judge-results" className="judge-result-anchor" aria-hidden="true" />}
        {(!tabMode || activePanel === 'results') && nextLink}
      </section>
    </div>
  </main>
}

/** The rail of 문제: the latest verdict is the one just submitted, else the newest row in my submissions. */
function RailWithLatest({ number, attempt, submitTo, statusTo, children, ...rest }: {
  number: number; attempt: Attempt | null; solved: boolean; lesson?: { to: string; label: string }
  submitTo: { pathname: string; search: string }; statusTo: { pathname: string; search: string }; children: React.ReactNode
}) {
  const newest = useSubmissions(number).data?.find((row) => row.number === number)
  const local = attempt?.state === 'pending' ? 'pending' : attempt?.state === 'done' && attempt.grade ? verdictOfGrade(attempt.grade) : undefined
  return <ProblemRail {...rest} submitTo={`${submitTo.pathname}${submitTo.search}`} statusTo={`${statusTo.pathname}${statusTo.search}`} latest={local ?? newest?.verdict}>{children}</ProblemRail>
}

export default function ProblemPage() {
  const { id, problemId, problemNumber, view: viewParam } = useParams()
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  const builtIn = problemNumber === undefined ? undefined : findNumberedExercise(problemNumber)
  const numeric = Number(problemNumber)
  const publishedNumber = !builtIn && /^[1-9]\d*$/.test(problemNumber ?? '') && Number.isSafeInteger(numeric) && numeric >= CLUB_PROBLEM_START
  const published = usePublishedProblems(publishedNumber)
  const numbered = builtIn ?? (publishedNumber ? published.data?.problems?.find(({ number }) => number === numeric) : undefined)
  const battleCode = params.get('battle') ?? undefined
  const tournamentId = params.get('tournament')
  const matchId = params.get('match')
  const entry = tournamentId && matchId && TOURNAMENT_ID.test(tournamentId) && TOURNAMENT_ID.test(matchId)
    ? { tournamentId, matchId } : null
  const fromAlgorithms = Boolean(numbered) || params.get('from') === 'algorithms'
  const { user, loading, authError } = useAuth()
  if (publishedNumber && !numbered) {
    if (loading || published.isLoading) return <main className="study-page ex-page"><p className="study-loading" role="status">문제를 불러오는 중...</p></main>
    if (authError) return <main className="study-page ex-page"><AuthCheckFailed /></main>
    if (!user) return <main className="study-page ex-page"><MembersGate title="문제 풀이는 동아리원만 할 수 있어요" /></main>
    if (published.isError) return <main className="study-page ex-page"><p role="alert">문제를 불러오지 못했어요. <button type="button" onClick={() => void published.refetch()}>다시 시도</button></p></main>
  }
  const problem = numbered?.problem ?? findExercise(problemId ?? '')
  const studyId = numbered
    ? numberedLanguages(numbered.problem).find((lang) => lang === params.get('lang'))
      ?? (numberedLanguages(numbered.problem).includes('python') ? 'python' : numbered.problem.langs[0])
    : id
  if (!studyId || !problem || (battleCode !== undefined && (!numbered || !/^[A-F0-9]{12}$/.test(battleCode))) ||
      ((tournamentId !== null || matchId !== null) && (!entry || !numbered || battleCode !== undefined)) ||
      (!numbered && !exercisesFor(studyId).some((item) => item.id === problem.id)) ||
      (viewParam !== undefined && (!JUDGE_VIEWS.includes(viewParam) || !numbered || isWeb(problem) || battleCode !== undefined || tournamentId !== null || matchId !== null))) return <NotFoundPage />
  if (loading) return <main className="study-page ex-page"><p className="study-loading" role="status">불러오는 중...</p></main>
  // ponytail: UI-only gate. Problem statements and starter code are still in the public JS bundle (problems/*).
  // Upgrade path: serve problems from an authenticated API.
  if (!user && authError) return <main className="study-page ex-page"><AuthCheckFailed /></main>
  if (!user) return <main className="study-page ex-page">
    <ProblemBackLink studyId={studyId} fromAlgorithms={fromAlgorithms} />
    <header className="ex-head"><div>{numbered && <p className="ex-eyebrow">문제 {numbered.number}번</p>}<PageHeading>{problem.title}</PageHeading></div></header>
    {numbered && <RelatedChapters kind="algorithm" id={numbered.number} />}
    <MembersGate heading="h2" title="문제 풀이는 동아리원만 할 수 있어요">문제 설명과 코드 편집기는 로그인한 동아리원에게만 열려요.</MembersGate>
  </main>
  const props = { studyId, problem, fromAlgorithms, number: numbered?.number, view: (viewParam ?? 'problem') as JudgeView }
  const workspaceKey = `${user.studentId}:${problem.id}:${studyId}:${entry?.matchId ?? battleCode ?? ''}`
  if (entry) return <TournamentProblem key={workspaceKey} {...props} entry={entry} />
  return <ProblemBody key={workspaceKey} {...props} battleCode={battleCode} />
}
