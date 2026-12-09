import { useMutation, useQueryClient } from '@tanstack/react-query'
import { DoorOpen } from 'lucide-react'
import { useRoomPresence, ROOM_CHECK_IN_ENABLED, ROOM_PRESENCE_KEY } from '../../hooks/useRoomPresence'
import { checkOutOfRoom, setRoomHideName } from '../../services/roomPresenceApi'
import './room-now.css'

// "지금 403호": who is in the club room. Members only; the parent renders it for members.
// A div, not a section: the home rail treats every direct section of main as a scene.
export default function RoomNowCard() {
  return ROOM_CHECK_IN_ENABLED ? <RoomNow /> : null
}

function RoomNow() {
  const queryClient = useQueryClient()
  const { data, isError } = useRoomPresence(true)
  const update = { onSuccess: (next: unknown) => queryClient.setQueryData(ROOM_PRESENCE_KEY, next) }
  const leave = useMutation({ mutationFn: checkOutOfRoom, ...update })
  const hide = useMutation({ mutationFn: setRoomHideName, ...update })
  // Not a full member (or the call failed): there is no room to show.
  if (isError) return null
  if (!data) return <div role="region" className="room-now room-now--idle" aria-label="지금 403호" aria-busy="true" />

  return (
    <div role="region" className="room-now" aria-label="지금 403호">
      <div className="room-now__head">
        <DoorOpen size={18} aria-hidden="true" />
        <h2>지금 403호 <strong data-testid="room-now-count">{data.count}명</strong></h2>
      </div>
      {data.count > 0 ? (
        <ul className="room-now__people" aria-label="403호에 있는 사람">
          {data.people.map((person, index) => <li key={`${person.name}-${index}`}>{person.name}</li>)}
        </ul>
      ) : (
        <p className="room-now__empty">지금은 아무도 체크인하지 않았습니다.</p>
      )}
      <div className="room-now__actions">
        {data.mePresent && (
          <button type="button" onClick={() => leave.mutate()} disabled={leave.isPending}>나가기</button>
        )}
        <label>
          <input type="checkbox" checked={data.hideName} disabled={hide.isPending} onChange={(event) => hide.mutate(event.target.checked)} />
          체크인할 때 이름 숨기기
        </label>
      </div>
      {(leave.isError || hide.isError) && (
        <p role="alert" className="room-now__empty">
          저장하지 못했습니다.{' '}
          <button type="button" onClick={() => (leave.isError ? leave.mutate() : hide.mutate(Boolean(hide.variables)))}>다시 시도</button>
        </p>
      )}
      <p className="room-now__hint">동아리방의 QR을 찍으면 체크인됩니다. 4시간 뒤에는 자동으로 나간 것으로 처리돼요.</p>
    </div>
  )
}
