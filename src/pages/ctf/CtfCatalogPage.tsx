import { useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, RotateCcw } from 'lucide-react'
import FavoriteButton from '../../components/FavoriteButton'
import MemberLock from '../../components/MemberLock'
import { useFavorites } from '../../hooks/useFavorites'
import PageHeading from '../../components/PageHeading'
import { useAuth } from '../../contexts/useAuth'
import { getCtfProgress, listCtfChallenges } from '../../services/ctfApi'
import { JudgePagination } from '../study/exercises/JudgePagination'
import { JudgeTierBadge } from '../study/exercises/JudgeTierBadge'
import { CTF_CATEGORIES, CTF_CATEGORY_GUIDES } from './ctfLabels'
import { CTF_TIER_FAMILIES, ctfPath, ctfTierFamily, filterCtf, parseCtfFilters } from './ctfFilter'
import '../study/study.css'
import '../study/exercises/exercises.css'
import '../study/exercises/judge-catalog.css'
import './ctf.css'

const PAGE_SIZE = 24

export default function CtfCatalogPage() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const favorites = useFavorites('ctf', user ? String(user.studentId) : null)
  const { query, category, tier, status, favorites: onlyFavorites, sort } = parseCtfFilters(params, Boolean(user))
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
  const visible = filterCtf(all, { query, category, tier, status, favorites: onlyFavorites, sort }, solved, favorites.ids)
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const page = Math.min(requestedPage, pageCount)
  const rows = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const hasFilters = Boolean(query || category || tier || status || onlyFavorites || sort !== 'number')
  const solvedTotal = all.filter((item) => solved.has(item.id)).length
  const score = all.reduce((sum, item) => sum + (solved.has(item.id) ? item.points : 0), 0)
  const showProgress = Boolean(user) && progress.isSuccess
  // "done/total" for members whose progress loaded, the plain total otherwise.
  const count = (match: (item: (typeof all)[number]) => boolean) => {
    const group = all.filter(match)
    return showProgress ? `${group.filter((item) => solved.has(item.id)).length}/${group.length}` : String(group.length)
  }
  const search = params.size ? `?${params}` : ''

  return <main className="study-page ex-page judge-catalog ctf-catalog">
    <div className="ex-container">
      <nav className="judge-catalog-back" aria-label="CTF 메뉴">
        <Link to="/study"><ArrowLeft size={16} aria-hidden="true" />스터디 자료</Link>
      </nav>
      <header className="judge-catalog-hero">
        <div>
          <PageHeading>CTF 문제실</PageHeading>
          <p>자료에서 플래그를 찾아 제출하세요.</p>
        </div>
        <div className="judge-catalog-tally" aria-live="polite">
          <span>등록 문제</span>
          <strong>{all.length.toLocaleString('ko-KR')}</strong>
        </div>
      </header>

      {showProgress && <section className="judge-achievements" aria-label="내 문제 풀이 기록">
        <div><strong>{solvedTotal}</strong><span>해결한 문제</span></div>
        <div><strong>{score}</strong><span>점수 합계</span></div>
        <progress value={solvedTotal} max={Math.max(all.length, 1)} aria-label="전체 해결 비율" />
      </section>}

      <section className="judge-catalog-list" aria-labelledby="ctf-list">
        <div className="judge-list-heading"><h2 id="ctf-list">전체 문제</h2></div>
        <div className="judge-catalog-filters" role="group" aria-label="CTF 문제 필터">
          <label className="judge-search">문제 검색<input type="search" value={query} onChange={(event) => change('q', event.target.value)} placeholder="제목 또는 주제" /></label>
          <label>분야<select value={category} onChange={(event) => change('category', event.target.value)}>
            <option value="">전체 분야 ({count(() => true)})</option>
            {Object.entries(CTF_CATEGORIES).map(([id, title]) => <option key={id} value={id}>{title} ({count((item) => item.category === id)})</option>)}
          </select></label>
          <label>티어<select value={tier} onChange={(event) => change('tier', event.target.value)}>
            <option value="">전체 티어</option>
            {CTF_TIER_FAMILIES.map(([id, title]) => <option key={id} value={id}>{title} ({count((item) => ctfTierFamily(item) === id)})</option>)}
          </select></label>
          {user ? <label>상태<select value={status} disabled={!progress.isSuccess} onChange={(event) => change('status', event.target.value)}><option value="">전체 상태</option><option value="unsolved">미해결</option><option value="solved">해결</option></select></label> : <span className="ctf-filter-gap" aria-hidden="true" />}
          <label>정렬<select value={sort} onChange={(event) => change('sort', event.target.value)}><option value="number">문제 번호순</option><option value="recommended">쉬운 순</option><option value="points">높은 점수순</option><option value="solved">해결자 많은 순</option></select></label>
          {favorites.enabled && <label className="judge-fav-filter"><input type="checkbox" checked={onlyFavorites} onChange={(event) => change('fav', event.target.checked ? '1' : '')} />즐겨찾기만 ({favorites.ids.length})</label>}
          {hasFilters && <button type="button" className="judge-filter-reset" onClick={() => setParams({}, { replace: true })}><RotateCcw size={14} aria-hidden="true" />초기화</button>}
        </div>
        {categoryGuide && <p className="judge-result-count">{categoryGuide.summary} {categoryGuide.lesson && <Link to={categoryGuide.lesson} className="underline">관련 강의</Link>}</p>}
        {challenges.isPending && <p role="status" className="ctf-state">문제를 불러오는 중…</p>}
        {challenges.isError && <p role="alert" className="ctf-state">문제를 불러오지 못했습니다. <button type="button" onClick={() => void challenges.refetch()}>다시 시도</button></p>}
        {user && progress.isError && <p role="alert" className="ctf-state">해결 기록을 불러오지 못했습니다. <button type="button" onClick={() => void progress.refetch()}>다시 시도</button></p>}
        {challenges.isSuccess && <p className="judge-result-count" role="status">{visible.length.toLocaleString('ko-KR')}개 문제</p>}
        {challenges.isSuccess && (rows.length > 0 ? <ul className="judge-table">
          <li className="judge-table-head" aria-hidden="true"><span>번호</span><span>문제</span><span>난이도</span><span>분야</span><span>상태</span></li>
          {rows.map((item) => {
            const done = solved.has(item.id)
            return <li key={item.id} className="judge-table-item">
              <Link to={ctfPath(item, search)} className="judge-table-row">
                <span className="judge-table-number">{item.number ?? '-'}</span>
                <strong>{item.title}<MemberLock /><small><span className="ctf-row-category">{CTF_CATEGORIES[item.category]} · </span>{item.summary}</small><small className="judge-table-metrics">{item.solvedCount}명 해결 · {item.points}점</small></strong>
                <JudgeTierBadge problem={{ level: 1, difficultyTier: item.tier ?? 0 }} />
                <span className="judge-table-languages">{CTF_CATEGORIES[item.category]}</span>
                <span className="judge-table-state" data-solved={done || undefined}>{done ? '해결' : user ? '미해결' : '-'}</span>
              </Link>
              {favorites.enabled && <FavoriteButton className="judge-row-star" active={favorites.has(item.id)} label={item.title} onToggle={() => favorites.toggle(item.id)} />}
            </li>
          })}
        </ul> : <div className="judge-empty"><p>{onlyFavorites ? '즐겨찾기한 문제가 없습니다. 목록의 별을 눌러 추가해 보세요.' : '조건에 맞는 문제가 없습니다. 필터를 바꿔 보세요.'}</p>{hasFilters && <button type="button" onClick={() => setParams({}, { replace: true })}>조건 초기화</button>}</div>)}
        <JudgePagination page={page} pageCount={pageCount} label="문제 목록 페이지" onPage={(next) => change('page', String(next))} />
      </section>
    </div>
  </main>
}
