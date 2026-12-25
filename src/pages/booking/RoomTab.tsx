import { useEffect, useMemo, useRef, useState } from 'react'
import MemberLink from '../../components/MemberLink'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Clock } from 'lucide-react'
import ErrorState from '../../components/common/ErrorState'
import { showToast } from '../../components/common/Toast'
import { confirmDialog, promptDialog } from '../../components/common/ConfirmDialog'
import {
  approveRoomBooking, blockRoom, bookRoom, cancelRoomBooking, getRoomSchedule, listLedGroups, listPendingRoomBookings, rejectRoomBooking, unblockRoom,
  type RoomBlock, type RoomBooking, type RoomBookingStatus,
} from '../../services/bookingApi'
import {
  addDays, addMinutes, CLOSE_HOUR, dayLabel, endTimesFrom, halfHours, lengthsFrom, OPEN_HOUR, seoulMinute, seoulToday, timeOf, VIEW_AHEAD_DAYS,
  minutesBetween, scheduleFrom, STEP_MINUTES, stretch, VIEW_BACK_DAYS, weekday, weekStart,
} from '../../utils/bookingTime'

const TIMES = halfHours(OPEN_HOUR, CLOSE_HOUR)
const STATUS_TEXT: Record<RoomBookingStatus, string> = { REQUESTED: '승인 대기', APPROVED: '확정', REJECTED: '거절됨', CANCELLED: '취소', EXPIRED: '만료' }
const holds = (b: RoomBooking) => b.status === 'REQUESTED' || b.status === 'APPROVED'
const slotName = (b: RoomBooking) => `${b.startAt.slice(5, 10).replace('-', '/')} ${timeOf(b.startAt)}`
const lengthLabel = (minutes: number) => (minutes < 60 ? `${minutes}분` : `${Math.floor(minutes / 60)}시간${minutes % 60 ? ' 30분' : ''}`)

