import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import PageHeading from '../components/PageHeading'
import ErrorState from '../components/common/ErrorState'
import ExternalOpportunityGatherings from '../features/opportunities/ExternalOpportunityGatherings'
import { OpportunityDates, OpportunitySourceLink, OpportunityStatusBadges } from '../features/opportunities/OpportunityDetails'
import {
  compareOpportunitiesDeadline, compareOpportunitiesSoon, deadlineWithinWeek, isJoinableListItem,
  matchesMode, matchesRegion, opportunityPhases, sharesEventDate, type OpportunityApplyStatus,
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
import FilterToggle from '../components/FilterToggle'
import '../styles/site-pages.css'

const categoryChoices = Object.entries(OPPORTUNITY_CATEGORIES) as [OpportunityCategory, string][]
const phaseChoices: [OpportunityApplyStatus, string][] = [
  ['planned', '신청 예정'], ['open', '신청 중'], ['closed', '신청 마감 (행사 전)'],
  ['running', '행사 진행 중'], ['ended', '종료'], ['unknown', '신청 기간 미정'],
]

const select = 'mt-1 block min-h-11 w-full rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] px-3 text-base'
const badge = 'inline-flex items-center rounded-full border border-[var(--app-hairline)] px-2 py-0.5 text-xs font-semibold'
const publicationDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeZone: 'Asia/Seoul' })

