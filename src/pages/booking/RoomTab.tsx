import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import ErrorState from '../../components/common/ErrorState'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { showToast } from '../../components/common/Toast'
import { blockRoom, bookRoom, cancelRoomBooking, getRoomSchedule, unblockRoom, type RoomBlock, type RoomBooking } from '../../services/bookingApi'
import { addDays, addMinutes, currentSlot, dayKey, dayLabel, halfHours, timeOf, weekStart } from '../../utils/bookingTime'

const FIRST_HOUR = 9
const LAST_HOUR = 22
const TIMES = halfHours(FIRST_HOUR, LAST_HOUR)
const LENGTHS = [30, 60, 90, 120, 150, 180]
const lengthLabel = (minutes: number) => (minutes < 60 ? `${minutes}분` : `${Math.floor(minutes / 60)}시간${minutes % 60 ? ' 30분' : ''}`)

export default function RoomTab({ manager }: { manager: boolean }) {
  const queryClient = useQueryClient()
  const [week, setWeek] = useState(() => weekStart(new Date()))
  const [selectedDay, setSelectedDay] = useState(() => (new Date().getDay() + 6) % 7)
  const [pick, setPick] = useState<string | null>(null)
  const [minutes, setMinutes] = useState(60)
  const [purpose, setPurpose] = useState('')
  const from = dayKey(week)
  const query = useQuery({ queryKey: ['booking', 'room', from], queryFn: () => getRoomSchedule(from) })
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week])
  const nowSlot = currentSlot(new Date())
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['booking', 'room'] })
  const fail = (err: Error) => showToast({ message: err.message || '처리하지 못했습니다.', tone: 'error' })

  const book = useMutation({
    mutationFn: bookRoom,
    onSuccess: () => { setPick(null); setPurpose(''); showToast({ message: '예약했습니다.', tone: 'success' }); refresh() },
    onError: fail,
  })
  const cancel = useMutation({ mutationFn: cancelRoomBooking, onSuccess: () => { showToast({ message: '예약을 취소했습니다.' }); refresh() }, onError: fail })

  const bookings = query.data?.bookings ?? []
  const blocks = query.data?.blocks ?? []
  const canBook = query.data?.canBook ?? false
  const at = (slot: string) => ({
    booking: bookings.find((b) => b.startAt.slice(0, 16) <= slot && slot < b.endAt.slice(0, 16)),
    block: blocks.find((b) => b.startAt.slice(0, 16) <= slot && slot < b.endAt.slice(0, 16)),
  })

  const askCancel = async (booking: RoomBooking) => {
    if (await confirmDialog({ message: `${booking.startAt.slice(5, 10)} ${timeOf(booking.startAt)} ${booking.name} 예약을 취소할까요?`, tone: 'danger' })) cancel.mutate(booking.id)
  }

  const cell = (day: Date, time: string) => {
    const slot = `${dayKey(day)}T${time}`
    const { booking, block } = at(slot)
    if (block) return <div className="bk-cell bk-blocked" title={block.reason}>{block.startAt.slice(0, 16) === slot ? block.reason || '막힘' : ' '}<span className="sr-only">운영진이 막은 시간</span></div>
    if (booking) {
      const first = booking.startAt.slice(0, 16) === slot
      const label = first ? <><b>{booking.name}</b>{booking.purpose && <small>{booking.purpose}</small>}</> : <span aria-hidden="true">&middot;</span>
      if (booking.mine || manager) {
        return <button type="button" className={`bk-cell bk-booked${booking.mine ? ' bk-mine' : ''}`} aria-label={`${booking.name} 예약 취소, ${dayLabel(day)} ${time}`} onClick={() => askCancel(booking)}>{label}</button>
      }
      return <div className="bk-cell bk-booked" aria-label={`${booking.name} 예약, ${dayLabel(day)} ${time}`}>{label}</div>
    }
    if (slot < nowSlot) return <div className="bk-cell bk-past" aria-hidden="true" />
    if (!canBook) return <div className="bk-cell bk-free bk-static" aria-hidden="true" />
    return <button type="button" className={`bk-cell bk-free${pick === slot ? ' bk-picked' : ''}`} aria-label={`${dayLabel(day)} ${time} 예약하기`} onClick={() => setPick(slot)} />
  }

  const mineThisWeek = bookings.filter((b) => b.mine)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" onClick={() => setWeek(addDays(week, -7))}>이전 주</button>
        <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" onClick={() => setWeek(weekStart(new Date()))}>이번 주</button>
        <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" onClick={() => setWeek(addDays(week, 7))}>다음 주</button>
        <p className="text-sm font-bold" aria-live="polite">{dayLabel(days[0])} ~ {dayLabel(days[6])}</p>
      </div>
      <p className="text-xs text-[var(--app-muted)]">빈칸을 눌러 예약합니다. 30분 단위, 한 번에 최대 3시간, 14일 앞까지, 남은 예약은 한 사람당 3건까지예요.{!canBook && query.data ? ' 정회원만 예약할 수 있습니다.' : ''}</p>

      {pick && canBook && (
        <form className="bk-pick" aria-label="예약 만들기" onSubmit={(event) => {
          event.preventDefault()
          book.mutate({ startAt: `${pick}:00`, endAt: `${addMinutes(pick, minutes)}:00`, purpose: purpose.trim() })
        }}>
          <p className="font-bold">{pick.slice(5, 10).replace('-', '/')} {timeOf(pick)}부터 {timeOf(addMinutes(pick, minutes))}까지</p>
          <label className="bk-field">길이
            <select className="ui-field" value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
              {LENGTHS.map((m) => <option key={m} value={m}>{lengthLabel(m)}</option>)}
            </select>
          </label>
          <label className="bk-field bk-grow">목적 (선택)
            <input className="ui-field" value={purpose} maxLength={60} placeholder="예: 스터디 준비" onChange={(event) => setPurpose(event.target.value)} />
          </label>
          <div className="flex gap-2">
            <button type="submit" className="apple-action min-h-11 px-4 text-sm" disabled={book.isPending}>예약하기</button>
            <button type="button" className="apple-action-secondary min-h-11 px-4 text-sm" onClick={() => setPick(null)}>닫기</button>
          </div>
        </form>
      )}

      {query.isError && <ErrorState message="예약 현황을 불러오지 못했습니다." onRetry={() => query.refetch()} />}
      <div className="bk-daytabs" role="group" aria-label="요일 고르기">
        {days.map((d, i) => (
          <button key={dayKey(d)} type="button" aria-pressed={selectedDay === i} onClick={() => setSelectedDay(i)}>{dayLabel(d)}</button>
        ))}
      </div>
      <div className="bk-grid" data-testid="room-grid" aria-busy={query.isLoading}>
        <div className="bk-corner" />
        {days.map((d, i) => <div key={dayKey(d)} className={`bk-head${selectedDay === i ? ' bk-sel' : ''}`}>{dayLabel(d)}</div>)}
        {TIMES.map((time) => (
          <div key={time} className="bk-row">
            <div className="bk-time">{time.endsWith(':00') ? time : ''}</div>
            {days.map((d, i) => <div key={dayKey(d)} className={`bk-slot${selectedDay === i ? ' bk-sel' : ''}`}>{cell(d, time)}</div>)}
          </div>
        ))}
      </div>

      <section aria-label="내 예약">
        <h2 className="text-base font-bold">이 주의 내 예약</h2>
        {mineThisWeek.length === 0 ? <p className="mt-1 text-sm text-[var(--app-muted)]">이 주에는 예약이 없습니다.</p> : (
          <ul className="mt-2 grid gap-2">
            {mineThisWeek.map((b) => (
              <li key={b.id} className="bk-line">
                <span>{b.startAt.slice(5, 10).replace('-', '/')} {timeOf(b.startAt)}~{timeOf(b.endAt)}{b.purpose ? ` · ${b.purpose}` : ''}</span>
                <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" onClick={() => askCancel(b)}>예약 취소</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {manager && <BlockPanel blocks={blocks} weekStartDay={days[0]} onChanged={refresh} fail={fail} />}
    </div>
  )
}

function BlockPanel({ blocks, weekStartDay, onChanged, fail }: { blocks: RoomBlock[]; weekStartDay: Date; onChanged: () => void; fail: (err: Error) => void }) {
  const [date, setDate] = useState(dayKey(weekStartDay))
  const [start, setStart] = useState('18:00')
  const [end, setEnd] = useState('20:00')
  const [reason, setReason] = useState('')
  const add = useMutation({
    mutationFn: blockRoom,
    onSuccess: () => { setReason(''); showToast({ message: '시간을 막았습니다.', tone: 'success' }); onChanged() },
    onError: fail,
  })
  const remove = useMutation({ mutationFn: unblockRoom, onSuccess: () => { showToast({ message: '막힌 시간을 풀었습니다.' }); onChanged() }, onError: fail })
  const options = [...TIMES, `${LAST_HOUR}:00`]
  return (
    <section aria-label="운영진: 시간 막기" className="bk-manager">
      <h2 className="text-base font-bold">운영진: 시간 막기</h2>
      <p className="mt-1 text-xs text-[var(--app-muted)]">정기 모임처럼 예약을 받지 않을 시간을 막습니다. 회원 예약은 칸을 눌러 취소할 수 있어요.</p>
      <form className="mt-3 flex flex-wrap items-end gap-2" aria-label="시간 막기" onSubmit={(event) => {
        event.preventDefault()
        add.mutate({ startAt: `${date}T${start}:00`, endAt: `${date}T${end}:00`, reason: reason.trim() })
      }}>
        <label className="bk-field">날짜<input type="date" className="ui-field" value={date} onChange={(event) => setDate(event.target.value)} required /></label>
        <label className="bk-field">시작<select className="ui-field" value={start} onChange={(event) => setStart(event.target.value)}>{options.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="bk-field">끝<select className="ui-field" value={end} onChange={(event) => setEnd(event.target.value)}>{options.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="bk-field bk-grow">사유<input className="ui-field" value={reason} maxLength={100} placeholder="예: 정기 모임" onChange={(event) => setReason(event.target.value)} /></label>
        <button type="submit" className="apple-action min-h-11 px-4 text-sm" disabled={add.isPending}>막기</button>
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
