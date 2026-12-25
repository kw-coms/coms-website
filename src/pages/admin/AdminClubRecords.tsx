import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ImageOff, Pencil, Plus, Trash2, Upload, X } from 'lucide-react'
import { showToast } from '../../components/common/Toast'
import { confirmDialog, promptDialog } from '../../components/common/ConfirmDialog'
import ErrorState from '../../components/common/ErrorState'
import RecordCard from '../../features/records/RecordCard'
import RecordForm from '../../features/records/RecordForm'
import {
  approveRecord,
  COHORTS_KEY,
  cohortCoverUrl,
  createRecord,
  deleteRecord,
  listCohorts,
  listManagedRecords,
  RECORDS_KEY,
  rejectRecord,
  removeCohortCover,
  removeRecordPhoto,
  updateCohort,
  updateRecord,
  uploadCohortCover,
  uploadRecordPhoto,
  type ClubRecord,
  type CohortCard,
  type RecordPayload,
  type RecordStatus,
} from '../../services/clubRecordApi'

const MANAGED_KEY = [...RECORDS_KEY, 'manage']
const STATUS_TABS: { value: RecordStatus | 'ALL'; label: string }[] = [
  { value: 'PENDING', label: '승인 대기' },
  { value: 'APPROVED', label: '공개' },
  { value: 'REJECTED', label: '반려' },
  { value: 'ALL', label: '전체' },
]
const action = 'apple-action-secondary inline-flex min-h-11 items-center justify-center gap-1.5 px-4 text-sm disabled:opacity-50'
const primary = 'apple-action-primary inline-flex min-h-11 items-center justify-center gap-1.5 px-4 text-sm disabled:opacity-50'

/** 수상·기수 운영: the records (create, edit, approve, reject, delete) and each 기수's summary, year and cover. */
export default function AdminClubRecords() {
  return (
    <div className="space-y-8">
      <RecordsPanel />
      <CohortsPanel />
    </div>
  )
}