export default function ExternalOpportunities() {
  const [params, setParams] = useSearchParams()
  const { hash } = useLocation()
  const pendingParams = useRef(params)
  const handledHash = useRef('')
  useEffect(() => { pendingParams.current = params }, [params])
  const rawCategory = params.get('category')
  const category = isOpportunityCategory(rawCategory) ? rawCategory : ''
  const rawPhase = params.get('phase')
  const phase = rawPhase === 'all' || phaseChoices.some(([value]) => value === rawPhase) ? rawPhase as OpportunityApplyStatus | 'all' : ''
  const rawRegion = params.get('region')
  const region = isOpportunityRegion(rawRegion) ? rawRegion : ''
  const rawMode = params.get('mode')
  const mode = isOpportunityMode(rawMode) ? rawMode : ''
  const recruiting = params.get('recruiting') === '1'
  const deadline = params.get('deadline') === 'week'
  const query = params.get('q') ?? ''
  const rawSort = params.get('sort')
  const sort = rawSort === 'newest' || rawSort === 'deadline' ? rawSort : 'soon'
  const [now, setNow] = useState(Date.now)
  const [dateComparison, setDateComparison] = useState<number | null>(null)
  const [condOpen, setCondOpen] = useState(false)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const changeFilter = (name: 'category' | 'phase' | 'region' | 'mode' | 'recruiting' | 'deadline' | 'q' | 'sort', value: string) => {
    const next = new URLSearchParams(pendingParams.current)
    if (value) next.set(name, value)
    else next.delete(name)
    pendingParams.current = next
    setParams(next, { replace: true })
  }
  const list = useQuery({ queryKey: opportunityQuery, queryFn: listOpportunities, retry: 1 })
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
  // Follow a linked item even when the default participation filter hides it.
  useEffect(() => {
    // Once per hash: later filter changes by the user must not be undone or re-scrolled.
    if (!list.isSuccess || !/^#opportunity-\d+$/.test(hash) || handledHash.current === hash) return
    // The recruiting filter can only be judged once the open gatherings are known.
    if (recruiting && user && gatherings.isPending) return
    const id = Number(hash.slice('#opportunity-'.length))
    const target = (list.data ?? []).find(item => item.id === id || item.relatedSources?.some(source => source.id === id))
    if (target) {
      const status = opportunityPhases(target, Date.now()).overall
      const next = new URLSearchParams(pendingParams.current)
      const hiddenByStatus = phase && phase !== 'all' ? phase !== status : !phase && !isJoinableListItem(target, Date.now())
      if (hiddenByStatus) next.set('phase', status)
      if (category && category !== target.category) next.delete('category')
      if (region && region !== target.region) next.delete('region')
      if (mode && !matchesMode(target.mode, mode)) next.delete('mode')
      if (recruiting && !(user && [target.id, ...(target.relatedSources ?? []).map(source => source.id)]
        .some(linkedId => openCounts.has(linkedId)))) next.delete('recruiting')
      if (query && ![target.title, target.sourceName, ...(target.relatedSources ?? []).map(source => source.name)]
        .some(value => value.toLocaleLowerCase('ko-KR').includes(query.trim().toLocaleLowerCase('ko-KR')))) next.delete('q')
      if (deadline && !deadlineWithinWeek(target, Date.now())) next.delete('deadline')
      if (next.toString() !== pendingParams.current.toString()) {
        pendingParams.current = next
        setParams(next, { replace: true })
        return
      }
    }
    handledHash.current = hash
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash, list.isSuccess, phase, params, gatherings.isPending])
  const term = query.trim().toLocaleLowerCase('ko-KR')
  const filtered = (list.data ?? [])
    .filter(item => !category || item.category === category)
    .filter(item => matchesRegion(item.region, region) && matchesMode(item.mode, mode))
    .filter(item => !user || !recruiting || openCounts.has(item.id))
    .filter(item => !term || [item.title, item.sourceName, ...(item.relatedSources ?? []).map(source => source.name)]
      .some(value => value.toLocaleLowerCase('ko-KR').includes(term)))
  const endedCount = phase ? 0 : filtered.filter(item => opportunityPhases(item, now).overall === 'ended').length
  const hiddenCount = phase ? 0 : filtered.filter(item => {
    const overall = opportunityPhases(item, now).overall
    return overall === 'closed' || overall === 'running'
  }).length
  const shown = filtered.filter(item => phase === 'all' || (phase
    ? opportunityPhases(item, now).overall === phase : isJoinableListItem(item, now)))
  const withinWeek = shown.filter(item => deadlineWithinWeek(item, now))
  const weekCount = withinWeek.length
  const visible = deadline ? withinWeek : shown
  if (sort === 'newest') visible.sort((a, b) =>
    (Date.parse(b.publishedAt ?? '') || 0) - (Date.parse(a.publishedAt ?? '') || 0) || b.id - a.id)
  else if (sort === 'deadline') visible.sort((a, b) => compareOpportunitiesDeadline(a, b, now))
  else visible.sort((a, b) => compareOpportunitiesSoon(a, b, now))

  return <div className="site-page"><main className="site-page-inner">
    <PageHeading note="시간은 한국 기준이에요. 신청 전에 공식 공고를 확인하세요.">외부 일정</PageHeading>
    <div className="page-chips gap-2" role="group" aria-label="일정 종류">
      <button type="button" aria-pressed={!category} onClick={() => changeFilter('category', '')} className="apps-chip">전체</button>
      {categoryChoices.map(([value, label]) => <button key={value} type="button" aria-pressed={category === value}
        onClick={() => changeFilter('category', value)} className="apps-chip">{label}</button>)}
    </div>
    <div id="opportunity-conditions" data-conds={condOpen ? 'open' : 'closed'}>
    <div className="mt-4 grid grid-cols-[minmax(0,1fr)_7.5rem_auto] items-end gap-3 md:grid-cols-[2fr_1fr_1fr]">
      <label className="text-sm font-semibold max-md:row-start-1">일정 검색
        <input type="search" value={query} onChange={event => changeFilter('q', event.target.value)}
          placeholder="제목 또는 수집 출처" className={select} />
      </label>
      <FilterToggle open={condOpen} onToggle={() => setCondOpen(!condOpen)} controls="opportunity-conditions"
        count={[phase, region, mode, deadline, recruiting].filter(Boolean).length} />
      <label className="page-cond text-sm font-semibold max-md:col-span-3">신청 상태
        <select value={phase} onChange={event => changeFilter('phase', event.target.value)} className={select}>
          <option value="">참가 가능</option><option value="all">전체</option>{phaseChoices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="text-sm font-semibold max-md:col-start-2 max-md:row-start-1">정렬
        <select value={sort} onChange={event => changeFilter('sort', event.target.value === 'soon' ? '' : event.target.value)} className={select}>
          <option value="soon">신청 마감·시작순</option><option value="deadline">신청 마감순</option><option value="newest">최근 공개순</option>
        </select>
      </label>
    </div>
    <details className="page-cond mt-2">
      <summary className="w-fit cursor-pointer py-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)]">
        추가 필터{region && ` · ${OPPORTUNITY_REGIONS[region]}`}{mode && ` · ${OPPORTUNITY_MODES[mode]}`}
      </summary>
      <div className="grid max-w-xl grid-cols-2 gap-3 pb-3">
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
      </div>
    </details>
    <div className="page-cond mt-3 flex flex-wrap gap-2">
      <button type="button" aria-pressed={deadline} onClick={() => changeFilter('deadline', deadline ? '' : 'week')}
        className="apps-chip" style={{ minHeight: 44 }}>7일 내 신청 마감{list.isSuccess && ` ${weekCount}건`}</button>
      {user && <button type="button" aria-pressed={recruiting} onClick={() => changeFilter('recruiting', recruiting ? '' : '1')}
        className="apps-chip">함께 갈 사람 모집 중</button>}
    </div>
    </div>
    {list.isPending && <p role="status" className="mt-6">공개 일정을 불러오는 중…</p>}
    {list.isError && <ErrorState className="mt-6" title="공개 일정을 불러오지 못했습니다." onRetry={() => void list.refetch()} />}
    {list.isSuccess && visible.length === 0 && <p role="status" className="ui-empty mt-6">{phase || term || region || mode || recruiting || deadline ? '조건에 맞는 공개 일정이 없습니다.' : category ? '이 종류에 참가 가능한 일정이 없습니다.' : '참가 가능한 외부 일정이 없어요.'}</p>}
    {visible.length > 0 && <ul className="mt-4 grid list-none gap-3 p-0 sm:grid-cols-2">
        {visible.map(item => {
          const open = openCounts.get(item.id) ?? 0
          const publishedTime = Date.parse(item.publishedAt ?? '')
          const comparing = dateComparison === item.id
          const sameDate = comparing ? (list.data ?? []).filter(other => other.id !== item.id && sharesEventDate(item, other)) : []
          return <li key={item.id} id={`opportunity-${item.id}`} className="flex min-w-0 flex-col rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] p-5">
          {item.relatedSources?.map(source => <span key={source.id} id={`opportunity-${source.id}`} aria-hidden="true" />)}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={badge}>{OPPORTUNITY_CATEGORIES[item.category]}</span>
            {item.region && <span className={badge}>{OPPORTUNITY_REGIONS[item.region]}</span>}
            {item.mode && <span className={badge}>{OPPORTUNITY_MODES[item.mode]}</span>}
            {user && open > 0 && <span className={badge + ' border-emerald-500/40 text-emerald-600'}>모집 중 {open}</span>}
            <span className="min-w-0 break-words text-xs text-[var(--app-muted)]">{item.sourceName}</span>
          </div>
          <h3 className="mt-2 break-words text-lg font-bold">{item.title}</h3>
          {sort === 'newest' && <p className="mt-1 text-xs text-[var(--app-muted)]">
            {Number.isFinite(publishedTime) ? `사이트 공개 ${publicationDate.format(publishedTime)}` : '사이트 공개일 미상'}
          </p>}
          <OpportunityStatusBadges dates={item} now={now} />
          <OpportunityDates dates={item} />
          <div className="mt-auto flex flex-wrap gap-2 pt-5">
            <OpportunitySourceLink url={item.sourceUrl} title={item.title} />
            {item.relatedSources?.filter(source => source.url !== item.sourceUrl).map(source =>
              <OpportunitySourceLink key={source.id} url={source.url} title={item.title} label={`${source.name} 공고`} />)}
            {item.eventStart && <button type="button" className="apps-chip min-h-11" aria-label={`${item.title} 같은 날짜 비교`}
              aria-expanded={comparing} onClick={() => setDateComparison(comparing ? null : item.id)}>같은 날짜 비교</button>}
          </div>
          {comparing && <div className="mt-2 rounded-lg border border-[var(--app-hairline)] p-3 text-sm">
            {sameDate.length === 0 ? <p>확인된 행사일이 같은 다른 일정이 없어요.</p> : <>
              <p>행사일이 같은 일정 {sameDate.length}건</p>
              <ul className="mt-1 space-y-1 pl-4">
                {sameDate.map(other => <li key={other.id}>
                  <Link className="break-words underline" to={`/opportunities#opportunity-${other.id}`} onClick={() => setDateComparison(null)}>{other.title}</Link>
                </li>)}
              </ul>
            </>}
          </div>}
          <ExternalOpportunityGatherings opportunity={item} now={now} />
        </li>
        })}
      </ul>}
    {list.isSuccess && hiddenCount > 0 && <p className="mt-4 flex flex-wrap items-center gap-x-3 text-sm">
      <span>신청이 끝났거나 이미 시작한 일정 {hiddenCount}개는 숨겼어요</span>
      <button type="button" className="min-h-11 cursor-pointer font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)]"
        onClick={() => changeFilter('phase', 'all')}>모두 보기</button>
    </p>}
    {list.isSuccess && endedCount > 0 && <p className="mt-4">
      <button type="button" className="min-h-11 cursor-pointer text-sm font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)]"
        onClick={() => changeFilter('phase', 'ended')}>종료된 일정 {endedCount}개 보기</button>
    </p>}
  </main></div>
}
