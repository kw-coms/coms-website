import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { listGroupRoomBookings, type RoomBooking, type RoomBookingStatus } from '../../../services/bookingApi'
import ErrorState from '../../../components/common/ErrorState'
import { useAuth } from '../../../contexts/useAuth'
import {
  confirmGroupPoll, createGroupPoll, listGroupEvents, listGroupPolls, type GroupEvent, type GroupPoll, type GroupView,
} from '../../../services/studyGroupApi'

// The schedule belongs to the leader and APPROVED members who are still full members; officers outside the group get nothing.
const canRead = (group: GroupView, role?: string) => role !== 'ASSOCIATE' && group.myMembership?.status === 'APPROVED'
const isLeader = (group: GroupView, studentId?: string) => Boolean(studentId) && studentId === group.leaderStudentId
const lostAccess = (cause: unknown) => [403, 404].includes((cause as { status?: number } | null)?.status ?? 0)

const hm = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
const halfHours = Array.from({ length: 49 }, (_, index) => index * 30)
const errorText = (cause: unknown) => cause instanceof Error ? cause.message : '요청을 처리하지 못했습니다.'
const when = (iso: string) => `${iso.slice(5, 7)}월 ${iso.slice(8, 10)}일 ${iso.slice(11, 16)}`

function useEvents(group: GroupView) {
  const { user } = useAuth()
  return useQuery({ queryKey: ['study', group.id, user?.studentId, 'events'], queryFn: () => listGroupEvents(group.id), enabled: canRead(group, user?.role), retry: false })
}

export function NextMeeting({ group }: { group: GroupView }) {
  const { user } = useAuth()
  const events = useEvents(group)
  // Cached text is shown only while the member is still eligible and the server has not refused the last read.
  const next = canRead(group, user?.role) && !(events.isError && lostAccess(events.error)) ? events.data?.[0] : undefined
  if (!next) return null
  return <section className="study-group-panel group-room-next" aria-label="다음 모임">
    <span className="study-group-state">다음 모임</span>
    <strong>{next.title}</strong>
    <p>{when(next.startsAt)}{next.place ? ` · ${next.place}` : ''}{group.onlineUrl ? ' · 온라인 가능' : ''}</p>
  </section>
}

function ConfirmForm({ group, poll, onDone }: { group: GroupView; poll: GroupPoll; onDone: () => void }) {
  const [date, setDate] = useState(poll.dates[0])
  const slots = Array.from({ length: Math.max(0, (poll.endMinute - poll.startMinute) / poll.slotMinutes) }, (_, index) => poll.startMinute + index * poll.slotMinutes)
  const [minute, setMinute] = useState(slots[0] ?? poll.startMinute)
  const [place, setPlace] = useState('')
  const [error, setError] = useState('')
  const confirm = useMutation({
    mutationFn: () => confirmGroupPoll(group.id, poll.id, { date, startMinute: minute, place: place.trim() || undefined }),
    onSuccess: onDone,
    onError: cause => setError(errorText(cause)),
  })
  return <form className="study-group-inline" onSubmit={event => { event.preventDefault(); confirm.mutate() }}>
    <label>확정 날짜 <select value={date} onChange={event => setDate(event.target.value)}>{poll.dates.map(item => <option key={item}>{item}</option>)}</select></label>
    <label>시작 시각 <select value={minute} onChange={event => setMinute(Number(event.target.value))}>{slots.map(item => <option key={item} value={item}>{hm(item)}</option>)}</select></label>
    <label>장소 <input value={place} maxLength={200} placeholder={group.place ?? '모임 장소'} onChange={event => setPlace(event.target.value)} /></label>
    <button className="apple-action-primary" disabled={confirm.isPending}>이 시간으로 확정</button>
    {error && <p role="alert" className="ui-error">{error}</p>}
  </form>
}

