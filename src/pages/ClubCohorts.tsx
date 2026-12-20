import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Archive, ChevronLeft } from 'lucide-react'
import { useAuth } from '../contexts/useAuth'
import PageHeading from '../components/PageHeading'
import ErrorState from '../components/common/ErrorState'
import RecordCard from '../features/records/RecordCard'
import {
  COHORTS_KEY,
  audienceOf,
  cohortCoverUrl,
  getCohort,
  listCohorts,
  type CohortCard,
  type Highlight,
} from '../services/clubRecordApi'

/** 기수 아카이브: `/cohorts` has one card per 기수 with its numbers, `/cohorts/:generation` its highlights. */
export default function ClubCohorts() {
  const { generation } = useParams()
  return generation ? <CohortView generation={generation} /> : <CohortList />
}

function Head({ title, copy }: { title: string; copy: string }) {
  return (
    <div className="apple-board-hero px-5 py-6 sm:px-8 sm:py-8">
      <span className="coms-icon coms-board-icon" aria-hidden="true"><Archive size={22} strokeWidth={2} /></span>
      <PageHeading className="apple-display mt-2 break-words text-4xl sm:text-5xl">{title}</PageHeading>
      <p className="apple-copy mt-3 max-w-2xl break-words text-base sm:text-lg">{copy}</p>
    </div>
  )
}

/** Numbers that could not be worked out are left out, not shown as zero. */
function numbers(card: CohortCard) {
  const items: { label: string; value: number }[] = [
    { label: '합류한 회원', value: card.members },
    { label: '프로젝트', value: card.projects },
    { label: '소모임·스터디', value: card.studyGroups },
  ]
  if (card.events !== null) items.push({ label: '진행한 행사', value: card.events })
  items.push({ label: '수상', value: card.awards })
  return items
}

function Numbers({ card }: { card: CohortCard }) {
  return (
    <dl className="cohort-numbers">
      {numbers(card).map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
    </dl>
  )
}

function CohortList() {
  const { user } = useAuth()
  const query = useQuery({ queryKey: [...COHORTS_KEY, 'list', audienceOf(user)], queryFn: listCohorts })
  const cohorts = query.data ?? []
  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-4">
      <section className="apple-board-shell">
        <Head title="기수 아카이브" copy="기수마다 함께한 사람과 해낸 일을 숫자로 모았어요." />
        <div className="p-4 sm:p-6">
          {query.isLoading && <p role="status" className="py-10 text-center text-sm text-[var(--app-muted)]">기수를 불러오는 중...</p>}
          {query.isError && <ErrorState message={(query.error as Error)?.message || '기수를 불러오지 못했습니다.'} onRetry={() => query.refetch()} />}
          {query.isSuccess && cohorts.length === 0 && <p className="py-10 text-center text-sm text-[var(--app-muted)]">아직 보여 줄 기수가 없어요.</p>}
          {cohorts.length > 0 && (
            <ul className="cohort-grid" aria-label="기수 목록">
              {cohorts.map((card) => (
                <li key={card.generation}>
                  <Link to={`/cohorts/${encodeURIComponent(card.generation)}`} className="cohort-card" aria-labelledby={`cohort-title-${card.generation}`}>
                    <span className="cohort-cover">
                      {card.hasCover && <img src={cohortCoverUrl(card.generation, true, card.coverRev)} alt="" loading="lazy" decoding="async" width={480} height={240} />}
                      <span className="cohort-gen" id={`cohort-title-${card.generation}`}>{card.generation}<small>기</small></span>
                    </span>
                    <div className="cohort-body">
                      {card.year && <span className="cohort-year">{card.year}년</span>}
                      {card.summary && <span className="cohort-summary">{card.summary}</span>}
                      <Numbers card={card} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  )
}

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  if (count === 0) return null
  return (
    <section className="cohort-section" aria-label={title}>
      <h2>{title}<small>{count}</small></h2>
      {children}
    </section>
  )
}

function HighlightList({ items }: { items: Highlight[] }) {
  return (
    <ul className="cohort-highlights">
      {items.map((item) => (
        <li key={item.id}>
          <Link to={item.url}><strong>{item.title}</strong>{item.sub && <span>{item.sub}</span>}</Link>
        </li>
      ))}
    </ul>
  )
}

function CohortView({ generation }: { generation: string }) {
  const { user } = useAuth()
  const query = useQuery({ queryKey: [...COHORTS_KEY, 'detail', generation, audienceOf(user)], queryFn: () => getCohort(generation), retry: false })
  const detail = query.data
  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-4">
      <section className="apple-board-shell">
        <Head title={`${generation}기`} copy={detail?.card.summary || '이 기수가 함께한 일을 모았어요.'} />
        <div className="space-y-5 p-4 sm:p-6">
          <Link to="/cohorts" className="record-back"><ChevronLeft size={15} aria-hidden="true" /> 기수 목록</Link>
          {query.isLoading && <p role="status" className="py-10 text-center text-sm text-[var(--app-muted)]">불러오는 중...</p>}
          {query.isError && (Number((query.error as { status?: number } | null)?.status) === 404
            ? <ErrorState message="이 기수를 찾을 수 없어요." />
            : <ErrorState message="이 기수를 불러오지 못했어요." onRetry={() => query.refetch()} />)}
          {detail && (
            <>
              {detail.card.hasCover && (
                <img src={cohortCoverUrl(generation, false, detail.card.coverRev)} alt={`${generation}기 대표 사진`} className="cohort-hero-photo" width={960} height={400} decoding="async" />
              )}
              <Numbers card={detail.card} />
              {detail.card.year === null && (
                <p className="text-sm text-[var(--app-muted)]">운영진이 이 기수의 연도를 정하면 그해의 행사와 사진첩도 함께 보여 드려요.</p>
              )}
              <Section title="수상" count={detail.awards.length}>
                <div className="record-list">{detail.awards.map((record) => <RecordCard key={record.id} record={record} />)}</div>
              </Section>
              <Section title="프로젝트" count={detail.projects.length}><HighlightList items={detail.projects} /></Section>
              <Section title="행사" count={detail.events.length}><HighlightList items={detail.events} /></Section>
              <Section title="사진첩" count={detail.albums.length}><HighlightList items={detail.albums} /></Section>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
