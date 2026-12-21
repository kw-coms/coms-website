import { Link } from 'react-router-dom'
import { activityTemplateOptions } from '../../features/activityLog/activityTemplates'
import { useEffect, useRef, useState } from 'react'
import {
  createClubActivity,
  deleteClubActivity,
  listClubActivities,
  listClubActivityCategories,
  uploadClubActivityFile,
  uploadClubActivityImages,
} from '../../services/clubActivityApi'
import { showToast } from '../../components/common/Toast'
import AdminActivityCategories from './AdminActivityCategories'
import AdminActivityRow from './AdminActivityRow'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import ErrorState from '../../components/common/ErrorState'
import { Skeleton, SkeletonGroup } from '../../components/common/Skeleton'
import { ActivityTimelineFields } from './ActivityTimelineFields'
import { eventDatePatch, selectedTerm } from './activityTimelineForm'

const ADMIN_INPUT_CLASS = 'w-full min-w-0 shape-cut-sm border border-[var(--app-hairline)] bg-white/70 px-3 py-2 text-sm text-[var(--theme-body-dark)] outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/50'

export default function AdminActivities() {
  const imageInputRef = useRef(null)
  const filesInputRef = useRef(null)
  const [items, setItems] = useState([])
  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState({
    kind: 'ACTIVITY',
    category: '',
    title: '',
    description: '',
    eventDate: '',
    endDate: '',
    startTime: '',
    endTime: '',
    dateUndecided: false,
    showOnTimeline: false,
    timelineStatus: '',
    timelineTerm: '',
    dateLabel: '',
    image: null,
    images: [],
    files: [],
  })

  const loadActivities = () => {
    setLoadError('')
    listClubActivities()
      .then((data) => setItems(Array.isArray(data) ? data : []))
      .catch((err) => setLoadError(err.message || '활동 기록을 불러오지 못했습니다.'))
      .finally(() => setLoading(false))
  }

  const loadCategories = () => {
    listClubActivityCategories()
      .then((data) => {
        const list = Array.isArray(data) ? data : []
        setCategories(list)
        setForm((prev) => (prev.category || list.length === 0 ? prev : { ...prev, category: list[0].key }))
      })
      .catch((err) => showToast({ message: err.message || '활동 분류를 불러오지 못했습니다.', tone: 'error' }))
  }

  useEffect(() => {
    let mounted = true
    Promise.all([listClubActivities(), listClubActivityCategories()])
      .then(([activityData, categoryData]) => {
        if (!mounted) return
        setItems(Array.isArray(activityData) ? activityData : [])
        const list = Array.isArray(categoryData) ? categoryData : []
        setCategories(list)
        setForm((prev) => (prev.category || list.length === 0 ? prev : { ...prev, category: list[0].key }))
      })
      .catch((err) => { if (mounted) setLoadError(err.message || '활동 기록을 불러오지 못했습니다.') })
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])

  const submit = async (event) => {
    event.preventDefault()
    if (!form.title.trim() || (!form.dateUndecided && !form.eventDate)) return
    // React nulls event.currentTarget once this handler yields at the first await.
    const formEl = event.currentTarget
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const created = await createClubActivity({
        kind: form.kind,
        category: form.category,
        title: form.title.trim(),
        description: form.description.trim(),
        eventDate: form.eventDate,
        endDate: form.endDate,
        startTime: form.startTime,
        endTime: form.endTime,
        dateUndecided: form.dateUndecided,
        showOnTimeline: form.showOnTimeline,
        timelineStatus: form.timelineStatus,
        timelineTerm: selectedTerm(form),
        dateLabel: form.dateLabel.trim(),
        image: form.image,
      })
      // The record exists from here on, so it is listed and the form cleared whatever happens
      // to the attachments. A failed upload used to read as a failed registration: the record
      // was not listed, the form stayed filled, and submitting it again created a duplicate.
      setItems((prev) => [created, ...prev])
      let attachmentError = ''
      if (form.images.length > 0 || form.files.length > 0) {
        try {
          if (form.kind === 'ACTIVITY' && form.images.length > 0) {
            await uploadClubActivityImages(created.id, form.images)
          }
          if (form.kind === 'ACTIVITY' && form.files.length > 0) {
            for (const file of form.files) {
              await uploadClubActivityFile(created.id, file)
            }
          }
        } catch (err) {
          attachmentError = err.message || '첨부를 올리지 못했습니다.'
        }
        // Re-fetch the list so the new media counts are reflected.
        const refreshed = await listClubActivities().catch((err) => {
          showToast({ message: err.message || '첨부 후 활동 목록을 새로고침하지 못했습니다.', tone: 'error' })
          return null
        })
        if (Array.isArray(refreshed)) setItems(refreshed)
      }
      if (attachmentError) {
        setError(`활동 기록은 등록됐지만 사진·파일 첨부를 마치지 못했습니다. (${attachmentError}) 아래 목록에서 '수정'을 눌러 다시 첨부해주세요.`)
      } else {
        setNotice('활동 기록을 등록했습니다.')
      }
      formEl.reset()
      if (imageInputRef.current) imageInputRef.current.value = ''
      if (filesInputRef.current) filesInputRef.current.value = ''
      setForm((prev) => ({ ...prev, title: '', description: '', eventDate: '', endDate: '', startTime: '', endTime: '', dateUndecided: false, showOnTimeline: false, timelineStatus: '', timelineTerm: '', dateLabel: '', image: null, images: [], files: [] }))
    } catch (err) {
      setError(err.message || '활동 기록 등록 중 오류가 발생했습니다.')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (item) => {
    if (!(await confirmDialog({ message: `${item.title} 기록을 삭제하시겠습니까?`, tone: 'danger' }))) return
    try {
      await deleteClubActivity(item.id)
      setItems((prev) => prev.filter((entry) => entry.id !== item.id))
    } catch (err) {
      showToast({ message: err.message || '활동 기록을 삭제하지 못했습니다.', tone: 'error' })
    }
  }

  const handleUpdated = (updated) => {
    setItems((prev) => prev.map((entry) => (entry.id === updated.id ? { ...entry, ...updated } : entry)))
  }

  const inputClass = ADMIN_INPUT_CLASS

  return (
    <div className="space-y-8">
      <AdminActivityCategories
        categories={categories}
        onChanged={() => { loadCategories(); loadActivities() }}
      />

      <form onSubmit={submit} className="rounded-lg border border-[var(--app-hairline)] bg-black/5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-[var(--theme-body-dark)]">활동 기록 등록</h2><Link to="/activity-log" className="text-sm font-semibold text-[var(--app-accent-text)] underline">사진과 서식을 쓰는 활동 글쓰기</Link></div>
        <p className="mt-1 text-xs leading-5 text-[var(--theme-body-muted)]">활동과 일정을 등록합니다. 타임라인에 표시하면 방문자에게 제목·내용·날짜가 공개됩니다.</p>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="grid gap-1 text-xs font-semibold text-[var(--theme-body-muted)]">
            활동 제목
            <input
              value={form.title}
              onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))}
              maxLength={120}
              className={inputClass}
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-[var(--theme-body-muted)]">
            활동 날짜
            <input
              type="date"
              value={form.eventDate}
              onChange={(event) => setForm((prev) => ({ ...prev, ...eventDatePatch(event.target.value, prev.timelineTerm) }))}
              disabled={form.dateUndecided}
              className={inputClass}
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-[var(--theme-body-muted)]">
            종료일 (선택)
            <input type="date" value={form.endDate} min={form.eventDate || undefined} disabled={form.dateUndecided} onChange={(event) => setForm((prev) => ({ ...prev, endDate: event.target.value }))} className={inputClass} />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-[var(--theme-body-muted)]">
            시작 시각 (선택)
            <input type="time" value={form.startTime} disabled={form.dateUndecided} onChange={(event) => setForm((prev) => ({ ...prev, startTime: event.target.value }))} className={inputClass} />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-[var(--theme-body-muted)]">
            종료 시각 (선택)
            <input type="time" value={form.endTime} disabled={form.dateUndecided} onChange={(event) => setForm((prev) => ({ ...prev, endTime: event.target.value }))} className={inputClass} />
          </label>
          <ActivityTimelineFields value={form} onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))} />
          <label className="grid gap-1 text-xs font-semibold text-[var(--theme-body-muted)]">
            활동 종류
            <select
              value={form.kind}
              onChange={(event) => {
                if (event.target.value === 'SCHEDULE') {
                  if (imageInputRef.current) imageInputRef.current.value = ''
                  if (filesInputRef.current) filesInputRef.current.value = ''
                }
                setForm((prev) => ({
                  ...prev,
                  kind: event.target.value,
                  image: event.target.value === 'SCHEDULE' ? null : prev.image,
                  images: event.target.value === 'SCHEDULE' ? [] : prev.images,
                  files: event.target.value === 'SCHEDULE' ? [] : prev.files,
                }))
              }}
              className={inputClass}
            >
              <option value="ACTIVITY">활동 기록</option>
              <option value="SCHEDULE">일정</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold text-[var(--theme-body-muted)]">
            활동 분류
            <select
              value={form.category}
              onChange={(event) => setForm((prev) => ({ ...prev, category: event.target.value }))}
              className={inputClass}
            >
              {categories.map((category) => (
                <option key={category.key} value={category.key}>{category.name}</option>
              ))}
            </select>
          </label>
          {!form.description.trim() && <div className="flex flex-wrap items-center gap-2 md:col-span-2" aria-label="활동 글쓰기 양식">
            <span className="text-sm font-semibold">양식으로 시작</span>
            {activityTemplateOptions(form.kind === 'SCHEDULE').map(template => <button key={template.name} type="button" className="apple-action-secondary min-h-10 px-3 text-sm" onClick={() => setForm(prev => ({ ...prev, description: template.sections.join('\n\n') + '\n' }))}>{template.name}</button>)}
          </div>}
          <label className="grid gap-1 text-xs font-semibold text-[var(--theme-body-muted)] md:col-span-2">
            활동 내용
            <textarea
              value={form.description}
              onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
              rows={4}
              className={inputClass}
            />
          </label>
          {form.kind === 'ACTIVITY' && (
            <>
              <label className="grid gap-1 text-xs font-semibold text-[var(--theme-body-muted)] md:col-span-2">
                활동 사진 (여러 장 선택 가능)
                <input
                  ref={imageInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/gif,image/webp"
                  onChange={(event) => setForm((prev) => ({ ...prev, images: Array.from(event.target.files || []) }))}
                  className="text-sm text-[var(--theme-body-dark)]"
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-[var(--theme-body-muted)] md:col-span-2">
                파일 첨부 (여러 개 선택 가능)
                <input
                  ref={filesInputRef}
                  type="file"
                  multiple
                  onChange={(event) => setForm((prev) => ({ ...prev, files: Array.from(event.target.files || []) }))}
                  className="text-sm text-[var(--theme-body-dark)]"
                />
              </label>
            </>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={saving || !form.title.trim() || (!form.dateUndecided && !form.eventDate) || (!!form.endDate && form.endDate < form.eventDate)}
            className="shape-cut-sm bg-[var(--theme-text)] px-4 py-2 text-sm font-semibold text-[var(--theme-bg)] disabled:opacity-50"
          >
            {saving ? '등록 중...' : '활동 등록'}
          </button>
          <button
            type="button"
            onClick={() => { setLoading(true); loadActivities() }}
            className="shape-cut-sm border border-[var(--app-hairline)] bg-white/60 px-4 py-2 text-sm font-semibold text-[var(--theme-body-dark)] transition hover:bg-white/80"
          >
            새로고침
          </button>
        </div>
        {notice && <p className="mt-2 text-xs font-semibold text-[var(--app-accent-text)]">{notice}</p>}
        {error && <p className="mt-2 text-xs font-semibold text-[var(--verdict-wrong)]">{error}</p>}
      </form>

      {/* 목록이 이미 있을 때 다시 불러오기가 실패하면, 보이는 목록이 예전 것임을 알린다. */}
      {loadError && items.length > 0 && <p role="alert" className="mt-2 text-xs font-semibold text-[var(--verdict-wrong)]">{loadError}</p>}

      {loading ? (
        <SkeletonGroup label="활동 기록을 불러오는 중">
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="shape-cut-sm flex items-center justify-between gap-3 border border-[var(--app-hairline)] bg-black/5 px-4 py-3">
                <div className="space-y-2">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-32" />
                </div>
                <Skeleton className="h-3 w-16" />
              </div>
            ))}
          </div>
        </SkeletonGroup>
      ) : loadError && items.length === 0 ? (
        <ErrorState title="활동 기록을 불러오지 못했습니다." message={loadError} onRetry={() => { setLoading(true); loadActivities() }} />
      ) : items.length === 0 ? (
        <p className="text-sm text-[var(--theme-body-muted)]">등록된 활동 기록이 없습니다.</p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <AdminActivityRow
              key={item.id}
              item={item}
              categories={categories}
              onDelete={handleDelete}
              onUpdated={handleUpdated}
            />
          ))}
        </div>
      )}
    </div>
  )
}
