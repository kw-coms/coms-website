import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, CalendarDays, History, CalendarRange, ExternalLink, FilePlus2, FolderOpen, RotateCcw, Settings2, Share2, Swords, Trophy } from 'lucide-react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import MemberLock from '../../../components/MemberLock'
import PageHeading from '../../../components/PageHeading'
import { useAuth } from '../../../contexts/useAuth'
import { useFavorites } from '../../../hooks/useFavorites'
import FavoriteButton from '../../../components/FavoriteButton'
import { algorithmChallenges } from './algorithmChallenges'
import { useJudgeProgress, shareJudgeResult } from './judgeProgress'
import { JudgeTierBadge } from './JudgeTierBadge'
import { JUDGE_TIER_FAMILIES, judgeTier, votedProblem } from './judgeTiers'
import { problemStatus } from './navigation'
import { numberedProblemNumber, numberedProblemPath } from './problemNumbers'
import { useNumberedCatalog } from './useNumberedCatalog'
import { catalogStatsQuery } from './clubApi'
import { useProgress } from './progress'
import { LANG_NAMES } from './types'
import '../study.css'
import './exercises.css'
import './judge-catalog.css'

const PAGE_SIZE = 30
const TIER_VALUES = new Set([...JUDGE_TIER_FAMILIES.map(({ value }) => value), ...Array.from({ length: 32 }, (_, value) => String(value))])
const LANG_VALUES = Object.keys(LANG_NAMES)
const STATUS_VALUES = new Set(['solved', 'unsolved'])
const SORT_VALUES = ['number', 'recent', 'title', 'easy', 'hard', 'solved', 'correct', 'wrong', 'likes'] as const
const MEMBER_SORTS = new Set(['solved', 'correct', 'wrong', 'likes'])