function RecordsPanel() {
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: MANAGED_KEY, queryFn: listManagedRecords })
  const [status, setStatus] = useState<RecordStatus | 'ALL'>('PENDING')
  const [editing, setEditing] = useState<ClubRecord | 'new' | null>(null)
  // Set when the record was saved but its photo was not: the form then locks the fields and resends only the photo.
  const [photoRetry, setPhotoRetry] = useState<ClubRecord | null>(null)
  const photoOnly = photoRetry !== null && editing !== null && editing !== 'new' && editing.id === photoRetry.id
  const closeForm = () => { setEditing(null); setPhotoRetry(null) }
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: RECORDS_KEY })
    queryClient.invalidateQueries({ queryKey: COHORTS_KEY })
  }
  const fail = (error: unknown) => showToast({ message: (error as Error).message || '처리하지 못했습니다.', tone: 'error' })

  // A saved record whose photo failed to upload stays open for editing, so a retry sends only the photo.
  const save = useMutation({
    mutationFn: async ({ payload, photo }: { payload: RecordPayload; photo: File | null }) => {
      const existing = editing && editing !== 'new' ? editing : null
      const saved = photoOnly && photoRetry ? photoRetry : existing ? await updateRecord(existing.id, payload) : await createRecord(payload)
      try {
        if (photo) await uploadRecordPhoto(saved.id, photo)
      } catch (error) {
        return { saved, photoError: error as Error }
      }
      return { saved, photoError: null }
    },
    onSuccess: ({ saved, photoError }) => {
      refresh()
      if (photoError) {
        setEditing(saved)
        setPhotoRetry(saved)
        showToast({ message: `기록은 저장했지만 사진은 올리지 못했어요. ${photoError.message} 사진만 다시 골라 저장해 주세요.`, tone: 'error' })
        return
      }
      showToast({ message: '저장했어요.', tone: 'success' })
      closeForm()
    },
    onError: fail,
  })
  const review = useMutation({
    mutationFn: async ({ record, approve }: { record: ClubRecord; approve: boolean }) => {
      if (approve) return approveRecord(record.id)
      const reason = await promptDialog({ message: '반려 사유를 적어 주세요. 올린 사람에게 알림으로 전달돼요. (비워도 돼요)', placeholder: '예: 이미 올라온 기록이에요' })
      if (reason === null) return null
      return rejectRecord(record.id, reason)
    },
    onSuccess: (result) => result && refresh(),
    onError: fail,
  })
  const removePhoto = useMutation({ mutationFn: (record: ClubRecord) => removeRecordPhoto(record.id), onSuccess: refresh, onError: fail })
  const remove = async (record: ClubRecord) => {
    if (!(await confirmDialog({ message: `'${record.title}' 기록을 지울까요? 되돌릴 수 없어요.`, confirmText: '지우기', cancelText: '그대로 두기', tone: 'danger' }))) return
    try {
      await deleteRecord(record.id)
      refresh()
    } catch (error) {
      fail(error)
    }
  }

  const all = query.data ?? []
  const rows = status === 'ALL' ? all : all.filter((record) => record.status === status)
  const pending = all.filter((record) => record.status === 'PENDING').length

  return (
    <section className="space-y-3" aria-label="수상 기록 관리">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">수상 기록 <small className="text-sm font-normal text-[var(--app-muted)]">승인 대기 {pending}건</small></h2>
        <button type="button" onClick={() => setEditing('new')} className={primary}><Plus size={15} aria-hidden="true" /> 기록 추가</button>
      </div>
      {editing && (
        <div className="rounded-xl border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] p-4 sm:p-5">
          <RecordForm key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? undefined : editing}
            submitLabel={photoOnly ? '사진 다시 보내기' : editing === 'new' ? '추가하기' : '저장하기'} photoOnly={photoOnly}
            busy={save.isPending} onCancel={closeForm}
            onSubmit={(payload, photo) => save.mutate({ payload, photo })} />
        </div>
      )}
      <div className="record-filters" role="group" aria-label="상태">
        {STATUS_TABS.map((tab) => (
          <button key={tab.value} type="button" onClick={() => setStatus(tab.value)} aria-pressed={status === tab.value}
            className={`record-filter${status === tab.value ? ' is-active' : ''}`}>{tab.label}</button>
        ))}
      </div>
      {query.isLoading && <p role="status" className="text-sm text-[var(--app-muted)]">불러오는 중...</p>}
      {query.isError && <ErrorState message={(query.error as Error)?.message || '기록을 불러오지 못했습니다.'} onRetry={() => query.refetch()} />}
      {query.isSuccess && rows.length === 0 && <p className="py-6 text-center text-sm text-[var(--app-muted)]">이 상태의 기록이 없어요.</p>}
      <div className="record-list">
        {rows.map((record) => (
          <RecordCard key={record.id} record={record} showStatus>
            <div className="record-actions">
              {record.status === 'PENDING' && <button type="button" onClick={() => review.mutate({ record, approve: true })} disabled={review.isPending} className={action} aria-label={`${record.title} 승인`}><Check size={14} aria-hidden="true" /> 승인</button>}
              {record.status === 'PENDING' && <button type="button" onClick={() => review.mutate({ record, approve: false })} disabled={review.isPending} className={action} aria-label={`${record.title} 반려`}><X size={14} aria-hidden="true" /> 반려</button>}
              <button type="button" onClick={() => setEditing(record)} className={action} aria-label={`${record.title} 수정`}><Pencil size={14} aria-hidden="true" /> 수정</button>
              {record.hasPhoto && <button type="button" onClick={async () => { if (await confirmDialog({ message: `'${record.title}' 기록의 사진을 지울까요?`, confirmText: '지우기', tone: 'danger' })) removePhoto.mutate(record) }} className={action} aria-label={`${record.title} 사진 빼기`}><ImageOff size={14} aria-hidden="true" /> 사진 빼기</button>}
              <button type="button" onClick={() => remove(record)} className={action} aria-label={`${record.title} 삭제`}><Trash2 size={14} aria-hidden="true" /> 삭제</button>
            </div>
          </RecordCard>
        ))}
      </div>
    </section>
  )
}

