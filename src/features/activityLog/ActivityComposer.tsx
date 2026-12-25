import { useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Paperclip, X } from 'lucide-react'
import { createClubActivity, deleteClubActivityFile, deleteClubActivityImage, updateClubActivity } from '../../services/clubActivityApi'
import { ALBUMS_KEY } from '../../services/albumApi'
import { CLUB_ACTIVITIES_QUERY_KEY } from '../../shared/homeUi'
import { RichTextComposer } from '../../shared/RichText'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { showToast } from '../../components/common/Toast'
import { fromGif, needsJpeg, preparePhotos, sortPhotos } from '../albums/photoFiles'
import { trackWrite } from '../../utils/pendingWrites'
import { useActivityAlbums } from '../albums/useActivityAlbums'
import { activityTemplates } from './activityTemplates'
import { selectedTerm, termForDate } from './activityTimelineForm'
import {
  activityPayload, datePatch, draftFor, draftProblem, pickCategory, sendAttachments, undecidedPatch,
  type ActivityCategoryOption, type ActivityDraft, type ActivityRecord,
} from './activityForm'
import './activity-form.css'
import { useLeaveGuard } from '../../hooks/useLeaveGuard'

// An iPhone turns its HEIC photos into JPEG itself, but only while HEIC is not asked for.
const PHOTO_ACCEPT = `image/jpeg,image/png,image/webp,image/gif${/iPhone|iPad|iPod/.test(navigator.userAgent) ? '' : ',image/heic,image/heif,.heic,.heif'}`

const STATUS_LABELS = { PLANNED: '예정', CONFIRMED: '확정', LIVE: '진행 중', DONE: '완료' }

const fileKey = (file: File, index: number) => `${file.name}-${file.size}-${file.lastModified}-${index}`

/** Drawn small: full-size copies of a few dozen phone photos are more than a phone can hold. */
function PhotoPreview({ file, onRemove }: { file: File; onRemove: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let live = true
    createImageBitmap(file, { resizeWidth: 320 }).then((bitmap) => {
      if (live && canvas.current) {
        canvas.current.width = bitmap.width
        canvas.current.height = bitmap.height
        canvas.current.getContext('2d')?.drawImage(bitmap, 0, 0)
      }
      bitmap.close()
    }).catch(() => { /* A file the browser cannot draw stays an empty tile with its name; the server says why it is refused. */ })
    return () => { live = false }
  }, [file])
  return (
    <li className="activity-form-photo">
      <canvas ref={canvas} role="img" aria-label={file.name} />
      <button type="button" onClick={onRemove} aria-label={`${file.name} 빼기`}><X size={14} aria-hidden="true" /></button>
    </li>
  )
}

/**
 * The one form for an activity: new, edited, or a planned one written up after the day.
 * The page keeps it mounted while hidden, so leaving for the list loses neither a draft nor an upload under way.
 */