export default function AlgorithmPage() {
  const { user } = useAuth()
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
  const pageNumbers = Array.from({ length: Math.min(5, pageCount) }, (_, index) =>
    Math.max(1, Math.min(page - 2, pageCount - 4)) + index,
  )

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

  return <main className="study-page ex-page judge-catalog">
    <div className="ex-container">
      <nav className="judge-catalog-back" aria-label="알고리즘 메뉴">
        <Link to="/study"><ArrowLeft size={16} aria-hidden="true" />스터디 자료</Link>
        {user && <div className="judge-catalog-actions">
          <Link to="/study/algorithms/status"><History size={16} aria-hidden="true" />내 제출 현황</Link>
          <Link to="/study/algorithms/battles"><Swords size={16} aria-hidden="true" />친선 배틀</Link>
          <Link to="/study/algorithms/tournaments"><Trophy size={16} aria-hidden="true" />알고리즘 대회</Link>
          <Link to="/study/algorithms/problem-sets"><FolderOpen size={16} aria-hidden="true" />문제집</Link>
          <Link to="/study/algorithms/authoring"><FilePlus2 size={16} aria-hidden="true" />문제 출제</Link>
          <Link to="/study/algorithms/settings" state={{ from: location.pathname + location.search }}><Settings2 size={16} aria-hidden="true" />코딩 설정</Link>
        </div>}
      </nav>
      <header className="judge-catalog-hero">
        <div>
          <PageHeading>알고리즘 문제</PageHeading>
          <p>문제를 고르고 코드를 제출하세요. 오늘의 문제부터 차근차근 시작할 수 있습니다.</p>
        </div>
        <div className="judge-catalog-tally" aria-live="polite">
          <span>등록 문제</span>
          <strong>{numberedExercises.length.toLocaleString('ko-KR')}</strong>
        </div>
      </header>

      <Link className="study-overview-resume" to="/study/algorithms/external"><ExternalLink size={17} aria-hidden="true" /><span><b>외부 알고리즘 문제</b> Codeforces 공식 문제 찾아보기</span><ArrowRight size={16} aria-hidden="true" /></Link>

      {user && <section className="judge-achievements" aria-label="내 문제 풀이 기록">
        <div><strong>{verified ? verified.solved.length : solvedNumbers.size}</strong><span>{verified ? '채점 완료' : '브라우저 해결 기록'}</span></div>
        <div><strong>{verified?.solvedToday ?? 0}</strong><span>오늘 해결</span></div>
        <div><strong>{verified?.streak ?? 0}</strong><span>연속 풀이일</span></div>
        {verified && <button type="button" onClick={() => void share()}><Share2 size={16} aria-hidden="true" />기록 공유</button>}
        {shareMessage && <p role="status">{shareMessage}</p>}
      </section>}

      <div id="daily-challenge" className="judge-challenges">
        {[
          { id: 'daily', label: '오늘의 문제', icon: CalendarDays, ...daily },
          { id: 'weekly', label: '주간 문제', icon: CalendarRange, ...weekly },
        ].map(({ id, label, icon: Icon, problem, dates }) => {
          const number = numberedProblemNumber(problem.id)
          if (number === undefined) return null
          const solved = solvedNumbers.has(number)
          return <section key={id} className="judge-challenge" data-kind={id} aria-labelledby={`algorithm-${id}`}>
            <div className="judge-challenge-top"><h2 id={`algorithm-${id}`}><Icon size={18} aria-hidden="true" />{label}</h2><span>{dates}</span></div>
            <p className="judge-challenge-number">{number}번</p>
            <h3>{problem.title}</h3>
            <div className="judge-challenge-meta"><JudgeTierBadge problem={problem} stats={catalogStats?.[number]} /><span>{problem.topics.join(' · ')}</span></div>
            <div className="judge-challenge-bottom">
              <Link to={numberedProblemPath(number)}>{solved ? '다시 풀기' : '문제 풀기'} <MemberLock /><ArrowRight size={17} aria-hidden="true" /></Link>
              {solved && <span className="judge-solved">해결 완료</span>}
            </div>
          </section>
        })}
      </div>
      <p className="judge-schedule">한국 시간 기준 매일 자정과 매주 월요일에 과제가 바뀝니다.</p>

      <section className="judge-catalog-list" aria-labelledby="algorithm-list">
        <div className="judge-list-heading"><h2 id="algorithm-list">전체 문제</h2></div>
        <div className="judge-catalog-filters" role="group" aria-label="알고리즘 문제 필터">
          <label className="judge-search">문제 검색<input type="search" value={query} onChange={(event) => changeFilter('q', event.target.value)} placeholder="번호, 제목, 주제" /></label>
          <label>난이도<select value={tier} onChange={(event) => changeFilter('tier', event.target.value)}>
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
          <label>언어<select value={language} onChange={(event) => changeFilter('lang', event.target.value)}><option value="">전체 언어</option>{Object.entries(LANG_NAMES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
          <label>해결 상태<select value={status} onChange={(event) => changeFilter('status', event.target.value)}><option value="">전체 상태</option><option value="solved">해결</option><option value="unsolved">미해결</option></select></label>
          <label>정렬<select value={sort} onChange={(event) => changeFilter('sort', event.target.value)}>
            <option value="number">문제 번호순</option><option value="recent">번호 내림차순</option><option value="title">제목순</option>
            <option value="easy">쉬운 난이도순</option><option value="hard">어려운 난이도순</option>
            {user && <><option value="solved">푼 사람 많은 순</option><option value="correct">정답률 높은 순</option><option value="wrong">오답률 높은 순</option><option value="likes">좋아요 많은 순</option></>}
          </select></label>
          {favorites.enabled && <label className="judge-fav-filter"><input type="checkbox" checked={onlyFavorites} onChange={(event) => changeFilter('fav', event.target.checked ? '1' : '')} />즐겨찾기만 ({favorites.ids.length})</label>}
          {hasFilters && <button type="button" className="judge-filter-reset" onClick={() => setSearch({}, { replace: true })}><RotateCcw size={14} aria-hidden="true" />초기화</button>}
        </div>
        <p className="judge-result-count" role="status">{visible.length.toLocaleString('ko-KR')}개 문제{user && catalogStats && ' · 정답률·오답률은 기록 시작 이후 제출 기준'}</p>
        {user && statsQuery.isError && <p role="alert">문제 통계를 불러오지 못했습니다. <button type="button" onClick={() => void statsQuery.refetch()}>다시 시도</button></p>}
        {rows.length > 0 ? <ul className="judge-table">
          <li className="judge-table-head" aria-hidden="true"><span>번호</span><span>문제</span><span>난이도</span><span>언어</span><span>상태</span></li>
          {rows.map(({ number, problem }) => {
            const solved = solvedNumbers.has(number)
            const state = problemStatus(saved[problem.id])
            const stats = catalogStats?.[number]
            const attempts = (stats?.accepted ?? 0) + (stats?.wrong ?? 0)
            const correctRate = attempts ? Math.round(100 * (stats?.accepted ?? 0) / attempts) : null
            return <li key={number} className="judge-table-item">
              <Link to={numberedProblemPath(number, language)} className="judge-table-row">
                <span className="judge-table-number">{number}</span>
                <strong>{problem.title}<MemberLock /><small>{problem.sourceId ? 'DailyCoding · ' : ''}{problem.topics.slice(0, 2).join(' · ')}</small>{user && catalogStats && <small className="judge-table-metrics">{stats?.solved ?? 0}명 해결 · {correctRate === null ? '정답률 집계 전' : `정답 ${correctRate}% · 오답 ${100 - correctRate}%`} · 좋아요 {stats?.likes ?? 0}</small>}</strong>
                <JudgeTierBadge problem={problem} stats={stats} />
                <span className="judge-table-languages">{problem.langs.map((lang) => LANG_NAMES[lang]).join(' · ')}</span>
                <span className="judge-table-state" data-solved={solved || undefined}>{solved ? '해결' : state === 'new' ? '미시도' : state}</span>
              </Link>
              {favorites.enabled && <FavoriteButton className="judge-row-star" active={favorites.has(String(number))} label={`${number}번 ${problem.title}`} onToggle={() => favorites.toggle(String(number))} />}
            </li>
          })}
        </ul> : <div className="judge-empty"><p>일치하는 문제가 없습니다.</p><button type="button" onClick={() => setSearch({}, { replace: true })}>조건 초기화</button></div>}
        {pageCount > 1 && <nav className="judge-pagination" aria-label="문제 목록 페이지">
          <button type="button" disabled={page === 1} onClick={() => changeFilter('page', String(page - 1))} aria-label="이전 페이지"><ArrowLeft size={16} /></button>
          {pageNumbers.map((number) => <button key={number} type="button" aria-current={number === page ? 'page' : undefined} onClick={() => changeFilter('page', String(number))}>{number}</button>)}
          <button type="button" disabled={page === pageCount} onClick={() => changeFilter('page', String(page + 1))} aria-label="다음 페이지"><ArrowRight size={16} /></button>
        </nav>}
      </section>
    </div>
  </main>
}