function CohortsPanel() {
  const query = useQuery({ queryKey: COHORTS_KEY, queryFn: listCohorts })
  return (
    <section className="space-y-3" aria-label="기수 아카이브 관리">
      <h2 className="text-lg font-bold">기수 아카이브</h2>
      <p className="text-sm text-[var(--app-muted)]">숫자는 회원·프로젝트·소모임·수상에서 자동으로 세요. 한 줄 소개와 대표 사진을 쓰고, 연도를 정하면 그해의 행사와 사진첩도 함께 보여 줘요.</p>
      {query.isError && <ErrorState message="기수를 불러오지 못했습니다." onRetry={() => query.refetch()} />}
      {query.isSuccess && (query.data ?? []).length === 0 && <p className="py-6 text-center text-sm text-[var(--app-muted)]">회원에게 기수가 입력되면 여기에 나타나요.</p>}
      <div className="cohort-admin-list">
        {(query.data ?? []).map((card) => <CohortEditor key={card.generation} card={card} />)}
      </div>
    </section>
  )
}

function CohortEditor({ card }: { card: CohortCard }) {
  const queryClient = useQueryClient()
  const [summary, setSummary] = useState(card.summary ?? '')
  const [year, setYear] = useState(card.year ? String(card.year) : '')
  const file = useRef<HTMLInputElement>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: COHORTS_KEY })
  const fail = (error: unknown) => showToast({ message: (error as Error).message || '처리하지 못했습니다.', tone: 'error' })
  const save = useMutation({
    mutationFn: () => updateCohort(card.generation, { summary, year: year.trim() ? Number(year) : null }),
    onSuccess: () => { refresh(); showToast({ message: `${card.generation}기를 저장했어요.`, tone: 'success' }) },
    onError: fail,
  })
  const cover = useMutation({
    mutationFn: (picked: File | null) => (picked ? uploadCohortCover(card.generation, picked) : removeCohortCover(card.generation)),
    onSuccess: refresh,
    onError: fail,
  })
  return (
    <form className="cohort-admin" aria-label={`${card.generation}기`} onSubmit={(event) => { event.preventDefault(); save.mutate() }}>
      <div className="cohort-admin-cover">
        {card.hasCover ? <img src={cohortCoverUrl(card.generation, true, card.coverRev)} alt="" width={160} height={90} loading="lazy" /> : <span>{card.generation}기</span>}
      </div>
      <div className="cohort-admin-fields">
        <strong>{card.generation}기 <small>회원 {card.members} · 프로젝트 {card.projects} · 소모임 {card.studyGroups} · 수상 {card.awards}</small></strong>
        <label className="record-field">
          <span>한 줄 소개</span>
          <textarea value={summary} onChange={(event) => setSummary(event.target.value)} maxLength={500} rows={2} className="ui-field" />
        </label>
        <label className="record-field">
          <span>활동 연도 (선택)</span>
          <input type="number" value={year} onChange={(event) => setYear(event.target.value)} min={1990} max={2100} className="ui-field" placeholder="예: 2026" />
        </label>
        <div className="record-actions">
          <button type="submit" disabled={save.isPending} className={primary}>저장</button>
          <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => { const picked = event.target.files?.[0]; if (picked) cover.mutate(picked); event.target.value = '' }} />
          <button type="button" onClick={() => file.current?.click()} disabled={cover.isPending} className={action}><Upload size={14} aria-hidden="true" /> 대표 사진</button>
          {card.hasCover && <button type="button" onClick={async () => { if (await confirmDialog({ message: `${card.generation}기 대표 사진을 지울까요?`, confirmText: '지우기', tone: 'danger' })) cover.mutate(null) }} disabled={cover.isPending} className={action}><ImageOff size={14} aria-hidden="true" /> 사진 빼기</button>}
        </div>
      </div>
    </form>
  )
}
