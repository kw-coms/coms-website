import Chip from '../../../components/ui/Chip'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Check, ExternalLink, FilePlus2, FolderOpen, History, RotateCcw, Settings2, Share2, Swords, Trophy } from 'lucide-react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import MemberLock from '../../../components/MemberLock'
import { useAuth } from '../../../contexts/useAuth'
import { useFavorites } from '../../../hooks/useFavorites'
import FavoriteButton from '../../../components/FavoriteButton'
import { algorithmChallenges } from './algorithmChallenges'
import { useJudgeProgress, shareJudgeResult } from './judgeProgress'
import { JudgePagination } from './JudgePagination'
import { TierProgress } from './TierProgress'
import { JudgeTierBadge } from './JudgeTierBadge'
import { JUDGE_TIER_FAMILIES, judgeTier, votedProblem } from './judgeTiers'
import { numberedProblemNumber, numberedProblemPath } from './problemNumbers'
import { useNumberedCatalog } from './useNumberedCatalog'
import { catalogStatsQuery } from './clubApi'
import { useProgress } from './progress'
import { LANG_NAMES } from './types'
import { LIVE_PROBLEM_NUMBER } from './liveJudge/judgeCases'
import MapFold, { MapFolded } from './liveJudge/MapFold'
import { useMapOpen } from './liveJudge/mapOpen'
import '../study.css'
import './exercises.css'
import './judge-catalog.css'

// Chunks of the visitor demo and of the map: loaded only where they are shown, never for the list itself.
const LiveJudge = lazy(() => import('./liveJudge/LiveJudge'))
const ProblemMap = lazy(() => import('./liveJudge/ProblemMap'))

const PAGE_SIZE = 30
const TIER_ORDER = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'ruby', 'master', 'unrated']
const TIER_VALUES = new Set([...JUDGE_TIER_FAMILIES.map(({ value }) => value), ...Array.from({ length: 32 }, (_, value) => String(value))])
const LANG_VALUES = Object.keys(LANG_NAMES)
const STATUS_VALUES = new Set(['solved', 'unsolved'])
const SORT_VALUES = ['number', 'recent', 'title', 'easy', 'hard', 'solved', 'correct', 'wrong', 'likes'] as const
const MEMBER_SORTS = new Set(['solved', 'correct', 'wrong', 'likes'])

// Grouped by what the reader wants: look back, compete, or make and set up.
const toolGroups = [
  { title: '내 기록', tools: [
    { to: '/study/algorithms/status', label: '내 제출 현황', note: '낸 제출을 최신순으로', Icon: History },
    { to: '/study/algorithms/problem-sets', label: '문제집', note: '문제를 모아 링크로 공유', Icon: FolderOpen },
  ] },
  { title: '겨루기', tools: [
    { to: '/study/algorithms/battles', label: '친선 배틀', note: '친구와 같은 문제를 동시에', Icon: Swords },
    { to: '/study/algorithms/tournaments', label: '알고리즘 대회', note: '라운드로 겨루는 동아리 대회', Icon: Trophy },
  ] },
  { title: '만들기·설정', tools: [
    { to: '/study/algorithms/authoring', label: '문제 출제', note: '새 문제를 제안하고 검증', Icon: FilePlus2 },
    { to: '/study/algorithms/external', label: '외부 알고리즘 문제', note: 'Codeforces 문제와 대회 일정', Icon: ExternalLink },
    { to: '/study/algorithms/settings', label: '코딩 설정', note: '기본 언어와 코드 템플릿', Icon: Settings2, remember: true },
  ] },
]