export default function RoomTab({ manager }: { manager: boolean }) {
  const queryClient = useQueryClient()
  const today = seoulToday()
  const [from, setWeek] = useState(() => weekStart(today))
  const [selectedDay, setSelectedDay] = useState(() => weekday(today))
  const [chosen, setPick] = useState<string | null>(null)
  const [minutes, setMinutes] = useState(60)
  // The first press picks a start, the next one an end; after that (or after a drag) a press starts over.
  const [ended, setEnded] = useState(false)
  const [dragging, setDragging] = useState(false)
  const grid = useRef<HTMLDivElement>(null)
  const lengthField = useRef<HTMLSelectElement>(null)
  const drag = useRef<{ anchor: string; over: string } | null>(null)
  const dragged = useRef(false)
  const [purpose, setPurpose] = useState('')
  const [params] = useSearchParams()
  // '' = the member themself; otherwise the id of a group they lead. /booking?group=<id> preselects it.
  const groupParam = params.get('group') ?? ''
  const [subject, setSubject] = useState(groupParam)
  // Back/forward on this page changes ?group: the pick follows the address.
  const [seenParam, setSeenParam] = useState(groupParam)
  if (seenParam !== groupParam) { setSeenParam(groupParam); setSubject(groupParam) }
  const reqFrom = scheduleFrom(from, today, manager)
  const reqDays = 7 - minutesBetween(from, reqFrom) / 1440
  const query = useQuery({ queryKey: ['booking', 'room', reqFrom, reqDays], queryFn: () => getRoomSchedule(reqFrom, reqDays),
    // Decisions and expiries show up without a reload; a hidden tab does not poll.
    refetchInterval: () => (document.visibilityState === 'visible' ? 60_000 : false),
  })
  const led = useQuery({ queryKey: ['booking', 'room', 'groups'], queryFn: listLedGroups, staleTime: 0 })
  const ledGroups = led.data ?? []
  const subjectId = ledGroups.some((g) => String(g.id) === subject) ? Number(subject) : undefined
  // A group chosen by link (or still unresolved) is never turned into a personal booking by itself: '나' has to be picked.
  const subjectBlocked = subject !== '' && (subjectId === undefined || led.isError)
  // The list is known and the pick is not in it (bad link, group ended, leader changed): say so and let '나' be chosen.
  const staleSubject = subject !== '' && led.isSuccess && subjectId === undefined
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(from, i)), [from])
  // The server accepts only a start strictly after now, so a slot that has begun is no longer offered.
  const nowMinute = seoulMinute()
  // Members may look back a week at most; nobody looks more than two months ahead (the server answers 400 beyond that).
  const canGoBack = manager || addDays(from, -1) >= addDays(today, -VIEW_BACK_DAYS)
  const canGoForward = addDays(from, 7) <= addDays(today, VIEW_AHEAD_DAYS)
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['booking', 'room'] })
  const fail = (err: Error) => showToast({ message: err.message || '처리하지 못했습니다.', tone: 'error' })

  const book = useMutation({
    mutationFn: bookRoom,
    onSuccess: () => { setPick(null); setPurpose(''); showToast({ message: '요청했습니다. 관리자가 승인하면 예약이 확정됩니다.', tone: 'success' }); refresh() },
    onError: fail,
  })
  const blockPicked = useMutation({
    mutationFn: blockRoom,
    onSuccess: () => { setPick(null); setPurpose(''); showToast({ message: '시간을 막았습니다.', tone: 'success' }); refresh() },
    onError: fail,
  })
  const cancel = useMutation({ mutationFn: cancelRoomBooking, onSuccess: () => { showToast({ message: '예약을 취소했습니다.' }); refresh() }, onError: fail })

  const all = query.data?.bookings ?? []
  // Rejected, cancelled and expired requests (the viewer's own) only show in the list below, never on the grid.
  const bookings = all.filter(holds)
  const blocks = query.data?.blocks ?? []
  const canBook = query.data?.canBook ?? false
  const at = (slot: string) => ({
    booking: bookings.find((b) => b.startAt.slice(0, 16) <= slot && slot < b.endAt.slice(0, 16)),
    block: blocks.find((b) => b.startAt.slice(0, 16) <= slot && slot < b.endAt.slice(0, 16)),
  })

  const isFree = (slot: string) => {
    const { booking, block } = at(slot)
    return !booking && !block && slot > nowMinute && lengthsFrom(slot).length > 0
  }
  // Someone else took the start, or it has begun, since it was picked.
  const gone = chosen !== null && query.isSuccess && !isFree(chosen)
  const pick = gone ? null : chosen
  useEffect(() => {
    if (gone) showToast({ message: '고른 시간은 이제 예약할 수 없어요. 다른 시간을 골라 주세요.', tone: 'error' })
  }, [gone])
  // Only lengths that end before the next booking or blocked time are offered.
  const lengths = pick ? lengthsFrom(pick).filter((m) => stretch(pick, addMinutes(pick, m - STEP_MINUTES), isFree).minutes === m) : []
  const length = lengths.includes(minutes) ? minutes : lengths[lengths.length - 1] ?? STEP_MINUTES
  const lastSlot = pick && addMinutes(pick, length - STEP_MINUTES)
  const choose = (start: string, span: number, done: boolean) => { setPick(start); setMinutes(span); setEnded(done) }

  const press = (slot: string, byKeyboard: boolean) => {
    // The click that follows a drag released on the slot it began on.
    if (dragged.current) return
    const range = pick && !ended && slot >= pick && slot.slice(0, 10) === pick.slice(0, 10) ? stretch(pick, slot, isFree) : null
    if (range && addMinutes(range.start, range.minutes - STEP_MINUTES) === slot) choose(range.start, range.minutes, true)
    else choose(slot, 60, false)
    // The form comes after the whole timetable: the keyboard goes straight to its length field.
    if (byKeyboard) requestAnimationFrame(() => lengthField.current?.focus())
  }
  const begin = (event: React.PointerEvent, slot: string) => {
    // The last picked slot is the handle: it moves the end. A finger or a pen scrolls the page everywhere else.
    const handle = slot === lastSlot
    // Control and a click is the right button of a Mac.
    if (event.button !== 0 || event.ctrlKey || (event.pointerType !== 'mouse' && !handle)) return
    drag.current = { anchor: handle && pick ? pick : slot, over: slot }
  }
  const move = (event: PointerEvent) => {
    const current = drag.current
    if (!current) return
    // The release never arrived (a system menu or a dialog took it): moving without a button is not a drag.
    if (!(event.buttons & 1)) {
      drag.current = null
      dragged.current = false
      setDragging(false)
      return
    }
    // Only the height of the pointer counts: the drag stays on its day, and goes on outside the timetable or the window.
    const column = [...(grid.current?.querySelectorAll<HTMLElement>(`[data-slot^="${current.anchor.slice(0, 10)}"]`) ?? [])]
    const over = (column.filter((cell) => cell.getBoundingClientRect().top <= event.clientY).at(-1) ?? column[0])?.dataset.slot
    if (!over || over === current.over) return
    current.over = over
    dragged.current = true
    setDragging(true)
    const range = stretch(current.anchor, over, isFree)
    choose(range.start, range.minutes, true)
  }
  // The listeners stay on the window for the whole visit and always run the newest `move`, which sees the newest bookings.
  const latestMove = useRef(move)
  useEffect(() => { latestMove.current = move })
  useEffect(() => {
    const onMove = (event: PointerEvent) => latestMove.current(event)
    const end = () => {
      drag.current = null
      setDragging(false)
      // The click, if one follows, is delivered before this runs.
      window.setTimeout(() => { dragged.current = false }, 0)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
  }, [])
  // The form sits at the bottom of the screen: the picked time moves out from under it.
  useEffect(() => {
    if (lastSlot && !dragging) grid.current?.querySelector(`[data-slot="${lastSlot}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [lastSlot, dragging])

  const askCancel = async (booking: RoomBooking) => {
    if (await confirmDialog({ message: `${booking.startAt.slice(5, 10)} ${timeOf(booking.startAt)} ${booking.name ?? ''} 예약을 취소할까요?`, tone: 'danger' })) cancel.mutate(booking.id)
  }

  const cell = (day: string, time: string) => {
    const slot = `${day}T${time}`
    const { booking, block } = at(slot)
    if (block) return <div className="bk-cell bk-blocked" title={block.reason}>{block.startAt.slice(0, 16) === slot ? block.reason || '막힘' : ' '}<span className="sr-only">운영진이 막은 시간</span></div>
    if (booking) {
      const first = booking.startAt.slice(0, 16) === slot
      const pendingState = booking.status === 'REQUESTED'
      const who = booking.name ?? '예약됨'
      const state = pendingState ? ' 승인 대기' : ''
      const label = first ? <><b>{who}</b>{pendingState ? <small>승인 대기</small> : booking.purpose && <small>{booking.purpose}</small>}</> : <span aria-hidden="true">&middot;</span>
      const mark = pendingState ? <Clock size={12} className="bk-clock" aria-hidden="true" /> : null
      const cls = `bk-cell bk-booked${pendingState ? ' bk-pending' : ''}${booking.mine ? ' bk-mine' : ''}`
      // A booking that has started can no longer be cancelled by its owner (the server refuses); officers still can.
      if ((booking.mine && booking.startAt.slice(0, 16) > nowMinute) || manager) {
        return <button type="button" className={cls} aria-label={`${who}${state} 예약 취소, ${dayLabel(day)} ${time}`} onClick={() => askCancel(booking)}>{mark}{label}</button>
      }
      return <div className={cls} aria-label={`${who}${state} 예약, ${dayLabel(day)} ${time}`}>{mark}{label}</div>
    }
    if (slot <= nowMinute) return <div className="bk-cell bk-past" aria-hidden="true" />
    if (!canBook || lengthsFrom(slot).length === 0) return <div className="bk-cell bk-free bk-static" aria-hidden="true" />
    const picked = pick !== null && lastSlot !== null && pick <= slot && slot <= lastSlot
    return (
      <button type="button" className={`bk-cell bk-free${picked ? ' bk-picked' : ''}${slot === lastSlot ? ' bk-grip' : ''}`} aria-pressed={picked || undefined} aria-label={`${dayLabel(day)} ${time} 예약하기`}
        onPointerDown={(event) => begin(event, slot)} onClick={(event) => press(slot, event.detail === 0)}>
        {slot === pick && <b>{timeOf(pick)}~{timeOf(addMinutes(pick, length))}</b>}
      </button>
    )
  }

  const mineThisWeek = all.filter((b) => b.mine)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" disabled={!canGoBack} onClick={() => { setWeek(addDays(from, -7)); setPick(null) }}>이전 주</button>
        <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" onClick={() => { setWeek(weekStart(today)); setPick(null) }}>이번 주</button>
        <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" disabled={!canGoForward} onClick={() => { setWeek(addDays(from, 7)); setPick(null) }}>다음 주</button>
        <p className="text-sm font-bold" aria-live="polite">{dayLabel(days[0])} ~ {dayLabel(days[6])}</p>
      </div>
      <details className="group text-xs text-[var(--app-muted)]">
        <summary className="flex min-h-11 cursor-pointer items-center gap-1 font-semibold">시작 칸과 끝 칸을 누르세요<span className="bk-mouse">. 끌어도 돼요</span> · <span className="whitespace-nowrap text-[var(--app-accent-text)] underline underline-offset-4">규칙 보기</span><ChevronDown size={14} aria-hidden="true" className="group-open:rotate-180" /></summary>
        <p>관리자가 승인한 뒤에 확정돼요. 승인 대기 중에도 그 시간은 잡혀 있어요. 09:00~22:00, 30분 단위, 한 번에 최대 3시간, 14일 앞까지, 남은 예약은 한 사람당 3건까지예요. 시작한 예약은 취소할 수 없어요.</p>
      </details>
      {!canBook && query.data && <p className="text-xs text-[var(--app-muted)]">정회원만 예약할 수 있습니다.</p>}

      {query.isError && <ErrorState message="예약 현황을 불러오지 못했습니다." onRetry={() => query.refetch()} />}
      <div className="bk-daytabs" role="group" aria-label="요일 고르기">
        {days.map((d, i) => (
          <button key={d} type="button" aria-pressed={selectedDay === i} onClick={() => setSelectedDay(i)}>{dayLabel(d)}</button>
        ))}
      </div>
      <div ref={grid} className={`bk-grid${dragging ? ' is-dragging' : ''}`} data-testid="room-grid" aria-busy={query.isLoading}>
        <div className="bk-corner" />
        {days.map((d, i) => <div key={d} className={`bk-head${selectedDay === i ? ' bk-sel' : ''}`}>{dayLabel(d)}</div>)}
        {TIMES.map((time) => (
          <div key={time} className="bk-row">
            <div className="bk-time">{time.endsWith(':00') ? time : ''}</div>
            {days.map((d, i) => <div key={d} data-slot={`${d}T${time}`} className={`bk-slot${selectedDay === i ? ' bk-sel' : ''}`}>{cell(d, time)}</div>)}
          </div>
        ))}
      </div>

      {pick && canBook && (
        <form className={`bk-pick bk-pick-bar${dragging ? ' is-away' : ''}`} aria-label="예약 요청하기" onSubmit={(event) => {
          event.preventDefault()
          if (subjectBlocked) return
          if (pick <= seoulMinute()) { setPick(null); showToast({ message: '이미 시작한 시간은 요청할 수 없습니다. 다른 시간을 골라 주세요.', tone: 'error' }); return }
          book.mutate({ startAt: `${pick}:00`, endAt: `${addMinutes(pick, length)}:00`, purpose: purpose.trim(), groupId: subjectId })
        }}>
          <p className="font-bold" aria-live="polite">{pick.slice(5, 10).replace('-', '/')} {timeOf(pick)}부터 {timeOf(addMinutes(pick, length))}까지</p>
          {subject !== '' && led.isPending && <p role="status" className="text-sm text-[var(--app-muted)]">예약할 수 있는 그룹을 확인하는 중이에요.</p>}
          {subject !== '' && led.isError && <ErrorState message="내가 이끄는 그룹을 불러오지 못해 요청할 수 없어요." onRetry={() => led.refetch()} />}
          {staleSubject && <p role="alert" className="text-sm font-bold">{subject === groupParam ? '링크의 그룹은' : '고른 그룹은'} 지금 내가 이끄는 그룹이 아니에요. 예약 주체를 직접 골라 주세요. 나를 고르면 개인 예약이 돼요.</p>}
          {(ledGroups.length > 0 || staleSubject) && (
            <label className="bk-field">예약 주체
              <select className="ui-field" value={subject} onChange={(event) => setSubject(event.target.value)}>
                {staleSubject && <option value={subject} disabled>예약 주체를 골라 주세요</option>}
                <option value="">나</option>
                {ledGroups.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.kind === 'CLUB' ? '소모임' : '스터디'})</option>)}
              </select>
            </label>
          )}
          <label className="bk-field">길이
            <select ref={lengthField} className="ui-field" value={length} onChange={(event) => { setMinutes(Number(event.target.value)); setEnded(true) }}>
              {lengths.map((m) => <option key={m} value={m}>{lengthLabel(m)}</option>)}
            </select>
          </label>
          <label className="bk-field bk-grow">목적 (선택)
            <input className="ui-field" value={purpose} maxLength={60} placeholder="예: 스터디 준비" onChange={(event) => setPurpose(event.target.value)} />
          </label>
          <div className="bk-pick-actions">
            <button type="submit" className="apple-action-primary min-h-11 px-4 text-sm" disabled={book.isPending || subjectBlocked}>예약 요청</button>
            <button type="button" className="apple-action-secondary min-h-11 px-4 text-sm" onClick={() => setPick(null)}>닫기</button>
            {manager && <button type="button" className="apple-action-secondary min-h-11 px-4 text-sm" disabled={blockPicked.isPending} onClick={() => blockPicked.mutate({ startAt: `${pick}:00`, endAt: `${addMinutes(pick, length)}:00`, reason: purpose.trim() })}>이 시간 막기</button>}
          </div>
        </form>
      )}

      <section aria-label="내 예약">
        <h2 className="text-base font-bold">이 주의 내 예약</h2>
        {mineThisWeek.length === 0 ? <p className="mt-1 text-sm text-[var(--app-muted)]">{query.data ? '이 주에는 예약이 없습니다.' : '예약 현황을 불러오면 여기에 보입니다.'}</p> : (
          <ul className="mt-2 grid gap-2">
            {mineThisWeek.map((b) => (
              <li key={b.id} className="bk-line">
                <span>
                  {b.startAt.slice(5, 10).replace('-', '/')} {timeOf(b.startAt)}~{timeOf(b.endAt)}{b.purpose ? ` · ${b.purpose}` : ''}{b.groupName ? ` · ${b.groupName}` : ''}{' '}
                  <span className={`bk-chip${b.status === 'REQUESTED' || b.status === 'APPROVED' ? '' : ' bk-chip-muted'}`}>{STATUS_TEXT[b.status]}</span>
                  {b.status === 'REJECTED' && b.rejectReason ? ` · 사유: ${b.rejectReason}` : ''}
                </span>
                {holds(b) && <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" onClick={() => askCancel(b)}>예약 취소</button>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {manager && <PendingQueue onChanged={refresh} fail={fail} />}

      {manager && <BlockPanel key={from} blocks={blocks} week={from} today={today} onChanged={refresh} fail={fail} />}
    </div>
  )
}

/** Officers: undecided requests, oldest first. Approving can never clash, because a request already holds its slot. */
function PendingQueue({ onChanged, fail }: { onChanged: () => void; fail: (err: Error) => void }) {
  const pending = useQuery({ queryKey: ['booking', 'room', 'pending'], queryFn: listPendingRoomBookings,
    // Keep the queue fresh while the officer has the page open; a hidden tab does not poll.
    refetchInterval: () => (document.visibilityState === 'visible' ? 30_000 : false),
  })
  const done = (message: string) => () => { showToast({ message, tone: 'success' }); onChanged() }
  const approve = useMutation({ mutationFn: approveRoomBooking, onSuccess: done('승인했습니다.'), onError: fail })
  const reject = useMutation({ mutationFn: ({ id, reason }: { id: number; reason: string }) => rejectRoomBooking(id, reason), onSuccess: done('거절했습니다.'), onError: fail })
  const askReject = async (b: RoomBooking) => {
    const reason = await promptDialog({ message: `${b.name ?? '회원'}님의 ${b.startAt.slice(5, 10)} ${timeOf(b.startAt)} 예약 요청을 거절할까요? 사유는 요청한 회원에게 전달돼요.`, placeholder: '사유 (선택)', confirmText: '거절', tone: 'danger', maxLength: 200 })
    if (reason !== null) reject.mutate({ id: b.id, reason: reason.trim() })
  }
  const list = pending.data ?? []
  return (
    <section aria-label="운영진: 승인 대기" className="bk-manager">
      <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-bold">운영진: 승인 대기 {list.length > 0 && <span className="bk-chip">{list.length}</span>}</h2>
        <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" disabled={pending.isFetching} onClick={() => pending.refetch()}>새로고침</button>
      </div>
      {pending.isError && <ErrorState message="승인 대기 목록을 불러오지 못했습니다." onRetry={() => pending.refetch()} />}
      {pending.data && list.length === 0 && <p className="mt-1 text-sm text-[var(--app-muted)]">승인을 기다리는 요청이 없습니다.</p>}
      <ul className="mt-2 grid gap-2">
        {list.map((b) => (
          <li key={b.id} className="bk-line">
            <span>{b.name ? <MemberLink profileId={b.profileId} name={b.name} generation={b.generation} dense /> : '회원'}{b.groupName ? ` (${b.groupName})` : ''} · {b.startAt.slice(5, 10).replace('-', '/')} {timeOf(b.startAt)}~{timeOf(b.endAt)}{b.purpose ? ` · ${b.purpose}` : ''}</span>
            <span className="flex gap-2">
              <button type="button" className="apple-action-primary min-h-11 px-3 text-sm" disabled={approve.isPending} onClick={() => approve.mutate(b.id)}>승인 {b.name} {slotName(b)}</button>
              <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" disabled={reject.isPending} onClick={() => askReject(b)}>거절 {b.name} {slotName(b)}</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Remounted (key) whenever the displayed week changes, so its date always belongs to the week on screen. */
function BlockPanel({ blocks, week, today, onChanged, fail }: { blocks: RoomBlock[]; week: string; today: string; onChanged: () => void; fail: (err: Error) => void }) {
  const [date, setDate] = useState(() => (today >= week && today <= addDays(week, 6) ? today : week))
  const [start, setStart] = useState('18:00')
  const [end, setEnd] = useState('20:00')
  const [reason, setReason] = useState('')
  const add = useMutation({
    mutationFn: blockRoom,
    onSuccess: () => { setReason(''); showToast({ message: '시간을 막았습니다.', tone: 'success' }); onChanged() },
    onError: fail,
  })
  const remove = useMutation({ mutationFn: unblockRoom, onSuccess: () => { showToast({ message: '막힌 시간을 풀었습니다.' }); onChanged() }, onError: fail })
  const startOptions = TIMES
  const endOptions = endTimesFrom(start)
  const endValue = endOptions.includes(end) ? end : endOptions[endOptions.length - 1]
  return (
    <section aria-label="운영진: 시간 막기" className="bk-manager">
      <h2 className="text-base font-bold">운영진: 시간 막기</h2>
      <p className="mt-1 text-xs text-[var(--app-muted)]">정기 모임처럼 예약을 받지 않을 시간을 막습니다(하루 안, 09:00~22:00, 최대 3시간). 회원 예약은 칸을 눌러 취소할 수 있어요.</p>
      <form className="mt-3 flex flex-wrap items-end gap-2" aria-label="시간 막기" onSubmit={(event) => {
        event.preventDefault()
        add.mutate({ startAt: `${date}T${start}:00`, endAt: `${date}T${endValue}:00`, reason: reason.trim() })
      }}>
        <label className="bk-field">날짜<input type="date" className="ui-field" value={date} min={week} max={addDays(week, 6)} onChange={(event) => setDate(event.target.value)} required /></label>
        <label className="bk-field">시작<select className="ui-field" value={start} onChange={(event) => setStart(event.target.value)}>{startOptions.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="bk-field">끝<select className="ui-field" value={endValue} onChange={(event) => setEnd(event.target.value)}>{endOptions.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="bk-field bk-grow">사유<input className="ui-field" value={reason} maxLength={100} placeholder="예: 정기 모임" onChange={(event) => setReason(event.target.value)} /></label>
        <button type="submit" className="apple-action-primary min-h-11 px-4 text-sm" disabled={add.isPending}>막기</button>
      </form>
      {blocks.length > 0 && (
        <ul className="mt-3 grid gap-2" aria-label="막힌 시간">
          {blocks.map((b) => (
            <li key={b.id} className="bk-line">
              <span>{b.startAt.slice(5, 10).replace('-', '/')} {timeOf(b.startAt)}~{timeOf(b.endAt)}{b.reason ? ` · ${b.reason}` : ''}</span>
              <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" onClick={() => remove.mutate(b.id)}>풀기</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