function PollForm({ group, onDone }: { group: GroupView; onDone: () => void }) {
  const [title, setTitle] = useState('')
  const [dates, setDates] = useState<string[]>([])
  const [pick, setPick] = useState('')
  const [start, setStart] = useState(18 * 60)
  const [end, setEnd] = useState(21 * 60)
  const [error, setError] = useState('')
  const create = useMutation({
    mutationFn: () => createGroupPoll(group.id, { title, description: '', dates: [...dates].sort(), startMinute: start, endMinute: end }),
    onSuccess: () => { setTitle(''); setDates([]); setError(''); onDone() },
    onError: cause => setError(errorText(cause)),
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (dates.length === 0) { setError('후보 날짜를 하나 이상 추가해 주세요.'); return }
    if (start >= end) { setError('끝나는 시각이 시작보다 늦어야 합니다.'); return }
    create.mutate()
  }
  return <form className="study-group-form" onSubmit={submit}>
    <h2>날짜 투표 만들기</h2>
    <label>제목 <input required maxLength={100} value={title} onChange={event => setTitle(event.target.value)} placeholder="예: 다음 모임 언제 할까요" /></label>
    <div className="study-group-inline">
      <label>후보 날짜 <input type="date" value={pick} onChange={event => setPick(event.target.value)} /></label>
      <button type="button" className="apple-action-secondary" disabled={!pick || dates.includes(pick) || dates.length >= 14}
        onClick={() => { setDates([...dates, pick]); setPick('') }}>날짜 추가</button>
    </div>
    {dates.length > 0 && <ul className="group-date-chips" aria-label="고른 후보 날짜">{[...dates].sort().map(item => <li key={item}>{item}
      <button type="button" aria-label={`${item} 빼기`} onClick={() => setDates(dates.filter(value => value !== item))}>×</button></li>)}</ul>}
    <div className="study-group-form-pair">
      <label>시작 <select value={start} onChange={event => setStart(Number(event.target.value))}>{halfHours.slice(0, 48).map(item => <option key={item} value={item}>{hm(item)}</option>)}</select></label>
      <label>끝 <select value={end} onChange={event => setEnd(Number(event.target.value))}>{halfHours.slice(1).map(item => <option key={item} value={item}>{hm(item)}</option>)}</select></label>
    </div>
    {error && <p role="alert" className="ui-error">{error}</p>}
    <button className="apple-action-primary" disabled={create.isPending}>투표 만들기</button>
  </form>
}

const BOOKING_STATE: Record<RoomBookingStatus, string> = { REQUESTED: '승인 대기', APPROVED: '확정', REJECTED: '거절됨', CANCELLED: '취소', EXPIRED: '만료' }

/** The group's upcoming 403호 bookings; the leader gets a shortcut to book one. */
function RoomBookings({ group, leader, ended }: { group: GroupView; leader: boolean; ended: boolean }) {
  const { user } = useAuth()
  const bookings = useQuery({ queryKey: ['booking', 'room', 'group', group.id, user?.studentId], queryFn: () => listGroupRoomBookings(group.id), retry: false, staleTime: 0 })
  // Once the server refuses (left the group, demoted), nothing cached is drawn.
  if (bookings.isError && lostAccess(bookings.error)) return null
  return <section className="study-group-panel" aria-labelledby="group-room-bookings"><h2 id="group-room-bookings">403호 예약</h2>
    {bookings.isPending && <p role="status">예약을 불러오는 중…</p>}
    {bookings.isError && <ErrorState title="예약을 불러오지 못했습니다." onRetry={() => void bookings.refetch()} />}
    {bookings.isSuccess && bookings.data.length === 0 && <p>예정된 403호 예약이 없습니다.</p>}
    <ul className="study-group-materials">{bookings.data?.map((item: RoomBooking) => <li key={item.id}><div>
      <strong>{when(item.startAt)}~{item.endAt.slice(11, 16)}</strong>
      <p>{BOOKING_STATE[item.status]}{item.purpose ? ` · ${item.purpose}` : ''}{item.name ? ` · ${item.name}` : ''}</p></div></li>)}</ul>
    {leader && !ended && <Link className="apple-action-secondary" to={`/booking?group=${group.id}`}>403호 예약하기</Link>}
  </section>
}

export function SchedulePanel({ group }: { group: GroupView }) {
  const { user } = useAuth()
  const client = useQueryClient()
  const events = useEvents(group)
  const polls = useQuery({ queryKey: ['study', group.id, user?.studentId, 'polls'], queryFn: () => listGroupPolls(group.id), enabled: canRead(group, user?.role), retry: false })
  const leader = isLeader(group, user?.studentId)
  const refresh = () => { void client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, 'events'] }); void polls.refetch(); void client.invalidateQueries({ queryKey: ['study', group.id, user?.studentId, 'sessions'] }) }
  if (!canRead(group, user?.role) || (events.isError && lostAccess(events.error)) || (polls.isError && lostAccess(polls.error)))
    return <section className="study-group-panel">참여가 승인된 정회원만 모임 일정을 볼 수 있습니다.</section>
  const ended = group.status === 'ENDED'
  return <div className="study-group-stack">
    <section className="study-group-panel"><h2>확정된 모임</h2>
      {events.isPending && <p role="status">일정을 불러오는 중…</p>}
      {events.isError && <ErrorState title="일정을 불러오지 못했습니다." onRetry={() => void events.refetch()} />}
      {events.isSuccess && events.data.length === 0 && <p>아직 확정된 모임이 없습니다.</p>}
      <ul className="study-group-materials">{events.data?.map((item: GroupEvent) => <li key={item.id}><div><strong>{item.title}</strong><p>{when(item.startsAt)}{item.place ? ` · ${item.place}` : ''}</p></div></li>)}</ul>
      {group.onlineUrl && <p>온라인: <a href={group.onlineUrl} target="_blank" rel="noopener noreferrer">{group.onlineUrl}</a></p>}
    </section>
    <RoomBookings group={group} leader={leader} ended={ended} />
    {leader && !ended && <PollForm group={group} onDone={refresh} />}
    <section className="study-group-panel"><h2>날짜 투표</h2>
      {polls.isPending && <p role="status">투표를 불러오는 중…</p>}
      {polls.isError && <ErrorState title="투표를 불러오지 못했습니다." onRetry={() => void polls.refetch()} />}
      {polls.isSuccess && polls.data.length === 0 && <p>진행 중인 투표가 없습니다.</p>}
      {polls.data?.map((poll: GroupPoll) => <article key={poll.id} className="study-group-stack">
        <div className="study-group-split"><div><h3>{poll.title}</h3><p>{poll.dates.join(', ')} · {hm(poll.startMinute)}–{hm(poll.endMinute)} · {poll.participantCount}명 응답{poll.answered ? ' (내 응답 있음)' : ''}</p></div>
          {poll.confirmed ? <span className="study-group-state">확정됨</span> : <Link className="apple-action-secondary" to={`/meet/${poll.id}`}>투표하러 가기</Link>}</div>
        {leader && !poll.confirmed && !ended && <ConfirmForm group={group} poll={poll} onDone={refresh} />}
      </article>)}
    </section>
  </div>
}
