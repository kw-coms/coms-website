import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocation, useSearchParams } from 'react-router-dom'
import PageHeading from '../components/PageHeading'
import ExternalOpportunityGatherings from '../features/opportunities/ExternalOpportunityGatherings'
import { OpportunityDates, OpportunitySourceLink, OpportunityStatusBadges } from '../features/opportunities/OpportunityDetails'
import {
  compareOpportunitiesSoon, matchesMode, matchesRegion, opportunityNextLabel, opportunityPhases, type OpportunityPhase,
} from '../features/opportunities/opportunityStatus'
import { useAuth } from '../contexts/useAuth'
import { listOpenOpportunityGatherings } from '../services/gatheringApi'
import {
  isOpportunityCategory,
  isOpportunityMode,
  isOpportunityRegion,
  listOpportunities,
  OPPORTUNITY_CATEGORIES,
  OPPORTUNITY_MODES,
  OPPORTUNITY_REGIONS,
  opportunityQuery,
  type OpportunityCategory,
} from '../services/opportunityApi'
import '../styles/site-pages.css'

const categoryChoices = Object.entries(OPPORTUNITY_CATEGORIES) as [OpportunityCategory, string][]
const phaseChoices: [OpportunityPhase, string][] = [
  ['upcoming', '시작 전'], ['ongoing', '진행 중'], ['ended', '종료'], ['unknown', '일정 미정'],
]

const select = 'mt-1 block min-h-11 w-full rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] px-3 text-base'
const badge = 'inline-flex items-center rounded-full border border-[var(--app-hairline)] px-2 py-0.5 text-xs font-semibold'

