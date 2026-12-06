import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import PageHeading from '../../components/PageHeading'
import { useAuth } from '../../contexts/useAuth'
import { getCtfProgress, listCtfChallenges, type CtfCategory, type CtfDifficulty } from '../../services/ctfApi'
import { CTF_CATEGORIES, CTF_CATEGORY_GUIDES, CTF_DIFFICULTIES } from './ctfLabels'
import './ctf.css'

type Status = '' | 'solved' | 'unsolved'
type Sort = 'recommended' | 'points' | 'solved'
const PAGE_SIZE = 16

export default function CtfCatalogPage() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const category = Object.hasOwn(CTF_CATEGORIES, params.get('category') ?? '') ? params.get('category') as CtfCategory : ''
  const categoryGuide = category ? CTF_CATEGORY_GUIDES[category] : null
  const difficulty = Object.hasOwn(CTF_DIFFICULTIES, params.get('difficulty') ?? '') ? params.get('difficulty') as CtfDifficulty : ''
  const status = user && ['solved', 'unsolved'].includes(params.get('status') ?? '') ? params.get('status') as Status : ''
  const sort = ['points', 'solved'].includes(params.get('sort') ?? '') ? params.get('sort') as Sort : 'recommended'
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
  const term = query.trim().toLocaleLowerCase('ko-KR')
  const rows = (challenges.data ?? []).filter((item) =>
    (!category || item.category === category) &&
    (!difficulty || item.difficulty === difficulty) &&
    (!status || solved.has(item.id) === (status === 'solved')) &&
    (!term || `${item.title} ${item.summary} ${CTF_CATEGORIES[item.category]}`.toLocaleLowerCase('ko-KR').includes(term)),
  ).sort((a, b) => {
    if (sort === 'points') return b.points - a.points || a.id.localeCompare(b.id)
    if (sort === 'solved') return b.solvedCount - a.solvedCount || a.id.localeCompare(b.id)
    return a.points - b.points || a.id.localeCompare(b.id)
  })
  return <main className="ctf-page"><div className="ctf-shell">
    <Link to="/study" className="ctf-back">← 스터디 자료</Link>
    <header className="ctf-head">
      <div><PageHeading>CTF 문제실</PageHeading>
        <p className="ctf-intro">자료에서 플래그를 찾아 제출하세요.</p></div>
      {user && progress.isSuccess && <div className="ctf-progress"><strong>{solved.size}</strong><span>해결한 문제</span></div>}
    </header>
    <div className="ctf-filters">
      <label className="ctf-search">문제 검색<input type="search" value={query} onChange={(event) => change('q', event.target.value)} placeholder="제목 또는 주제" /></label>
      <label>분야<select value={category} onChange={(event) => change('category', event.target.value)}><option value="">전체</option>{Object.entries(CTF_CATEGORIES).map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
      <label>난이도<select value={difficulty} onChange={(event) => change('difficulty', event.target.value)}><option value="">전체</option>{Object.entries(CTF_DIFFICULTIES).map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
      {user && <label>상태<select value={status} disabled={!progress.isSuccess} onChange={(event) => change('status', event.target.value)}><option value="">전체</option><option value="unsolved">미해결</option><option value="solved">해결</option></select></label>}
      <label>정렬<select value={sort} onChange={(event) => change('sort', event.target.value)}><option value="recommended">입문부터</option><option value="points">높은 점수순</option><option value="solved">해결자 많은 순</option></select></label>
    </div>
    {categoryGuide && <p className="ctf-count">{categoryGuide.summary} <Link to={`/study/security#${categoryGuide.chapter}`} className="underline">관련 강의</Link></p>}
    {challenges.isPending && <p role="status" className="ctf-state">문제를 불러오는 중…</p>}
    {challenges.isError && <p role="alert" className="ctf-state">문제를 불러오지 못했습니다. <button type="button" onClick={() => void challenges.refetch()}>다시 시도</button></p>}
    {user && progress.isError && <p role="alert" className="ctf-state">해결 기록을 불러오지 못했습니다. <button type="button" onClick={() => void progress.refetch()}>다시 시도</button></p>}
    {challenges.isSuccess && <p role="status" className="ctf-count">{rows.length}개 문제 · {Math.min(rows.length, limit)}개 표시</p>}
    {challenges.isSuccess && rows.length === 0 && <p className="ctf-state">조건에 맞는 문제가 없습니다. 필터를 바꿔 보세요.</p>}
    <ul className="ctf-list">{rows.slice(0, limit).map((item) => <li key={item.id} className="ctf-card">
      <div className="ctf-card-meta"><span>{CTF_CATEGORIES[item.category]}</span><span>{CTF_DIFFICULTIES[item.difficulty]}</span><span>{item.points}점</span></div>
      <h2><Link to={`/study/ctf/${encodeURIComponent(item.id)}${params.size ? `?${params}` : ''}`}>{item.title}</Link></h2>
      <p>{item.summary}</p>
      <div className="ctf-card-foot"><span>{solved.has(item.id) ? '✓ 해결' : user ? '도전 가능' : '문제 소개 보기'}</span><span>{item.solvedCount}명 해결</span><ArrowRight size={16} aria-hidden="true" /></div>
    </li>)}</ul>
    {rows.length > limit && <button type="button" className="ctf-more" onClick={() => change('shown', String(limit + PAGE_SIZE))}>문제 더 보기</button>}
  </div></main>
}