export default function AlgorithmPage() {
  const { user, loading } = useAuth()
  const numberedExercises = useNumberedCatalog()
  const statsQuery = useQuery({ ...catalogStatsQuery(), enabled: Boolean(user) })
  const catalogStats = statsQuery.data?.stats
  const tierOf = (problem: Parameters<typeof judgeTier>[0], number: number) => judgeTier(votedProblem(problem, catalogStats?.[number]))
  const location = useLocation()
  const verified = useJudgeProgress(Boolean(user))
  const saved = useProgress()
  const favorites = useFavorites('algorithm', user ? String(user.studentId) : null)
  const [now, setNow] = useState(Date.now)
  const [shareMessage, setShareMessage] = useState('')
  const [search, setSearch] = useSearchParams()
  const { daily, weekly, nextMidnight } = algorithmChallenges(now)
  const query = search.get('q') ?? ''
  const term = query.trim().replace(/^#/, '').toLocaleLowerCase('ko-KR')
  const tier = TIER_VALUES.has(search.get('tier') ?? '') ? search.get('tier') ?? '' : ''
  const language = LANG_VALUES.includes(search.get('lang') ?? '') ? search.get('lang') ?? '' : ''
  const status = STATUS_VALUES.has(search.get('status') ?? '') ? search.get('status') ?? '' : ''
  const onlyFavorites = favorites.enabled && search.get('fav') === '1'
  const requestedSort = SORT_VALUES.find((value) => value === search.get('sort')) ?? 'number'
  const sort = !user && MEMBER_SORTS.has(requestedSort) ? 'number' : requestedSort
  const rawPage = Number(search.get('page'))
  const requestedPage = Number.isSafeInteger(rawPage) && rawPage >= 1 ? rawPage : 1
  const solvedNumbers = new Set(verified?.solved ?? numberedExercises.filter(({ problem }) => saved[problem.id]?.solved).map(({ number }) => number))
  const [mapOpen, toggleMap] = useMapOpen()
  const solvedSignature = [...solvedNumbers].join(',')
  const solvedKeys = useMemo(() => new Set(solvedSignature ? solvedSignature.split(',').map((number) => `a${number}`) : []), [solvedSignature])
  const exactNumber = /^\d+$/.test(term) && numberedExercises.some(({ number }) => String(number) === term)
  const visible = numberedExercises.filter(({ problem, number }) =>
    (!tier || tierOf(problem, number).family === tier || String(tierOf(problem, number).value) === tier) &&
    (!language || problem.langs.some((lang) => lang === language)) &&
    (!status || solvedNumbers.has(number) === (status === 'solved')) &&
    (!onlyFavorites || favorites.has(String(number))) &&
    (!term || (exactNumber ? String(number) === term : String(number).startsWith(term)) || problem.title.toLocaleLowerCase('ko-KR').includes(term) ||
      problem.topics.some((topic) => topic.toLocaleLowerCase('ko-KR').includes(term))),
  ).sort((left, right) => {
    const a = catalogStats?.[left.number]
    const b = catalogStats?.[right.number]
    const acceptance = (stats: typeof a) => stats && stats.accepted + stats.wrong > 0
      ? stats.accepted / (stats.accepted + stats.wrong) : -1
    let order = 0
    if (sort === 'recent') order = right.number - left.number
    if (sort === 'title') order = left.problem.title.localeCompare(right.problem.title, 'ko-KR')
    if (sort === 'easy') order = (tierOf(left.problem, left.number).value || 32) - (tierOf(right.problem, right.number).value || 32)
    if (sort === 'hard') order = tierOf(right.problem, right.number).value - tierOf(left.problem, left.number).value
    if (sort === 'solved') order = (b?.solved ?? 0) - (a?.solved ?? 0)
    if (sort === 'correct') order = acceptance(b) - acceptance(a)
    if (sort === 'wrong') {
      const leftRate = acceptance(a)
      const rightRate = acceptance(b)
      order = leftRate === rightRate ? 0 : leftRate < 0 ? 1 : rightRate < 0 ? -1 : leftRate - rightRate
    }
    if (sort === 'likes') order = (b?.likes ?? 0) - (a?.likes ?? 0)
    return order || left.number - right.number
  })
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const page = Math.min(requestedPage, pageCount)
  const rows = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const hasFilters = Boolean(query || tier || language || status || onlyFavorites || sort !== 'number')
  const changeFilter = (key: 'q' | 'tier' | 'lang' | 'status' | 'fav' | 'sort' | 'page', value: string) => {
    setSearch((current) => {
      const next = new URLSearchParams(current)
      if (value) next.set(key, value)
      else next.delete(key)
      if (key !== 'page') next.delete('page')
      return next
    }, { replace: true })
  }
  useEffect(() => {
    const refresh = () => setNow(Date.now())
    const timer = window.setTimeout(refresh, Math.max(0, nextMidnight - Date.now()))
    window.addEventListener('focus', refresh)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [nextMidnight])

  const share = async () => {
    if (!verified) return
    try {
      await shareJudgeResult({ progress: verified })
      setShareMessage('기록 링크를 공유했습니다.')
    } catch {
      setShareMessage('기록 링크를 공유하지 못했습니다.')
    }
  }

  const familyCounts = TIER_ORDER.map((family) => {
    const inFamily = numberedExercises.filter(({ problem, number }) => tierOf(problem, number).family === family)
    return { family, label: JUDGE_TIER_FAMILIES.find(({ value }) => value === family)?.label ?? family, total: inFamily.length, solved: inFamily.filter(({ number }) => solvedNumbers.has(number)).length }
  })
  const solvedCount = verified ? verified.solved.length : solvedNumbers.size
  const progressSummary = !solvedCount ? '아직 푼 문제가 없어요. 아래에서 하나를 골라 시작해 보세요.'
    : [`${solvedCount}문제를 풀었어요.`, verified?.solvedToday ? `오늘 ${verified.solvedToday}문제를 풀었고` : '', verified?.streak ? `${verified.streak}일 연속으로 풀고 있어요.` : '', verified ? '' : '(이 브라우저의 기록 기준)'].filter(Boolean).join(' ')

  return <main className="study-page ex-page judge-catalog">
    <div className="ex-container">
      <nav className="judge-catalog-back" aria-label="알고리즘 메뉴">
        <Link to="/study"><ArrowLeft size={16} aria-hidden="true" />스터디 자료</Link>
      </nav>
      <div className="judge-titlebar"><h1 className="judge-catalog-title">알고리즘 문제</h1></div>

      {user && <TierProgress items={familyCounts} summary={progressSummary}>
        {verified && <button type="button" onClick={() => void share()}><Share2 size={16} aria-hidden="true" />기록 공유</button>}
        {shareMessage && <span role="status">{shareMessage}</span>}
      </TierProgress>}

      <div id="daily-challenge" className="judge-challenges">
        {[
          { id: 'daily', label: '오늘의 문제', ...daily },
          { id: 'weekly', label: '주간 문제', ...weekly },
        ].map(({ id, label, problem, dates }) => {
          const number = numberedProblemNumber(problem.id)
          if (number === undefined) return null
          const solved = solvedNumbers.has(number)
          return <section key={id} className="judge-challenge" data-kind={id} aria-labelledby={`algorithm-${id}`}>
            <div className="judge-challenge-top"><h2 id={`algorithm-${id}`}>{label}</h2><span>{dates}</span></div>
            <div className="judge-challenge-body"><b>{number}</b><h3 className="judge-challenge-title">{problem.title}</h3><JudgeTierBadge problem={problem} stats={catalogStats?.[number]} /></div>
            <div className="judge-challenge-bottom">
              {solved ? <span className="judge-solved">해결 완료</span> : <span />}
              <Link to={numberedProblemPath(number)}>{solved ? '다시 풀기' : '문제 풀기'} <MemberLock /></Link>
            </div>
          </section>
        })}
      </div>
      <p className="judge-schedule">한국 시간 기준 매일 자정과 매주 월요일에 과제가 바뀝니다.</p>

      {user && <nav className="judge-tools" aria-label="알고리즘 도구">
        {toolGroups.map(({ title, tools }, index) => <section key={title} className="judge-tools-group" aria-labelledby={`judge-tools-${index}`}>
          <h2 id={`judge-tools-${index}`}>{title}</h2>
          <ul>{tools.map(({ to, label, note, Icon, remember }) => <li key={to}>
            <Link to={to} state={remember ? { from: location.pathname + location.search } : undefined}>
              <Icon size={20} aria-hidden="true" /><span><strong>{label}</strong><small>{note}</small></span>
            </Link>
          </li>)}</ul>
        </section>)}
      </nav>}

      {!user && !loading && <div className="judge-live"><Suspense fallback={<div className="judge-live-hold" aria-hidden="true" />}><LiveJudge /></Suspense></div>}

      {!loading && !mapOpen && <MapFolded onToggle={toggleMap} />}
      {!loading && mapOpen && <Suspense fallback={<div id="problem-map" className="pm-hold" aria-hidden="true" />}>
        <ProblemMap fold={<MapFold open onToggle={toggleMap} />} kind="algorithm" listId="algorithm-list" entries={numberedExercises} stats={catalogStats} solved={solvedKeys} solvedReady={Boolean(user) && verified !== null} liveNumber={!user ? LIVE_PROBLEM_NUMBER : undefined} />
      </Suspense>}

      <section className="judge-catalog-list" aria-labelledby="algorithm-list">
        <h2 id="algorithm-list" className="sr-only">전체 문제</h2>
        <div className="judge-catalog-filters" role="group" aria-label="알고리즘 문제 필터">
          <label className="judge-search"><span className="sr-only">문제 검색</span><input type="search" value={query} onChange={(event) => changeFilter('q', event.target.value)} placeholder="문제 검색: 번호, 제목, 주제" /></label>
          <label><span className="sr-only">난이도</span><select value={tier} onChange={(event) => changeFilter('tier', event.target.value)}>
            <option value="">전체 난이도</option>
            <option value="unrated">미평가</option>
            {JUDGE_TIER_FAMILIES.slice(1, -1).map((family, index) => <optgroup key={family.value} label={family.label}>
              <option value={family.value}>{family.label} 전체</option>
              {[0, 1, 2, 3, 4].map((offset) => {
                const value = index * 5 + offset + 1
                return <option key={value} value={value}>{judgeTier({ level: 1, difficultyTier: value }).label}</option>
              })}
            </optgroup>)}
            <option value="master">마스터</option>
          </select></label>
          <label><span className="sr-only">언어</span><select value={language} onChange={(event) => changeFilter('lang', event.target.value)}><option value="">전체 언어</option>{Object.entries(LANG_NAMES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
          <label><span className="sr-only">해결 상태</span><select value={status} onChange={(event) => changeFilter('status', event.target.value)}><option value="">전체 상태</option><option value="solved">해결</option><option value="unsolved">미해결</option></select></label>
          <label><span className="sr-only">정렬</span><select value={sort} onChange={(event) => changeFilter('sort', event.target.value)}>
            <option value="number">문제 번호순</option><option value="recent">번호 내림차순</option><option value="title">제목순</option>
            <option value="easy">쉬운 난이도순</option><option value="hard">어려운 난이도순</option>
            {user && <><option value="solved">푼 사람 많은 순</option><option value="correct">정답률 높은 순</option><option value="wrong">오답률 높은 순</option><option value="likes">좋아요 많은 순</option></>}
          </select></label>
          {favorites.enabled && <label className="judge-fav-filter"><input type="checkbox" checked={onlyFavorites} onChange={(event) => changeFilter('fav', event.target.checked ? '1' : '')} />즐겨찾기만 ({favorites.ids.length})</label>}
          {hasFilters && <button type="button" className="judge-filter-reset" onClick={() => setSearch({}, { replace: true })}><RotateCcw size={14} aria-hidden="true" />초기화</button>}
        </div>
        <p className="judge-result-count" role="status">{visible.length.toLocaleString('ko-KR')}개 문제{user && catalogStats && '. 정답률은 기록을 시작한 뒤의 제출 기준이에요.'}</p>
        {user && statsQuery.isError && <p role="alert">문제 통계를 불러오지 못했습니다. <button type="button" onClick={() => void statsQuery.refetch()}>다시 시도</button></p>}
        {rows.length > 0 ? <ul className="judge-table" data-rate="">
          <li className="judge-table-head" aria-hidden="true"><span /><span>번호</span><span>제목</span><span>난이도</span><span>해결</span><span>정답률</span></li>
          {rows.map(({ number, problem }) => {
            const solved = solvedNumbers.has(number)
            const stats = catalogStats?.[number]
            const attempts = (stats?.accepted ?? 0) + (stats?.wrong ?? 0)
            const correctRate = attempts ? Math.round(100 * (stats?.accepted ?? 0) / attempts) : null
            return <li key={number} className="judge-table-item">
              <Link to={numberedProblemPath(number, language)} className="judge-table-row">
                <span className="judge-table-state" data-solved={solved || undefined}>{solved ? <Check size={18} aria-hidden="true" /> : null}<span className="sr-only">{solved ? '해결' : '미해결'}</span></span>
                <span className="judge-table-number">{number}</span>
                <strong><span className="judge-table-title">{problem.title}</span><MemberLock />{problem.topics.length > 0 && <span className="judge-table-chips">{problem.topics.slice(0, 3).map((topic) => <Chip key={topic}>{topic}</Chip>)}</span>}</strong>
                <JudgeTierBadge problem={problem} stats={stats} />
                <span className="judge-table-solvers">{user && stats ? `${stats.solved}명` : '-'}</span>
                <span className="judge-table-rate">{correctRate === null ? '-' : `${correctRate}%`}</span>
              </Link>
              {favorites.enabled && <FavoriteButton className="judge-row-star" active={favorites.has(String(number))} label={`${number}번 ${problem.title}`} onToggle={() => favorites.toggle(String(number))} />}
            </li>
          })}
        </ul> : <div className="judge-empty"><p>일치하는 문제가 없습니다.</p><button type="button" onClick={() => setSearch({}, { replace: true })}>조건 초기화</button></div>}
        <JudgePagination page={page} pageCount={pageCount} label="문제 목록 페이지" onPage={(next) => changeFilter('page', String(next))} />
      </section>
    </div>
  </main>
}