export default function ActivityComposer({ item = null, records = [], categories, shown = true, prependActivity, mergeActivity, onDone, onFail, onCancel, onDrop }: {
  /** The activity to edit; none for a new one. */
  item?: ActivityRecord | null
  records?: ActivityRecord[]
  categories: ActivityCategoryOption[]
  shown?: boolean
  prependActivity: (created: ActivityRecord) => void
  mergeActivity: (updated: ActivityRecord) => void
  onDone: (message: string) => void
  /** Something did not go up. The form says so too, but nobody may be looking at it. */
  onFail?: (message: string) => void
  onCancel: () => void
  /** Hidden with nothing left to keep: the page may let go of it. */
  onDrop?: () => void
}) {
  const queryClient = useQueryClient()
  const albums = useActivityAlbums()
  // What a save writes to. A new post gets one the moment it exists, so saving again never makes a second.
  const [target, setTarget] = useState<ActivityRecord | null>(item)
  const [continuing, setContinuing] = useState(false)
  const [draft, setDraft] = useState<ActivityDraft>(() => draftFor(item))
  // What the server already has, to tell whether anything here would be lost.
  const [kept, setKept] = useState(draft)
  const [photos, setPhotos] = useState<File[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [notes, setNotes] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(0)
  const [preparing, setPreparing] = useState(false)
  const [finished, setFinished] = useState(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  // An upload under way goes on after leaving, so only text and photos not sent yet hold the page.
  const release = useLeaveGuard(!finished && !busy && (photos.length > 0 || files.length > 0 || JSON.stringify(draft) !== JSON.stringify(kept)),
    '올리지 않은 활동 글이나 사진이 있습니다. 떠나면 사라집니다.')

  const patch = (next: Partial<ActivityDraft>) => setDraft((prev) => ({ ...prev, ...next }))
  // The list is refreshed after attachments change, so what is already attached is read from there.
  const live = target ? records.find((record) => record.id === target.id) ?? target : null
  const oldImages = live?.imageInfos ?? []
  const oldFiles = live?.fileInfos ?? []
  const album = target ? albums?.get(target.id) : undefined
  const schedule = target?.kind === 'SCHEDULE'
  const planned = target || draft.title || draft.description ? [] : records.filter((record) =>
    record.kind === 'ACTIVITY' && (record.resolvedStatus === 'PLANNED' || record.resolvedStatus === 'CONFIRMED'))
  const category = pickCategory(draft, categories, target)
  const term = selectedTerm(draft)
  const termYear = Number(term.slice(0, 4)) || Number(termForDate('').slice(0, 4))
  const fileCount = files.length + oldFiles.length

  // A pinned status beats the date, so an entry that has one must show it: else "예정" stays after the day has passed.
  const statusPinned = !draft.dateUndecided && Boolean(item?.timelineStatus)
  const photoReach = schedule ? '' : album?.publicAlbum ? ' 사진첩이 공개라서 사진은 누구나 볼 수 있어요.'
    : target && !albums ? '' : ' 사진은 정회원만 볼 수 있어요.'

  const droppable = finished || (item !== null && !busy && !preparing && !error && photos.length === 0 && files.length === 0)
  useEffect(() => {
    if (!shown && droppable) onDrop?.()
  }, [shown, droppable, onDrop])

  const refresh = () => Promise.all([CLUB_ACTIVITIES_QUERY_KEY, ALBUMS_KEY].map((queryKey) =>
    queryClient.invalidateQueries({ queryKey }, { throwOnError: true }))).catch((err) => {
    showToast({ message: err.message || '활동 목록을 새로고침하지 못했습니다.', tone: 'error' })
  })

  const continueWith = async (record: ActivityRecord | null) => {
    const written = !record && JSON.stringify(draft) !== JSON.stringify(draftFor(target, true))
    if (written && !(await confirmDialog({ message: '지금까지 쓴 글을 지우고 새로 쓸까요? 고른 사진은 남아요.', tone: 'danger' }))) return
    setTarget(record)
    setContinuing(Boolean(record))
    const next = draftFor(record, Boolean(record))
    setDraft(next)
    setKept(next)
    setError('')
  }

  const addPhotos = async (list: FileList | null) => {
    const picked = Array.from(list ?? [])
    const add = ({ sendable, skipped }: ReturnType<typeof sortPhotos>) => {
      setPhotos((prev) => [...prev, ...sendable])
      setNotes(skipped)
    }
    if (!picked.some(needsJpeg)) return add(sortPhotos(picked))
    setPreparing(true)
    add(await preparePhotos(picked))
    setPreparing(false)
  }

  const removeAttached = async (name: string, remove: () => Promise<unknown>) => {
    if (!(await confirmDialog({ message: `'${name}' 첨부를 지울까요? 저장을 누르지 않아도 바로 지워져요.`, tone: 'danger' }))) return
    try {
      await remove()
      await refresh()
    } catch (err) {
      showToast({ message: (err as Error).message || '지우지 못했습니다.', tone: 'error' })
    }
  }

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault()
    if (busy || preparing) return
    const problem = draftProblem(draft)
    setError(problem)
    if (problem) return
    setBusy(true)
    setNotes([])
    setSent(0)
    let saved: ActivityRecord
    try {
      const payload = activityPayload(draft, categories, target)
      if (target) {
        saved = await updateClubActivity(target.id, payload)
        mergeActivity(saved)
      } else {
        saved = await createClubActivity(payload)
        prependActivity(saved)
      }
    } catch (err) {
      const message = (err as Error).message || '활동을 저장하지 못했습니다.'
      setError(message)
      setBusy(false)
      onFail?.(`'${draft.title.trim()}' 글을 저장하지 못했어요. ${message}`)
      return
    }
    setTarget(saved)
    setKept(draft)
    setContinuing(false)
    if (photos.length > 0 || files.length > 0) {
      const { problems, photosLeft, filesLeft } = await sendAttachments(saved.id, photos, files, setSent)
      setPhotos(photosLeft)
      setFiles(filesLeft)
      await refresh()
      if (problems.length > 0) {
        setNotes(problems)
        setError('글은 저장됐어요. 올리지 못한 첨부만 남겨 뒀으니 버튼을 다시 누르거나 첨부를 빼 주세요.')
        setBusy(false)
        // A new post still holds what failed; once the page is gone, only editing the activity can add it.
        const next = !item && mounted.current ? '"활동 올리기"를 다시 열면 남아 있어요.' : '그 활동을 고치기로 열어 다시 올려 주세요.'
        onFail?.(`'${draft.title.trim()}' 글은 저장됐지만 첨부 ${photosLeft.length + filesLeft.length}개를 올리지 못했어요. ${next}`)
        return
      }
    }
    setBusy(false)
    setFinished(true)
    release()
    onDone(item ? '활동을 고쳤어요.' : '활동을 올렸어요.')
  }

  const saveLabel = preparing ? '사진 준비 중...' : !busy ? (item ? '수정 저장' : '올리기') : sent < photos.length ? `사진 올리는 중 (${sent}/${photos.length})` : '저장 중...'

  // The whole save counts as a write: between its requests a reload after a deploy would drop the photos still waiting.
  return (
    <form onSubmit={(event) => trackWrite(submit(event))} noValidate className="activity-form" aria-label={item ? '활동 고치기' : '활동 올리기'}>
      <div className="activity-form-fields" inert={busy}>
      {planned.length > 0 && (
        <div className="activity-form-planned" role="group" aria-label="예정된 활동에 이어 쓰기">
          <span>예정해 둔 활동이면 골라 주세요.</span>
          {planned.map((record) => (
            <button key={record.id} type="button" onClick={() => continueWith(record)} className="apple-action-secondary min-h-11 px-4 text-sm">{record.title}</button>
          ))}
        </div>
      )}
      {continuing && (
        <div className="activity-form-planned">
          <span>예정된 활동에 이어 쓰고 있어요.</span>
          <button type="button" onClick={() => continueWith(null)} className="apple-action-secondary min-h-11 px-4 text-sm">새로 쓰기</button>
        </div>
      )}

      <label className="activity-form-field">
        <span>제목</span>
        <input value={draft.title} onChange={(event) => patch({ title: event.target.value })} maxLength={120} placeholder="예: 2학기 종강총회" />
      </label>

      <div className="activity-form-row">
        <label className="activity-form-field">
          <span>날짜</span>
          <input type="date" value={draft.eventDate} onChange={(event) => patch(datePatch(draft, event.target.value))} />
        </label>
        <label className="activity-form-check">
          <input type="checkbox" checked={draft.dateUndecided} onChange={(event) => patch(undecidedPatch(event.target.checked))} />
          아직 미정
        </label>
      </div>

      {!schedule && (
        <div className="activity-form-field">
          <span>사진</span>
          {oldImages.length > 0 && (
            <ul className="activity-form-photos" aria-label="전에 올린 사진">
              {oldImages.map((image) => (
                <li key={image.id} className="activity-form-photo">
                  <img src={image.url} alt={image.originalName || '활동 사진'} loading="lazy" decoding="async" />
                  <button type="button" aria-label={`${image.originalName || '사진'} 지우기`}
                    onClick={() => removeAttached(image.originalName || '사진', () => deleteClubActivityImage(live.id, image.id))}><X size={14} aria-hidden="true" /></button>
                </li>
              ))}
            </ul>
          )}
          {oldImages.length > 0 && <small>전에 올린 사진은 로그인한 회원이면 볼 수 있어요.</small>}
          {photos.length > 0 && (
            <ul className="activity-form-photos" aria-label="올릴 사진">
              {photos.map((file, index) => (
                <PhotoPreview key={fileKey(file, index)} file={file} onRemove={() => setPhotos((prev) => prev.filter((entry) => entry !== file))} />
              ))}
            </ul>
          )}
          <label className="activity-form-pick apple-action-secondary">
            <ImagePlus size={16} aria-hidden="true" />
            {photos.length > 0 ? '사진 더 고르기' : '사진 고르기'}
            <input type="file" aria-label="사진" accept={PHOTO_ACCEPT} multiple disabled={preparing} className="sr-only"
              onChange={(event) => { void addPhotos(event.target.files); event.target.value = '' }} />
          </label>
          <small>
            여러 장을 한 번에 고를 수 있어요. 맨 앞 사진이 대표 사진이 돼요.
            {photos.some((file) => fromGif.has(file)) && ' GIF는 움직이지 않는 사진 한 장으로 올라가요.'}
            {album && <> 사진첩에 {album.photoCount}장이 있어요. <Link to={`/albums/${album.id}`}>사진첩 보기</Link></>}
          </small>
        </div>
      )}

      <div className="activity-form-field">
        <span>내용</span>
        {schedule ? (
          <textarea aria-label="내용" rows={5} value={draft.description} onChange={(event) => patch({ description: event.target.value })} />
        ) : (
          <>
            {!draft.description && (
              <div className="activity-form-templates" role="group" aria-label="글쓰기 양식">
                {activityTemplates.map((template) => (
                  <button key={template.name} type="button" className="apple-action-secondary min-h-11 px-3 text-sm"
                    onClick={() => patch({ description: template.sections.map((section) => `<p><strong>${section}</strong></p><p><br></p>`).join('') })}>{template.name} 양식</button>
                ))}
              </div>
            )}
            <RichTextComposer value={draft.description} onChange={(description) => setDraft((prev) => ({ ...prev, description }))}
              editorLabel="내용" placeholder="무엇을 했는지 적어 주세요. 첫 문단이 활동 타임라인에 먼저 보여요." minHeight="12rem" />
          </>
        )}
      </div>

      <label className="activity-form-check activity-form-public">
        <input type="checkbox" role="switch" aria-label="방문자에게도 공개" checked={draft.showOnTimeline} onChange={(event) => patch({ showOnTimeline: event.target.checked })} />
        <span>
          <b>방문자에게도 공개</b>
          <small>{draft.showOnTimeline ? '제목·날짜·내용이 활동 타임라인에 공개돼요.' : '글은 로그인한 회원만 볼 수 있어요.'}{photoReach}</small>
        </span>
      </label>

      <details className="activity-form-more">
        <summary>자세히 <span>{categories.find((option) => option.key === category)?.name}{statusPinned && draft.timelineStatus && ` · 상태 ${STATUS_LABELS[draft.timelineStatus]}`}{fileCount > 0 && ` · 파일 ${fileCount}개`}</span></summary>
        <div className="activity-form-grid">
          <label className="activity-form-field">
            <span>분류</span>
            <select value={category} onChange={(event) => patch({ category: event.target.value })}>
              {categories.map((option) => <option key={option.key} value={option.key}>{option.name}</option>)}
            </select>
          </label>
          {(draft.dateUndecided || statusPinned) && (
            <label className="activity-form-field">
              <span>상태</span>
              <select value={draft.timelineStatus} onChange={(event) => patch({ timelineStatus: event.target.value })}>
                <option value="">{draft.dateUndecided ? '자동 (예정)' : '자동 (날짜에 맞춰)'}</option>
                {Object.entries(STATUS_LABELS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
              </select>
            </label>
          )}
          {draft.dateUndecided ? (
              <label className="activity-form-field">
                <span>학기</span>
                <select value={term} onChange={(event) => patch({ timelineTerm: event.target.value })}>
                  {[termYear - 1, termYear, termYear + 1].flatMap((year) => ['1학기', '여름방학', '2학기', '겨울방학'].map((season) => (
                    <option key={`${year} ${season}`}>{`${year} ${season}`}</option>
                  )))}
                </select>
              </label>
          ) : (
            <>
              <label className="activity-form-field">
                <span>종료일</span>
                <input type="date" value={draft.endDate} min={draft.eventDate || undefined} onChange={(event) => patch({ endDate: event.target.value })} />
              </label>
              <label className="activity-form-field">
                <span>시작 시각</span>
                <input type="time" value={draft.startTime} onChange={(event) => patch({ startTime: event.target.value })} />
              </label>
              <label className="activity-form-field">
                <span>종료 시각</span>
                <input type="time" value={draft.endTime} onChange={(event) => patch({ endTime: event.target.value })} />
              </label>
            </>
          )}
          <label className="activity-form-field">
            <span>날짜 표시 문구</span>
            <input value={draft.dateLabel} onChange={(event) => patch({ dateLabel: event.target.value })} maxLength={40} placeholder="예: 12월 중" />
          </label>
        </div>
        {!schedule && (
          <div className="activity-form-field">
            <span>파일 첨부</span>
            {fileCount > 0 && (
              <ul className="activity-form-files">
                {oldFiles.map((file) => (
                  <li key={file.id}>
                    <a href={file.url}>{file.originalName || '첨부파일'}</a>
                    <button type="button" aria-label={`${file.originalName || '첨부파일'} 지우기`}
                      onClick={() => removeAttached(file.originalName || '첨부파일', () => deleteClubActivityFile(live.id, file.id))}><X size={14} aria-hidden="true" /></button>
                  </li>
                ))}
                {files.map((file, index) => (
                  <li key={fileKey(file, index)}>
                    <span>{file.name}</span>
                    <button type="button" aria-label={`${file.name} 빼기`} onClick={() => setFiles((prev) => prev.filter((entry) => entry !== file))}><X size={14} aria-hidden="true" /></button>
                  </li>
                ))}
              </ul>
            )}
            <label className="activity-form-pick apple-action-secondary">
              <Paperclip size={16} aria-hidden="true" />
              파일 고르기
              <input type="file" aria-label="파일 첨부" multiple className="sr-only"
                onChange={(event) => { const picked = Array.from(event.target.files ?? []); setFiles((prev) => [...prev, ...picked]); event.target.value = '' }} />
            </label>
          </div>
        )}
      </details>
      </div>

      {(error || notes.length > 0) && (
        <div role="alert" className="activity-form-error">
          {error && <p>{error}</p>}
          {notes.length > 0 && <ul>{notes.map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}</ul>}
        </div>
      )}

      <div className="activity-form-actions">
        <button type="submit" disabled={busy || preparing} className="apple-action-primary min-h-11 px-6 text-sm disabled:opacity-50">{saveLabel}</button>
        <button type="button" disabled={busy} onClick={() => { if (target && !continuing) setFinished(true); onCancel() }} className="apple-action-secondary min-h-11 px-5 text-sm">취소</button>
      </div>
    </form>
  )
}
