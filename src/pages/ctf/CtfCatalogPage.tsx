import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import FavoriteButton from '../../components/FavoriteButton'
import { useFavorites } from '../../hooks/useFavorites'
import PageHeading from '../../components/PageHeading'
import { useAuth } from '../../contexts/useAuth'
import { getCtfProgress, listCtfChallenges } from '../../services/ctfApi'
import { JudgeTierBadge } from '../study/exercises/JudgeTierBadge'
import { CTF_CATEGORIES, CTF_CATEGORY_GUIDES } from './ctfLabels'
import { CTF_TIER_FAMILIES, ctfTierFamily, filterCtf, parseCtfFilters } from './ctfFilter'
import './ctf.css'

const PAGE_SIZE = 24

export default function CtfCatalogPage() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const favorites = useFavorites('ctf', user ? String(user.studentId) : null)
  const { query, category, tier, status, sort } = parseCtfFilters(params, Boolean(user))
  const categoryGuide = category ? CTF_CATEGORY_GUIDES[category] : null
  const shown = Number(params.get('shown'))
  const limit = Number.isSafeInteger(shown) && shown > PAGE_SIZE ? shown : PAGE_SIZE
  const change = (key: string, value: string) => setParams((current) => {
    const next = new URLSearchParams(current)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key !== 'shown') next.delete('shown')
    return next
  }, { replace: true })
  const challenges = useQuery({ queryKey: ['ctf', 'challenges'], queryFn: listCtfChallenges })
  const progress = useQuery({
    queryKey: ['ctf', 'progress', user?.studentId],
    queryFn: getCtfProgress,
    enabled: Boolean(user),
  })
  const solved = useMemo(() => new Set(progress.data?.solvedIds ?? []), [progress.data])
  const all = challenges.data ?? []
  const rows = filterCtf(all, { query, category, tier, status, sort }, solved, favorites.ids)
  const solvedTotal = all.filter((item) => solved.has(item.id)).length
  const score = all.reduce((sum, item) => sum + (solved.has(item.id) ? item.points : 0), 0)
  const stats = (match: (item: (typeof all)[number]) => boolean) => {
    const group = all.filter(match)
    return { total: group.length, done: group.filter((item) => solved.has(item.id)).length }
  }
  const catButton = (id: string, title: string, group: { total: number; done: number }) => <li key={id}>
    <button type="button" aria-pressed={category === id} className="ctf-cat" onClick={() => change('category', id)}>
      <span>{title}</span>
      <small>{user && progress.isSuccess ? `${group.done}/${group.total}` : group.total}</small>
    </button>
  </li>
  return <main className="ctf-page"><div className="ctf-shell">
    <Link to="/study" className="ctf-back">← 스터디 자료</Link>
    <header className="ctf-head">
      <div><PageHeading>CTF 문제실</PageHeading>
        <p className="ctf-intro">자료에서 플래그를 찾아 제출하세요.</p></div>
      {user && progress.isSuccess && <div className="ctf-progress"><strong>{solvedTotal}</strong><span>해결한 문제</span></div>}
    </header>
    <div className="ctf-layout">
      <aside className="ctf-side">
        {user && progress.isSuccess && <section className="ctf-side-card" aria-labelledby="ctf-side-progress">
          <h2 id="ctf-side-progress">내 진행</h2>
          <p className="ctf-side-big"><strong>{solvedTotal}</strong> / {all.length} 해결</p>
          <p className="ctf-side-sub">점수 합계 {score}점</p>
          <progress value={solvedTotal} max={Math.max(all.length, 1)} aria-label="전체 해결 비율" />
        </section>}
        <nav className="ctf-side-card ctf-cats" aria-label="카테고리 선택">
          <h2>카테고리</h2>
          <ul>
            {catButton('', '전체', { total: all.length, done: solvedTotal })}
            {Object.entries(CTF_CATEGORIES).map(([id, title]) => catButton(id, title, stats((item) => item.category === id)))}
          </ul>
        </nav>
        <section className="ctf-side-card ctf-diffs" aria-labelledby="ctf-side-diff">
          <h2 id="ctf-side-diff">티어별</h2>
          <ul>{CTF_TIER_FAMILIES.map(([id, title]) => {
            const group = stats((item) => ctfTierFamily(item) === id)
            return <li key={id}><span className="judge-tier" data-family={id}>{title}</span><small>{user && progress.isSuccess ? `${group.done}/${group.total}` : group.total}</small></li>
          })}</ul>
        </section>
      </aside>
      <div className="ctf-main">
        <div className="ctf-filters">
          <label className="ctf-search">문제 검색<input type="search" value={query} onChange={(event) => change('q', event.target.value)} placeholder="제목 또는 주제" /></label>
          <label className="ctf-cat-select">분야<select value={category} onChange={(event) => change('category', event.target.value)}><option value="">전체</option>{Object.entries(CTF_CATEGORIES).map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
          <label>티어<select value={tier} onChange={(event) => change('tier', event.target.value)}><option value="">전체</option>{CTF_TIER_FAMILIES.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
          {user && <label>상태<select value={status} disabled={!progress.isSuccess} onChange={(event) => change('status', event.target.value)}><option value="">전체</option><option value="unsolved">미해결</option><option value="solved">해결</option><option value="favorite">즐겨찾기</option></select></label>}
          <label>정렬<select value={sort} onChange={(event) => change('sort', event.target.value)}><option value="recommended">쉬운 순</option><option value="points">높은 점수순</option><option value="solved">해결자 많은 순</option></select></label>
        </div>
        {categoryGuide && <p className="ctf-count">{categoryGuide.summary} {categoryGuide.lesson && <Link to={categoryGuide.lesson} className="underline">관련 강의</Link>}</p>}
        {challenges.isPending && <p role="status" className="ctf-state">문제를 불러오는 중…</p>}
        {challenges.isError && <p role="alert" className="ctf-state">문제를 불러오지 못했습니다. <button type="button" onClick={() => void challenges.refetch()}>다시 시도</button></p>}
        {user && progress.isError && <p role="alert" className="ctf-state">해결 기록을 불러오지 못했습니다. <button type="button" onClick={() => void progress.refetch()}>다시 시도</button></p>}
        {challenges.isSuccess && <p role="status" className="ctf-count">{rows.length}개 문제 · {Math.min(rows.length, limit)}개 표시</p>}
        {challenges.isSuccess && rows.length === 0 && <p className="ctf-state">{status === 'favorite' ? '즐겨찾기한 문제가 없습니다. 카드의 별을 눌러 추가해 보세요.' : '조건에 맞는 문제가 없습니다. 필터를 바꿔 보세요.'}</p>}
        <ul className="ctf-list">{rows.slice(0, limit).map((item) => <li key={item.id} className="ctf-card">
          <div className="ctf-card-meta"><JudgeTierBadge problem={{ level: 1, difficultyTier: item.tier ?? 0 }} /><span>{CTF_CATEGORIES[item.category]}</span><span>{item.points}점</span></div>
          <h2><Link to={`/study/ctf/${encodeURIComponent(item.id)}${params.size ? `?${params}` : ''}`}>{item.title}</Link></h2>
          <p>{item.summary}</p>
          <div className="ctf-card-foot"><span>{solved.has(item.id) ? '✓ 해결' : user ? '도전 가능' : '문제 소개 보기'}</span><span>{item.solvedCount}명 해결</span><ArrowRight size={16} aria-hidden="true" /></div>
          {favorites.enabled && <FavoriteButton className="ctf-card-star" label={item.title} active={favorites.has(item.id)} onToggle={() => favorites.toggle(item.id)} />}
        </li>)}</ul>
        {rows.length > limit && <button type="button" className="ctf-more" onClick={() => change('shown', String(limit + PAGE_SIZE))}>문제 더 보기</button>}
      </div>
    </div>
  </div></main>
}
