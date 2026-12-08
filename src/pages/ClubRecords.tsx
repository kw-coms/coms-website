import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Search, Trophy } from 'lucide-react'
import PageHeading from '../components/PageHeading'
import ErrorState from '../components/common/ErrorState'
import { showToast } from '../components/common/Toast'
import { useAuth } from '../contexts/useAuth'
import { usePermissions } from '../contexts/usePermissions'
import { canManageContent } from '../utils/roleAccess'
import RecordCard from '../features/records/RecordCard'
import RecordForm from '../features/records/RecordForm'
import { MedalIcon } from '../features/records/RecordEmblem'
import {
  getRecordOverview,
  listMyRecords,
  RECORDS_KEY,
  audienceOf,
  RECORD_CATEGORIES,
  submitRecord,
  uploadRecordPhoto,
  type ClubRecord,
  type RecordCategory,
  type RecordPayload,
} from '../services/clubRecordApi'

/**
 * 수상·대회 기록: what the club has won, newest year first. Anyone can read it; a regular member can send
 * their own result, which the staff approve before it is shown here.
 */
export default function ClubRecords() {
  const { user } = useAuth()
  const { permissions } = usePermissions()
  const staff = Boolean(user) && canManageContent(permissions)
  const canSubmit = Boolean(user) && user?.role !== 'ASSOCIATE'
  const query = useQuery({ queryKey: [...RECORDS_KEY, 'overview', audienceOf(user)], queryFn: getRecordOverview })
  const mine = useQuery({ queryKey: [...RECORDS_KEY, 'mine'], queryFn: listMyRecords, enabled: canSubmit })
  const [category, setCategory] = useState<RecordCategory | 'ALL'>('ALL')
  const [search, setSearch] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const records = useMemo(() => query.data?.records ?? [], [query.data])
  const stats = query.data?.stats
  const needle = search.trim().toLowerCase()
  const years = useMemo(() => {
    const visible = records.filter((record) => (category === 'ALL' || record.category === category)
      && (!needle || [record.title, record.award, record.teamName ?? '', ...record.members.map((member) => member.name)].join(' ').toLowerCase().includes(needle)))
    const byYear = new Map<string, ClubRecord[]>()
    for (const record of visible) {
      const year = record.awardedOn.slice(0, 4)
      byYear.set(year, [...(byYear.get(year) ?? []), record])
    }
    return [...byYear.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  }, [records, category, needle])
  const waiting = (mine.data ?? []).filter((record) => record.status !== 'APPROVED')
  const filtered = category !== 'ALL' || needle !== ''

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-4">
      <section className="apple-board-shell">
        <div className="apple-board-hero px-5 py-6 sm:px-8 sm:py-8">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div className="min-w-0">
              <span className="coms-icon coms-board-icon" aria-hidden="true"><Trophy size={22} strokeWidth={2} /></span>
              <PageHeading className="apple-display mt-2 break-words text-4xl sm:text-5xl">수상 기록</PageHeading>
              <p className="apple-copy mt-3 max-w-2xl break-words text-base sm:text-lg">대회와 공모전에서 우리가 남긴 결과를 해마다 모았어요.</p>
            </div>
            <div className="flex flex-wrap gap-2 max-md:w-full">
              <Link to="/cohorts" className="apple-action-secondary inline-flex min-h-11 items-center justify-center px-5 text-sm max-md:flex-1">기수 아카이브</Link>
              {staff && <Link to="/admin?tab=club-records" className="apple-action-secondary inline-flex min-h-11 items-center justify-center px-5 text-sm max-md:flex-1">운영 화면</Link>}
              {canSubmit && (
                <button type="button" onClick={() => setSubmitting((open) => !open)} aria-expanded={submitting}
                  className="apple-action-primary inline-flex min-h-11 items-center justify-center gap-2 px-5 text-sm max-md:flex-1">
                  <Plus size={15} aria-hidden="true" /> 기록 올리기
                </button>
              )}
            </div>
          </div>
        </div>

        {submitting && (
          <div className="border-b border-[var(--app-hairline)] p-4 sm:p-6">
            <SubmitPanel onDone={() => setSubmitting(false)} />
          </div>
        )}

        <div className="grid gap-4 p-4 sm:p-6">
          {stats && (
            <dl className="record-stats" aria-label="수상 요약">
              <div><dt>전체 수상</dt><dd>{stats.total}<small>건</small></dd></div>
              <div><dt>올해</dt><dd>{stats.thisYear}<small>건</small></dd></div>
              <div className="record-stat-medals">
                <dt>메달</dt>
                <dd>
                  <span><MedalIcon medal="GOLD" size={18} />금 {stats.gold}</span>
                  <span><MedalIcon medal="SILVER" size={18} />은 {stats.silver}</span>
                  <span><MedalIcon medal="BRONZE" size={18} />동 {stats.bronze}</span>
                </dd>
              </div>
            </dl>
          )}

          {waiting.length > 0 && (
            <section className="record-mine" aria-label="내가 올린 기록">
              <h2>내가 올린 기록</h2>
              <div className="record-list">
                {waiting.map((record) => <RecordCard key={record.id} record={record} showStatus />)}
              </div>
            </section>
          )}

          <div className="record-toolbar">
            <div className="record-filters" role="group" aria-label="분류">
              {[{ value: 'ALL' as const, label: '전체' }, ...RECORD_CATEGORIES].map((item) => (
                <button key={item.value} type="button" onClick={() => setCategory(item.value)} aria-pressed={category === item.value}
                  className={`record-filter${category === item.value ? ' is-active' : ''}`}>{item.label}</button>
              ))}
            </div>
            <label className="record-search">
              <Search size={15} aria-hidden="true" />
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="대회, 팀, 이름 검색" aria-label="수상 기록 검색" />
            </label>
          </div>

          {query.isLoading && <p role="status" className="py-10 text-center text-sm text-[var(--app-muted)]">기록을 불러오는 중...</p>}
          {query.isError && <ErrorState message={(query.error as Error)?.message || '기록을 불러오지 못했습니다.'} onRetry={() => query.refetch()} />}
          {query.isSuccess && years.length === 0 && (
            <p className="py-10 text-center text-sm text-[var(--app-muted)]">
              {filtered ? '조건에 맞는 기록이 없어요.' : '아직 올라온 기록이 없어요.'}
            </p>
          )}
          {years.map(([year, rows]) => (
            <section key={year} aria-label={`${year}년`} className="record-year">
              <h2 className="record-year-title">{year}<small>{rows.length}건</small></h2>
              <div className="record-list">
                {rows.map((record) => <RecordCard key={record.id} record={record} />)}
              </div>
            </section>
          ))}
        </div>
      </section>
    </div>
  )
}

