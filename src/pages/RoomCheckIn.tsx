import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { DoorOpen } from 'lucide-react'
import PageHeading from '../components/PageHeading'
import { useRoomPresence, ROOM_PRESENCE_KEY } from '../hooks/useRoomPresence'
import { checkInToRoom, checkOutOfRoom, setRoomHideName } from '../services/roomPresenceApi'
import { forgetRoomCode, peekRoomCode, subscribeRoomCode } from '../utils/roomCode'

/**
 * Where the QR in the club room lands: /room/check-in#code=... checks the member in at once. The
 * code was moved out of the address into this tab's sessionStorage at startup (see utils/roomCode),
 * so it is never in a request URL, and it is dropped as soon as the check-in has been tried.
 */
export default function RoomCheckIn() {
  const queryClient = useQueryClient()
  // Read again whenever a scan stores a new code, also in a tab that was already on this page.
  const code = useSyncExternalStore(subscribeRoomCode, peekRoomCode, () => '')
  const [error, setError] = useState('')
  const sent = useRef('')
  const presence = useRoomPresence(true)
  const update = { onSuccess: (next: unknown) => queryClient.setQueryData(ROOM_PRESENCE_KEY, next) }
  const checkIn = useMutation({
    mutationFn: checkInToRoom,
    onSuccess: (next) => { setError(''); queryClient.setQueryData(ROOM_PRESENCE_KEY, next) },
    onError: (err: Error) => setError(err.message || '체크인하지 못했습니다.'),
    onSettled: forgetRoomCode,
  })
  const leave = useMutation({ mutationFn: checkOutOfRoom, ...update })
  const hide = useMutation({ mutationFn: setRoomHideName, ...update })

  useEffect(() => {
    if (!code) { sent.current = ''; return }
    if (sent.current === code || !presence.data || presence.isError) return
    sent.current = code
    if (presence.data.canCheckIn) checkIn.mutate(code)
    else forgetRoomCode()
  }, [code, presence.data, presence.isError, checkIn])

  // After an error (a 404 once demoted) the old numbers are not shown.
  const data = presence.isError ? undefined : presence.data
  const refused = Boolean(code && data && !data.canCheckIn)
  return (
    <div className="mx-auto w-full max-w-xl space-y-4">
      <section className="apple-board-shell p-5 sm:p-8">
        <span className="coms-icon coms-board-icon" aria-hidden="true"><DoorOpen size={22} strokeWidth={2} /></span>
        <PageHeading className="apple-display mt-2 text-3xl sm:text-4xl">지금 403호</PageHeading>
        {presence.isError && (
          <p role="alert" className="mt-4">
            403호 현황은 정회원만 볼 수 있어요. 정회원인데도 이 안내가 보이면 잠시 뒤 다시 열어 주세요.{' '}
            <button type="button" className="underline" onClick={() => presence.refetch()}>다시 불러오기</button>
          </p>
        )}
        {(error || refused) && <p role="alert" className="ui-empty mt-4">{error || '정회원만 체크인할 수 있습니다.'}</p>}
        {checkIn.isPending && <p role="status" className="mt-4">체크인하는 중...</p>}
        {data?.mePresent && (
          <p role="status" className="mt-4 text-lg font-bold">403호에 있는 것으로 표시했습니다. 지금 {data.count}명이에요.</p>
        )}
        {data && !data.mePresent && !checkIn.isPending && !error && !refused && (
          <p className="mt-4 text-[var(--app-muted)]">{code ? '체크인하는 중...' : '동아리방 벽의 QR을 찍으면 체크인됩니다.'}</p>
        )}
        {(leave.isError || hide.isError) && (
          <p role="alert" className="ui-empty mt-4">
            저장하지 못했습니다.{' '}
            <button type="button" className="underline" onClick={() => (leave.isError ? leave.mutate() : hide.mutate(Boolean(hide.variables)))}>다시 시도</button>
          </p>
        )}
        {data && (
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {data.mePresent && (
              <button type="button" className="apple-action-secondary min-h-11 px-4 text-sm" onClick={() => leave.mutate()} disabled={leave.isPending}>나가기</button>
            )}
            <label className="inline-flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="h-[18px] w-[18px]" checked={data.hideName} disabled={hide.isPending} onChange={(event) => hide.mutate(event.target.checked)} />
              체크인할 때 이름 숨기기
            </label>
          </div>
        )}
        <p className="mt-5 text-sm text-[var(--app-muted)]">4시간이 지나면 자동으로 나간 것으로 처리됩니다. <Link className="underline" to="/">홈으로</Link></p>
      </section>
    </div>
  )
}
