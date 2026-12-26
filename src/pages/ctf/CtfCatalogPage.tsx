import FilterToggle from '../../components/FilterToggle'
import PageHeading from '../../components/PageHeading'
import Chip from '../../components/ui/Chip'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Check, RotateCcw } from 'lucide-react'
import FavoriteButton from '../../components/FavoriteButton'
import MemberLock from '../../components/MemberLock'
import { useFavorites } from '../../hooks/useFavorites'
import { useAuth } from '../../contexts/useAuth'
import { getCtfProgress, listCtfChallenges } from '../../services/ctfApi'
import { MapHold } from '../study/exercises/liveJudge/MapFold'
import { useMapOpen } from '../study/exercises/liveJudge/mapOpen'
import { JudgePagination } from '../study/exercises/JudgePagination'
import { JudgeTierBadge } from '../study/exercises/JudgeTierBadge'
import { TierProgress } from '../study/exercises/TierProgress'
import { CTF_CATEGORIES, CTF_CATEGORY_GUIDES } from './ctfLabels'
import { CTF_TIER_FAMILIES, ctfPath, ctfTierFamily, ctfVoted, filterCtf, parseCtfFilters } from './ctfFilter'
import '../study/study.css'
import '../study/exercises/exercises.css'
import '../study/exercises/judge-catalog.css'
import './ctf.css'

const ProblemMap = lazy(() => import('../study/exercises/liveJudge/ProblemMap'))

const PAGE_SIZE = 24