export default function ExternalOpportunities() {
  const [params, setParams] = useSearchParams()
  const { hash } = useLocation()
  const pendingParams = useRef(params)
  const rawCategory = params.get('category')
  const category = isOpportunityCategory(rawCategory) ? rawCategory : ''
  const rawPhase = params.get('phase')
  const phase = phaseChoices.some(([value]) => value === rawPhase) ? rawPhase as OpportunityPhase : ''
  const rawRegion = params.get('region')
  const region = isOpportunityRegion(rawRegion) ? rawRegion : ''
  const rawMode = params.get('mode')
  const mode = isOpportunityMode(rawMode) ? rawMode : ''
  const recruiting = params.get('recruiting') === '1'
  const query = params.get('q') ?? ''
  const sort = params.get('sort') === 'newest' ? 'newest' : 'soon'
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const changeFilter = (name: 'category' | 'phase' | 'region' | 'mode' | 'recruiting' | 'q' | 'sort', value: string) => {
    const next = new URLSearchParams(pendingParams.current)
    if (value) next.set(name, value)
    else next.delete(name)
    pendingParams.current = next
    setParams(next, { replace: true })
  }
  const list = useQuery({ queryKey: opportunityQuery, queryFn: listOpportunities, retry: 1 })
  useEffect(() => {
    if (list.isSuccess && /^#opportunity-\d+$/.test(hash)) {
      document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
    }
  }, [hash, list.isSuccess])
  // /api/gatherings/opportunities requires login (SecurityConfig anyRequest().authenticated()).
  const { user } = useAuth()
  const gatherings = useQuery({ queryKey: ['gatherings', 'opportunities'], queryFn: listOpenOpportunityGatherings, enabled: Boolean(user) })
  const openCounts = new Map<number, number>()
  for (const gathering of gatherings.data ?? []) {
    if (gathering.opportunityId != null) openCounts.set(gathering.opportunityId, (openCounts.get(gathering.opportunityId) ?? 0) + 1)
  }
  for (const item of list.data ?? []) {
    for (const source of item.relatedSources ?? []) {
      const linked = openCounts.get(source.id)
      if (linked) openCounts.set(item.id, (openCounts.get(item.id) ?? 0) + linked)
    }
  }
  const term = query.trim().toLocaleLowerCase('ko-KR')
  const visible = (list.data ?? [])
    .filter(item => !category || item.category === category)
    .filter(item => matchesRegion(item.region, region) && matchesMode(item.mode, mode))
    .filter(item => !user || !recruiting || openCounts.has(item.id))
    .filter(item => !phase || opportunityPhases(item, now).overall === phase)
    .filter(item => !term || [item.title, item.sourceName, ...(item.relatedSources ?? []).map(source => source.name)]
      .some(value => value.toLocaleLowerCase('ko-KR').includes(term)))
    .sort(sort === 'newest'
      ? (a, b) => (Date.parse(b.publishedAt ?? '') || 0) - (Date.parse(a.publishedAt ?? '') || 0) || b.id - a.id
      : (a, b) => compareOpportunitiesSoon(a, b, now))

  return <div className="site-page"><main className="site-page-inner">
    <div className="site-head">
      <div>
        <PageHeading>외부 일정</PageHeading>
        <p className="site-head-lead">공식 출처에서 확인한 해커톤, 코딩 대회, 교육·부트캠프, 보안·CTF, 세미나·컨퍼런스 일정을 모았습니다. 날짜와 시간은 한국 기준입니다.</p>
      </div>
    </div>
    <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="일정 종류">
      <button type="button" aria-pressed={!category} onClick={() => changeFilter('category', '')} className="apps-chip">전체</button>
      {categoryChoices.map(([value, label]) => <button key={value} type="button" aria-pressed={category === value}
        onClick={() => changeFilter('category', value)} className="apps-chip">{label}</button>)}
    </div>
    <div className="mt-4">
      <label className="block text-sm font-semibold">일정 검색
        <input type="search" value={query} onChange={event => changeFilter('q', event.target.value)}
          placeholder="제목 또는 주최 기관" className="mt-1 block min-h-11 w-full rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] px-3 text-base" />
      </label>
    </div>
    <div className="mt-3 grid grid-cols-2 items-end gap-3 sm:grid-cols-4">
      <label className="text-sm font-semibold">진행 상태
        <select value={phase} onChange={event => changeFilter('phase', event.target.value)} className={select}>
          <option value="">전체</option>{phaseChoices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="text-sm font-semibold">지역
        <select value={region} onChange={event => changeFilter('region', event.target.value)} className={select}>
          <option value="">전체</option>{Object.entries(OPPORTUNITY_REGIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="text-sm font-semibold">참가 방식
        <select value={mode} onChange={event => changeFilter('mode', event.target.value)} className={select}>
          <option value="">전체</option>{Object.entries(OPPORTUNITY_MODES).filter(([value]) => value !== 'HYBRID').map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="text-sm font-semibold">정렬
        <select value={sort} onChange={event => changeFilter('sort', event.target.value === 'newest' ? 'newest' : '')} className={select}>
          <option value="soon">진행·다가오는 일정순</option><option value="newest">최근 공개순</option>
        </select>
      </label>
    </div>
    {user && <div className="mt-3"><button type="button" aria-pressed={recruiting} onClick={() => changeFilter('recruiting', recruiting ? '' : '1')}
      className="apps-chip">함께 갈 사람 모집 중</button></div>}
    {list.isPending && <p role="status" className="mt-6">공개 일정을 불러오는 중…</p>}
    {list.isError && <p role="alert" className="mt-6">공개 일정을 불러오지 못했습니다. <button type="button" onClick={() => void list.refetch()} className="underline">다시 불러오기</button></p>}
    {list.isSuccess && visible.length === 0 && <p role="status" className="mt-6 rounded-xl bg-[var(--app-surface-soft)] p-5">{phase || term || region || mode || recruiting ? '조건에 맞는 공개 일정이 없습니다.' : '이 종류에 공개된 일정이 없습니다.'}</p>}
    {visible.length > 0 && <ul className="mt-8 grid list-none gap-3 p-0 sm:grid-cols-2">
        {visible.map(item => {
          const next = opportunityNextLabel(item, now)
          const open = openCounts.get(item.id) ?? 0
          return <li key={item.id} id={`opportunity-${item.id}`} className="flex min-w-0 flex-col rounded-xl border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] p-5">
          {item.relatedSources?.map(source => <span key={source.id} id={`opportunity-${source.id}`} aria-hidden="true" />)}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={badge}>{OPPORTUNITY_CATEGORIES[item.category]}</span>
            {item.region && <span className={badge}>{OPPORTUNITY_REGIONS[item.region]}</span>}
            {item.mode && <span className={badge}>{OPPORTUNITY_MODES[item.mode]}</span>}
            {user && open > 0 && <span className={badge + ' border-emerald-500/40 text-emerald-600'}>모집 중 {open}</span>}
            <span className="min-w-0 break-words text-xs text-[var(--app-muted)]">{item.sourceName}</span>
          </div>
          <h3 className="mt-2 break-words text-lg font-bold">{item.title}</h3>
          {next && <p className="mt-1 text-base font-bold text-[var(--app-accent-text)]">{next}</p>}
          <OpportunityStatusBadges dates={item} now={now} />
          <OpportunityDates dates={item} />
          <div className="mt-auto flex flex-wrap gap-2 pt-5">
            <OpportunitySourceLink url={item.sourceUrl} title={item.title} />
            {item.relatedSources?.filter(source => source.url !== item.sourceUrl).map(source =>
              <OpportunitySourceLink key={source.id} url={source.url} title={item.title} label={`${source.name} 공고`} />)}
          </div>
          <ExternalOpportunityGatherings opportunity={item} now={now} />
        </li>
        })}
      </ul>}
  </main></div>
}
