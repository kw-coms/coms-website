import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Printer, QrCode } from 'lucide-react'
import PageHeading from '../components/PageHeading'
import ErrorState from '../components/common/ErrorState'
import { confirmDialog } from '../components/common/ConfirmDialog'
import { usePermissions } from '../contexts/usePermissions'
import { canManageContent } from '../utils/roleAccess'
import { getRoomCodeStatus, rotateRoomCode } from '../services/roomPresenceApi'
import { qrModules } from '../utils/qrCode'
import { formatAttendanceTime } from '../utils/attendance'
import '../styles/room-qr.css'

const STATUS_KEY = ['room', 'code']
const QUIET = 4

function Qr({ text }: { text: string }) {
  const modules = useMemo(() => qrModules(text), [text])
  const size = modules.length + QUIET * 2
  const path = modules.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + QUIET} ${y + QUIET}h1v1h-1z` : ''))).join('')
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="403호 체크인 QR 코드" className="room-qr__svg" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  )
}

/**
 * The printable QR for the club room, for those who may run attendance. The server keeps only a
 * hash of the code, so the QR can be drawn only right after a code is made: reloading the page
 * asks to make a new one, which voids every QR printed before.
 */
export default function RoomQr() {
  const { permissions, settled } = usePermissions()
  const manager = settled && canManageContent(permissions)
  const queryClient = useQueryClient()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const status = useQuery({ queryKey: STATUS_KEY, queryFn: getRoomCodeStatus, enabled: manager })
  const rotate = useMutation({
    mutationFn: rotateRoomCode,
    onSuccess: (made) => { setCode(made.code); setError(''); queryClient.invalidateQueries({ queryKey: STATUS_KEY }) },
    onError: (err: Error) => setError(err.message || '코드를 만들지 못했습니다.'),
  })

  if (!settled) return <p role="status">권한을 확인하는 중...</p>
  if (!manager) return <p role="alert" className="ui-empty">동아리 활동을 관리하는 권한이 필요합니다.</p>

  const make = async () => {
    if (status.data?.configured) {
      const ok = await confirmDialog({
        title: '새 코드를 만들까요?',
        message: '지금 붙어 있는 QR은 바로 쓸 수 없게 됩니다. 새 QR을 인쇄해서 바꿔 붙여야 해요.',
        confirmText: '새 코드 만들기',
      })
      if (!ok) return
    }
    rotate.mutate()
  }
  const link = code ? `${window.location.origin}/room/check-in#code=${code}` : ''
  const rotatedAt = status.data?.rotatedAt

  return (
    <div className="room-qr mx-auto w-full max-w-xl space-y-4">
      <section className="apple-board-shell p-5 sm:p-8">
        <span className="coms-icon coms-board-icon print:hidden" aria-hidden="true"><QrCode size={22} strokeWidth={2} /></span>
        <PageHeading className="apple-display mt-2 text-3xl sm:text-4xl">403호 체크인 QR</PageHeading>
        <p className="apple-copy mt-3 text-base print:hidden">인쇄해서 동아리방에 붙이면, 정회원이 찍어서 &ldquo;지금 403호&rdquo;에 이름이 올라갑니다.</p>
        {status.isError && <ErrorState message="코드 상태를 불러오지 못했습니다." onRetry={() => status.refetch()} />}
        {status.data && (
          <p className="mt-3 text-sm text-[var(--app-muted)] print:hidden">
            {status.data.configured && rotatedAt ? `마지막으로 만든 때: ${formatAttendanceTime(rotatedAt)}` : '아직 만든 코드가 없습니다.'}
          </p>
        )}
        {error && <p role="alert" className="ui-empty mt-3">{error}</p>}
        <div className="mt-4 flex flex-wrap gap-3 print:hidden">
          <button type="button" className="apple-action min-h-11 px-4 text-sm" onClick={make} disabled={rotate.isPending}>
            {status.data?.configured ? '새 코드 만들기' : '코드 만들기'}
          </button>
          {code && (
            <button type="button" className="apple-action-secondary inline-flex min-h-11 items-center gap-2 px-4 text-sm" onClick={() => window.print()}>
              <Printer size={16} aria-hidden="true" />인쇄
            </button>
          )}
        </div>
        {code ? (
          <figure className="mt-6 grid justify-items-center gap-3">
            <div className="w-full max-w-[320px] sm:max-w-[420px]"><Qr text={link} /></div>
            <figcaption className="text-center text-lg font-bold">403호 체크인 &middot; 정회원은 QR을 찍어 주세요</figcaption>
            <p className="break-all text-center text-xs text-[var(--app-muted)] print:hidden">이 화면을 벗어나면 QR을 다시 볼 수 없습니다. 인쇄 전에 새 코드를 만들면 이전 QR은 쓸 수 없어요.</p>
          </figure>
        ) : status.data?.configured ? (
          <p className="mt-6 text-sm text-[var(--app-muted)] print:hidden">보안을 위해 코드는 서버에 해시로만 저장됩니다. QR을 다시 인쇄하려면 새 코드를 만드세요.</p>
        ) : null}
      </section>
      {/* Printing shows only this sheet: the page chrome is hidden by room-qr.css. */}
      {code && createPortal(
        <div className="room-qr-print">
          <h1>403호 체크인</h1>
          <Qr text={link} />
          <p>정회원은 QR을 찍어 주세요. 사이트에 로그인되어 있어야 합니다.</p>
        </div>,
        document.body,
      )}
    </div>
  )
}