export default function CtfCatalogPage() {
  const { user, loading } = useAuth()
  const [params, setParams] = useSearchParams()
  const favorites = useFavorites('ctf', user ? String(user.studentId) : null)
  const { query, category, tier, status, favorites: onlyFavorites, unsolvedByAll, sort } = parseCtfFilters(params, Boolean(user))
  const categoryGuide = category ? CTF_CATEGORY_GUIDES[category] : null
  const rawPage = Number(params.get('page'))
  const requestedPage = Number.isSafeInteger(rawPage) && rawPage >= 1 ? rawPage : 1
  const change = (key: string, value: string) => setParams((current) => {
    const next = new URLSearchParams(current)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key !== 'page') next.delete('page')
    return next
  }, { replace: true })
  // Old links: `shown` came from the "더 보기" list, `status=favorite` from before the 즐겨찾기만 checkbox.
  useEffect(() => {
    if (!params.has('shown') && params.get('status') !== 'favorite') return
    setParams((current) => {
      const next = new URLSearchParams(current)
      next.delete('shown')
      if (next.get('status') === 'favorite') { next.delete('status'); next.set('fav', '1') }
      return next
    }, { replace: true })
  }, [params, setParams])
  const challenges = useQuery({ queryKey: ['ctf', 'challenges'], queryFn: listCtfChallenges })
  const progress = useQuery({
    queryKey: ['ctf', 'progress', user?.studentId],
    queryFn: getCtfProgress,
    enabled: Boolean(user),
  })
  const solved = useMemo(() => new Set(progress.data?.solvedIds ?? []), [progress.data])
  const all = challenges.data ?? []
  const [mapOpen, toggleMap] = useMapOpen()
  const [condOpen, setCondOpen] = useState(false)
  const solvedKeys = useMemo(() => new Set([...solved].map((id) => `c${id}`)), [solved])
  const visible = filterCtf(all, { query, category, tier, status, favorites: onlyFavorites, unsolvedByAll, sort }, solved, favorites.ids)
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const page = Math.min(requestedPage, pageCount)
  const rows = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const hasFilters = Boolean(query || category || tier || status || onlyFavorites || unsolvedByAll || sort !== 'number')
  const solvedTotal = all.filter((item) => solved.has(item.id)).length
  const familyCounts = CTF_TIER_FAMILIES.map(([family, label]) => {
    const inFamily = all.filter((item) => ctfTierFamily(item) === family)
    return { family, label, total: inFamily.length, solved: inFamily.filter((item) => solved.has(item.id)).length }
  })
  // The summary counts need both lists: with only the member's record in, "아직 푼 문제가 없어요" would flash for a member who has solved some.
  const showProgress = Boolean(user) && progress.isSuccess && challenges.isSuccess
  // A solved/unsolved filter has nothing to compare with until the member's progress arrives.
  const statusPending = Boolean(user && status && progress.isPending)
  const search = params.size ? `?${params}` : ''

  return <main className="study-page ex-page judge-catalog ctf-catalog">
    <div className="ex-container">
      <PageHeading back={{ to: '/study', label: '스터디 자료' }}
        action={user && <Link className="apple-action-secondary inline-flex items-center px-3 text-sm" to="/community?cat=NO_REPLY">댓글 없는 질문</Link>}>CTF 문제실</PageHeading>

      {showProgress && <TierProgress items={familyCounts} summary={solvedTotal ? `${solvedTotal}문제를 풀었어요. 전체 ${all.length}문제 중 ${all.length - solvedTotal}문제가 남았어요.` : '아직 푼 문제가 없어요. 자료에서 플래그를 찾아 제출해 보세요.'} />}

      {!loading && <Suspense fallback={<MapHold kind="ctf" open={mapOpen} onToggle={toggleMap} />}>
        <ProblemMap open={mapOpen} onToggle={toggleMap} kind="ctf" listId="ctf-list" solved={solvedKeys} solvedReady={progress.isSuccess} />
      </Suspense>}

      <section className="judge-catalog-list" aria-labelledby="ctf-list">
        <h2 id="ctf-list" className="sr-only">전체 문제</h2>
        <div id="ctf-conditions" data-conds={condOpen ? 'open' : 'closed'} className="judge-catalog-filters" role="group" aria-label="CTF 문제 필터">
          <label className="judge-search"><span className="sr-only">문제 검색</span><input type="search" value={query} onChange={(event) => change('q', event.target.value)} placeholder="번호, 제목, 주제" /></label>
          <label className="judge-sort"><span className="sr-only">정렬</span><select value={sort} onChange={(event) => change('sort', event.target.value)}><option value="number">문제 번호순</option><option value="recommended">쉬운 난이도순</option><option value="newest">최신순</option><option value="title">제목순</option><option value="hard">어려운 난이도순</option><option value="solved">푼 사람 많은 순</option><option value="fewest">푼 사람 적은 순</option></select></label>
          <FilterToggle open={condOpen} onToggle={() => setCondOpen(!condOpen)} controls="ctf-conditions" count={[tier, category, status, onlyFavorites, unsolvedByAll].filter(Boolean).length} />
          <label className="page-cond"><span className="sr-only">난이도</span><select value={tier} onChange={(event) => change('tier', event.target.value)}>
            <option value="">전체 난이도</option>
            {CTF_TIER_FAMILIES.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select></label>
          <label className="page-cond"><span className="sr-only">분야</span><select value={category} onChange={(event) => change('category', event.target.value)}>
            <option value="">전체 분야</option>
            {Object.entries(CTF_CATEGORIES).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select></label>
          {user ? <label className="page-cond"><span className="sr-only">해결 상태</span><select value={status} disabled={!progress.isSuccess} onChange={(event) => change('status', event.target.value)}><option value="">전체 상태</option><option value="solved">해결</option><option value="unsolved">미해결</option></select></label> : <span className="ctf-filter-gap page-cond" aria-hidden="true" />}
          {favorites.enabled && <label className="judge-fav-filter page-cond"><input type="checkbox" checked={onlyFavorites} onChange={(event) => change('fav', event.target.checked ? '1' : '')} />즐겨찾기만 ({favorites.ids.length})<small className="judge-fav-note">이 브라우저에 저장돼요</small></label>}
          <label className="judge-fav-filter page-cond"><input type="checkbox" checked={unsolvedByAll} onChange={(event) => change('nobody', event.target.checked ? '1' : '')} />아직 아무도 못 푼 문제</label>
          {hasFilters && <button type="button" className="judge-filter-reset" onClick={() => setParams({}, { replace: true })}><RotateCcw size={14} aria-hidden="true" />초기화</button>}
        </div>
        {categoryGuide && <p className="judge-result-count">{categoryGuide.summary} {categoryGuide.lesson && <Link to={categoryGuide.lesson} className="underline">관련 강의</Link>}</p>}
        {(challenges.isPending || statusPending) && <p role="status" className="ctf-state">문제를 불러오는 중…</p>}
        {challenges.isError && <p role="alert" className="ctf-state">문제를 불러오지 못했습니다. <button type="button" onClick={() => void challenges.refetch()}>다시 불러오기</button></p>}
        {user && progress.isError && <p role="alert" className="ctf-state">해결 기록을 불러오지 못했습니다. <button type="button" onClick={() => void progress.refetch()}>다시 불러오기</button></p>}
        {challenges.isSuccess && !statusPending && <p className="judge-result-count" role="status">{visible.length.toLocaleString('ko-KR')}개 문제</p>}
        {challenges.isSuccess && !statusPending && (rows.length > 0 ? <ul className="judge-table coms-page-enter" key={[category, tier, status, onlyFavorites, unsolvedByAll, sort].join("|")}>
          <li className="judge-table-head" aria-hidden="true"><span /><span>번호</span><span>제목</span><span>난이도</span><span>해결</span></li>
          {rows.map((item) => {
            const done = solved.has(item.id)
            return <li key={item.id} className="judge-table-item">
              <Link to={ctfPath(item, search)} className="judge-table-row">
                <span className="judge-table-state" data-solved={done || undefined}>{done ? <Check size={18} aria-hidden="true" /> : null}<span className="sr-only">{done ? '해결' : showProgress ? '미해결' : ''}</span></span>
                <span className="judge-table-number">{item.number ?? '-'}</span>
                <strong><span className="judge-table-title">{item.title}</span><MemberLock /><span className="judge-table-chips"><Chip>{CTF_CATEGORIES[item.category]}</Chip></span></strong>
                <JudgeTierBadge problem={{ level: 1, difficultyTier: item.tier ?? 0 }} stats={ctfVoted(item)} />
                <span className="judge-table-solvers">{item.solvedCount}명</span>
              </Link>
              {favorites.enabled && <FavoriteButton className="judge-row-star" active={favorites.has(item.id)} label={item.number === undefined ? item.title : `${item.number}번 ${item.title}`} onToggle={() => favorites.toggle(item.id)} />}
            </li>
          })}
        </ul> : hasFilters ? <div className="judge-empty"><p>일치하는 문제가 없습니다.</p><button type="button" onClick={() => setParams({}, { replace: true })}>조건 초기화</button></div>
          // No filter and no problem: the open map already says so; a folded map leaves the list to say it.
          : !mapOpen && <div className="judge-empty"><p>아직 등록된 문제가 없습니다.</p></div>)}
        <JudgePagination page={page} pageCount={pageCount} label="문제 목록 페이지" onPage={(next) => change('page', String(next))} />
      </section>
    </div>
  </main>
}