function SubmitPanel({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient()
  const saved = useRef<ClubRecord | null>(null)
  const [photoOnly, setPhotoOnly] = useState(false)
  const mutation = useMutation({
    mutationFn: async ({ payload, photo }: { payload: RecordPayload; photo: File | null }) => {
      // The record is saved once; after a failed photo only the photo is sent again.
      const created = saved.current ?? await submitRecord(payload)
      saved.current = created
      setPhotoOnly(true)
      if (photo) await uploadRecordPhoto(created.id, photo)
      return created
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: RECORDS_KEY })
      showToast({ message: '기록을 보냈어요. 운영진이 확인하면 공개돼요.', tone: 'success' })
      onDone()
    },
    onError: (error: Error) => {
      queryClient.invalidateQueries({ queryKey: RECORDS_KEY })
      showToast({ message: saved.current ? `기록은 보냈지만 사진은 올리지 못했어요. ${error.message} 사진만 다시 골라 보내 주세요.` : error.message || '기록을 올리지 못했습니다.', tone: 'error' })
    },
  })
  return (
    <>
      <p className="mb-3 text-sm text-[var(--app-muted)]">운영진이 확인한 뒤에 공개돼요. 승인되거나 반려되면 알림으로 알려 드려요.</p>
      <RecordForm submitLabel={photoOnly ? '사진 다시 보내기' : '승인 요청 보내기'} photoOnly={photoOnly} busy={mutation.isPending} onCancel={onDone}
        onSubmit={(payload, photo) => mutation.mutate({ payload, photo })} />
    </>
  )
}
