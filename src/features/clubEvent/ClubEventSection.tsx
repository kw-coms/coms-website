import PageHeading from '../../components/PageHeading'
import { useEffect, useMemo, useState } from 'react'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Sparkles, Trophy } from 'lucide-react'
import {
  createClubEvent,
  deleteClubEvent,
  deleteClubEventEntry,
  getClubEvent,
  rsvpClubEvent,
  uploadClubEventEntry,
  voteClubEventEntry,
} from '../../services/clubEventApi'
import { normalizeRichTextForSubmit } from '../../shared/homeUi'
import ClubEventDetail from './ClubEventDetail'
import ClubEventForm from './ClubEventForm'
import ClubEventListCard from './ClubEventListCard'
import { CLUB_EVENT_RSVP_OPTIONS, EMPTY_CLUB_EVENT_ENTRY_FORM, sortClubEvents, toEventDateTime } from './clubEventUtils'
import { useClubEventEntryForm } from './useClubEventEntryForm'
import { useClubEvents } from './useClubEvents'
import { canManageContent } from '../../utils/roleAccess'
import { usePermissions } from '../../contexts/usePermissions'
import { josa } from '../../utils/josa'
import { useLeaveGuard } from '../../hooks/useLeaveGuard'

function ClubEventSection() {
  const navigate = useNavigate()
  const { user, authLoading, events, loading, loadError, prependEvent, mergeEvent, removeEvent, retry } = useClubEvents('이벤트를 불러오지 못했습니다.')
  const { permissions } = usePermissions()
  const { id: idParam } = useParams()
  const [writing, setWriting] = useState(false)
  const selectedEventId = idParam == null ? null : Number(idParam)
  const [selectedSnapshot, setSelectedSnapshot] = useState(null)
  const [detailFailure, setDetailFailure] = useState(null)
  const [retryTick, setRetryTick] = useState(0)
  const mode = selectedEventId != null ? 'detail' : writing ? 'write' : 'list'
  const [eventForm, setEventForm] = useState({ title: '', description: '', startsOn: '', endsOn: '' })
  const {
    entryForm,
    setEntryForm,
    entryFiles,
    setEntryFiles,
    entryDragActive,
    setEntryDragActive,
    resetEntryForm,
    entryFileSizeTotal,
    entryImageFiles,
    entryDocumentFiles,
    replaceEntryFileGroup,
    addEntryFiles,
    removeEntryFileAt,
    handleEntryDrop,
  } = useClubEventEntryForm()
  // What was written for one event is not for the next one.
  const [entryEventId, setEntryEventId] = useState(selectedEventId)
  if (!Object.is(entryEventId, selectedEventId)) { setEntryEventId(selectedEventId); resetEntryForm() }
  const release = useLeaveGuard(mode === 'detail' ? entryFiles.length > 0 || JSON.stringify(entryForm) !== JSON.stringify(EMPTY_CLUB_EVENT_ENTRY_FORM)
    : mode === 'write' && Object.values(eventForm).some(Boolean))
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [savingEvent, setSavingEvent] = useState(false)
  const [savingEntry, setSavingEntry] = useState(false)
  const [votingEntryId, setVotingEntryId] = useState(null)
  const [rsvpPending, setRsvpPending] = useState(null)
  const [deletingId, setDeletingId] = useState(null)

  const eventItems = useMemo(() => (user ? sortClubEvents(events || []) : []), [user, events])
  const selectedEvent = selectedEventId == null
    ? null
    : eventItems.find((item) => item.id === selectedEventId) || (selectedSnapshot?.id === selectedEventId ? selectedSnapshot : null)
  const validId = Number.isInteger(selectedEventId) && selectedEventId > 0
  const failedHere = detailFailure?.id === selectedEventId ? detailFailure : null
  const notFound = selectedEventId != null && (!validId || Boolean(failedHere?.notFound))
  const isLocked = !authLoading && !user
  const isAdmin = canManageContent(permissions)
  const visibleError = error || loadError

  const resetEventForm = () => {
    setEventForm({ title: '', description: '', startsOn: '', endsOn: '' })
  }

  const openEvent = (item) => {
    setSelectedSnapshot(item)
    setNotice('')
    navigate(`/activity-events/${item.id}`)
  }

  // The address decides which event is open, so reload, Back and shared links all land on it.
  useEffect(() => {
    if (selectedEventId == null || !user || !validId) return undefined
    let cancelled = false
    getClubEvent(selectedEventId)
      .then((detail) => {
        if (cancelled) return
        mergeEvent(detail)
        setSelectedSnapshot(detail)
      })
      .catch((err) => {
        if (cancelled) return
        setDetailFailure({ id: selectedEventId, notFound: err?.status === 404, message: err.message || '이벤트 상세를 불러오지 못했습니다.' })
      })
    return () => { cancelled = true }
    // mergeEvent only writes to the query cache; reloading on its identity would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEventId, user, retryTick])

  const submitEvent = async (event) => {
    event.preventDefault()
    if (!eventForm.title.trim() || !eventForm.startsOn || !eventForm.endsOn) return
    setSavingEvent(true)
    setNotice('')
    setError('')
    try {
      const created = await createClubEvent({
        title: eventForm.title.trim(),
        description: eventForm.description.trim(),
        startsAt: toEventDateTime(eventForm.startsOn),
        endsAt: toEventDateTime(eventForm.endsOn, true),
      })
      prependEvent(created)
      setSelectedSnapshot(created)
      setWriting(false)
      resetEventForm()
      release()
      navigate(`/activity-events/${created.id}`)
      setNotice('이벤트를 열었습니다.')
    } catch (err) {
      setError(err.message || '이벤트를 만들지 못했습니다.')
    } finally {
      setSavingEvent(false)
    }
  }

  // The change is saved by now: a failed reload must not read as a failed change.
  const reloadEvent = async (id, done) => {
    try {
      const detail = await getClubEvent(id)
      mergeEvent(detail)
      setSelectedSnapshot(detail)
      setNotice(done)
    } catch {
      setNotice(`${done} 화면을 새로 불러오지 못했으니 새로고침해 주세요.`)
    }
  }

  const submitEntry = async (event) => {
    event.preventDefault()
    if (!selectedEvent || !entryForm.title.trim() || entryFiles.length === 0) return
    const form = event.currentTarget
    setSavingEntry(true)
    setNotice('')
    setError('')
    try {
      await uploadClubEventEntry(selectedEvent.id, {
        title: entryForm.title.trim(),
        authorName: entryForm.authorName.trim(),
        description: normalizeRichTextForSubmit(entryForm.description),
        workType: entryForm.workType,
        summary: entryForm.summary.trim(),
        tags: entryForm.tags.trim(),
        externalUrl: entryForm.externalUrl.trim(),
        files: entryFiles,
      })
      resetEntryForm()
      form.reset()
      await reloadEvent(selectedEvent.id, '작품을 이벤트에 등록했습니다.')
    } catch (err) {
      setError(err.message || '회지 글을 등록하지 못했습니다.')
    } finally {
      setSavingEntry(false)
    }
  }

  const handleVote = async (entry) => {
    if (!selectedEvent || votingEntryId) return
    setVotingEntryId(entry.id)
    setNotice('')
    setError('')
    try {
      const updated = await voteClubEventEntry(selectedEvent.id, entry.id)
      mergeEvent(updated)
      setSelectedSnapshot(updated)
      setNotice(`${entry.title}에 투표했습니다.`)
    } catch (err) {
      setError(err.message || '투표하지 못했습니다.')
    } finally {
      setVotingEntryId(null)
    }
  }

  const handleRsvp = async (status) => {
    if (!selectedEvent || rsvpPending) return
    setRsvpPending(status)
    setNotice('')
    setError('')
    try {
      const updated = await rsvpClubEvent(selectedEvent.id, status)
      mergeEvent(updated)
      setSelectedSnapshot(updated)
      const label = CLUB_EVENT_RSVP_OPTIONS.find((option) => option.value === status)?.label || ''
      setNotice(`참석 여부를 '${label}'${josa(label, '으로', '로')} 표시했습니다.`)
    } catch (err) {
      setError(err.message || '참석 여부를 저장하지 못했습니다.')
    } finally {
      setRsvpPending(null)
    }
  }

  const handleDeleteEvent = async (item) => {
    if (!(await confirmDialog({ message: `${item.title} 이벤트를 삭제할까요?`, tone: 'danger' }))) return
    setDeletingId(`event-${item.id}`)
    setError('')
    try {
      await deleteClubEvent(item.id)
      removeEvent(item.id)
      if (selectedEventId === item.id) {
        setSelectedSnapshot(null)
        release()
        navigate('/activity-events')
      }
    } catch (err) {
      setError(err.message || '이벤트를 삭제하지 못했습니다.')
    } finally {
      setDeletingId(null)
    }
  }

  const handleDeleteEntry = async (entry) => {
    if (!selectedEvent || !(await confirmDialog({ message: `${entry.title} 작품을 삭제할까요?`, tone: 'danger' }))) return
    setDeletingId(`entry-${entry.id}`)
    setError('')
    try {
      await deleteClubEventEntry(selectedEvent.id, entry.id)
      await reloadEvent(selectedEvent.id, '작품을 삭제했습니다.')
    } catch (err) {
      setError(err.message || '작품을 삭제하지 못했습니다.')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <section id="activity-events" className="club-event-section page-section scroll-mt-24">
      <div className="page-column">
        <div className="apple-board-shell">
          {mode === 'list' && (
            <>
              <PageHeading action={isAdmin && !isLocked && (
                <button type="button" onClick={() => { setWriting(true); setError(''); setNotice('') }} className="apple-action-primary inline-flex min-h-11 items-center px-4 text-sm">
                  이벤트 열기
                </button>
              )}>회지·인기투표</PageHeading>
              {authLoading || loading ? (
                <div className="activity-empty-state m-4 sm:m-8">
                  <Sparkles size={22} aria-hidden="true" />
                  <div>
                    <h3>이벤트를 불러오는 중...</h3>
                    <p>회원 상태와 진행 중인 투표를 확인하고 있습니다.</p>
                  </div>
                </div>
              ) : isLocked ? (
                <div className="activity-empty-state activity-locked-state m-4 sm:m-8">
                  <Sparkles size={22} aria-hidden="true" />
                  <div>
                    <h3>로그인 하세요</h3>
                    <p>회원 로그인 후 이벤트를 볼 수 있습니다.</p>
                    <button type="button" onClick={() => navigate('/login')} className="apple-action-primary mt-3 inline-flex min-h-10 items-center justify-center px-4 py-2 text-sm">로그인</button>
                  </div>
                </div>
              ) : visibleError ? (
                <div className="activity-empty-state m-4 sm:m-8">
                  <Sparkles size={22} aria-hidden="true" />
                  <div>
                    <h3>이벤트를 불러오지 못했습니다.</h3>
                    <p>{visibleError}</p>
                    <button type="button" onClick={() => { setError(''); retry() }} className="apple-action-secondary mt-3 min-h-11 px-4 text-sm">다시 불러오기</button>
                  </div>
                </div>
              ) : eventItems.length > 0 ? (
                <div className="club-event-list">
                  {eventItems.map((item) => (
                    <ClubEventListCard
                      key={item.id}
                      item={item}
                      isAdmin={isAdmin}
                      deletingId={deletingId}
                      onOpen={openEvent}
                      onDelete={handleDeleteEvent}
                    />
                  ))}
                </div>
              ) : (
                <div className="activity-empty-state m-4 sm:m-8">
                  <Sparkles size={22} aria-hidden="true" />
                  <div>
                    <h3>열린 이벤트가 없습니다.</h3>
                    <p>관리자가 이벤트를 열면 이곳에 표시됩니다.</p>
                  </div>
                </div>
              )}
            </>
          )}
          {mode === 'write' && (
            <>
              <div className="apple-board-minibar px-4 py-3 sm:px-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-[var(--app-muted)]">
                    <span className="text-[var(--app-accent-text)]">Event</span>
                    <span className="size-1 rounded-full bg-[var(--app-subtle)]" />
                    <PageHeading className="text-xs font-semibold text-[var(--app-muted)]">이벤트 열기</PageHeading>
                  </div>
                  <button type="button" onClick={() => setWriting(false)} className="apple-action-secondary inline-flex w-full items-center justify-center gap-1 px-4 py-3 text-sm sm:w-auto sm:py-2">
                    <ArrowLeft size={14} />
                    목록
                  </button>
                </div>
              </div>
              <div className="p-4 sm:p-5">
                <ClubEventForm eventForm={eventForm} setEventForm={setEventForm} onSubmit={submitEvent} onCancel={() => setWriting(false)} saving={savingEvent} />
              </div>
            </>
          )}
          {mode === 'detail' && (
            <ClubEventDetail
              notFound={notFound}
              onRetry={() => { setDetailFailure(null); setRetryTick((tick) => tick + 1) }}
              selectedEvent={selectedEvent}
              notice={notice}
              error={error}
              detailError={failedHere && !failedHere.notFound ? failedHere.message : ''}
              rsvpPending={rsvpPending}
              onRsvp={handleRsvp}
              isAdmin={isAdmin}
              entryForm={entryForm}
              setEntryForm={setEntryForm}
              entryFiles={entryFiles}
              setEntryFiles={setEntryFiles}
              entryDragActive={entryDragActive}
              setEntryDragActive={setEntryDragActive}
              entryImageFiles={entryImageFiles}
              entryDocumentFiles={entryDocumentFiles}
              entryFileSizeTotal={entryFileSizeTotal}
              savingEntry={savingEntry}
              onSubmitEntry={submitEntry}
              addEntryFiles={addEntryFiles}
              removeEntryFileAt={removeEntryFileAt}
              replaceEntryFileGroup={replaceEntryFileGroup}
              handleEntryDrop={handleEntryDrop}
              votingEntryId={votingEntryId}
              onVote={handleVote}
              deletingId={deletingId}
              onDeleteEntry={handleDeleteEntry}
              onBack={() => navigate('/activity-events')}
            />
          )}
          {mode !== 'detail' && (notice || error) && <div className={`club-event-toast ${error ? 'club-event-toast-error' : ''}`}>{error || notice}</div>}
        </div>
      </div>
    </section>
  )
}

export default ClubEventSection
