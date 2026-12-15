import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { getCurrentUser, withdrawAccount } from '../services/authApi'
import { useAuth } from '../contexts/useAuth'
import { showToast } from '../components/common/Toast'
import { clearMemberDrafts } from '../utils/memberDrafts'
import { clearNoticeReadState } from '../utils/noticeReads'

const GENERIC_ERROR = '탈퇴하지 못했습니다. 잠시 후 다시 시도해주세요.'

// 확인 창은 ConfirmDialog 의 coms-confirm-* 모양을 그대로 쓴다. ConfirmDialog 는 버튼을 누르면 곧바로
// 닫히지만, 탈퇴는 실패했을 때 창 안에 이유를 보여 주고 다시 누를 수 있어야 해서 열림 상태를 직접 쥔다.
function WithdrawDialog({ busy, error, wrongPassword, password, onPasswordChange, onConfirm, onCancel }: {
  busy: boolean
  error: string
  wrongPassword: number
  password: string
  onPasswordChange: (value: string) => void
  onConfirm: () => void
  onCancel: () => void
}) {
  const passwordRef = useRef<HTMLInputElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  // 요청 중에는 버튼이 비활성이라 초점이 사라진다. 실패로 다시 활성이 되면 키보드 사용자가 이어서 누를 수 있게 돌려놓는다.
  useEffect(() => {
    if (!busy && error) confirmRef.current?.focus()
  }, [busy, error])

  // 비밀번호가 틀렸으면(입력란은 이미 비워졌다) 바로 다시 칠 수 있게 입력란으로 초점을 옮긴다. 위 효과보다 나중에 돌아 초점을 가져간다.
  useEffect(() => {
    if (wrongPassword === 0) return
    passwordRef.current?.focus()
  }, [wrongPassword])

  useEffect(() => {
    const restore = document.activeElement as HTMLElement | null
    // 입력란이 있어도 처음 초점은 되돌릴 수 있는 쪽인 비밀번호 입력란에 둔다.
    passwordRef.current?.focus()
    return () => restore?.focus?.()
  }, [])

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      if (!busy) onCancel()
      return
    }
    if (event.key !== 'Tab') return
    const items = [...(cardRef.current?.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled)') ?? [])]
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  }

  return createPortal(
    <div
      className="coms-confirm-backdrop"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel() }}
    >
      <div
        ref={cardRef}
        className="coms-confirm-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="withdraw-title"
        aria-describedby="withdraw-message"
        onKeyDown={onKeyDown}
      >
        <p id="withdraw-title" className="coms-confirm-title">정말 탈퇴할까요?</p>
        <p id="withdraw-message" className="coms-confirm-message">
          탈퇴하면 내 계정과 기록이 바로 삭제되고, 되돌릴 수 없습니다. 본인 확인을 위해 현재 비밀번호를 입력해 주세요.
        </p>
        <form
          id="withdraw-form"
          onSubmit={(event) => { event.preventDefault(); if (password && !busy) onConfirm() }}
        >
          <label htmlFor="withdraw-password" className="mt-4 block text-sm font-semibold text-[var(--app-text)]">현재 비밀번호</label>
          <input
            ref={passwordRef}
            id="withdraw-password"
            type="password"
            value={password}
            onChange={(event) => onPasswordChange(event.target.value)}
            autoComplete="current-password"
            placeholder="현재 비밀번호를 입력하세요"
            disabled={busy}
            required
            aria-describedby={error ? 'withdraw-error' : undefined}
            aria-invalid={wrongPassword > 0 && Boolean(error)}
            className="coms-confirm-input !mt-1.5 min-h-11"
          />
        </form>
        {error && <p id="withdraw-error" role="alert" className="ui-error mt-3">{error}</p>}
        <div className="coms-confirm-actions">
          <button type="button" className="coms-confirm-cancel" onClick={onCancel} disabled={busy}>
            취소
          </button>
          <button ref={confirmRef} type="submit" form="withdraw-form" className="coms-confirm-ok is-danger" disabled={busy || !password}>
            {busy ? '탈퇴하는 중...' : '탈퇴하기'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export default function WithdrawSection({ cardClass, helperTextClass }: { cardClass: string; helperTextClass: string }) {
  const { user, clearSession } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // 비밀번호가 틀릴 때마다 올라가는 횟수. 대화창이 입력란을 비우고 초점을 옮기는 신호로 쓴다.
  const [wrongPassword, setWrongPassword] = useState(0)
  const [password, setPassword] = useState('')
  // state 는 다음 렌더에야 바뀌어서, 같은 틱의 두 번째 클릭은 ref 로 막는다.
  const inFlight = useRef(false)

  const close = () => { setOpen(false); setError(''); setWrongPassword(0); setPassword('') }

  const confirm = async () => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    const owner = user?.studentId
    try {
      try {
        await withdrawAccount(password)
      } catch (err) {
        // 비밀번호 오류 401 에는 서버 문구가 있고, 접근 토큰이 만료된 401 은 본문이 비어 있다.
        // 만료라면 이 요청은 자동 갱신하지 않으므로 여기서 한 번만 세션을 갱신하고, 갱신이 되면 같은 비밀번호로 한 번만 다시 보낸다.
        const { status, serverMessage } = err as { status?: number; serverMessage?: string }
        if (status !== 401 || serverMessage) throw err
        await getCurrentUser()
        await withdrawAccount(password)
      }
    } catch (err) {
      // 실패하면 로그인 상태는 그대로 두고, 같은 창에서 다시 시도할 수 있게 한다.
      setError((err as Error)?.message || GENERIC_ERROR)
      // 서버 문구가 있는 401 만 비밀번호 오류다. 갱신 실패나 만료는 입력란을 건드리지 않는다.
      if ((err as { status?: number })?.status === 401 && (err as { serverMessage?: string })?.serverMessage) {
        setPassword('')
        setWrongPassword((count) => count + 1)
      }
      inFlight.current = false
      setBusy(false)
      return
    }
    // 서버가 계정과 인증 쿠키를 이미 지웠다. 로그아웃처럼 이 기기의 초안·읽음 표시·캐시를 비운다.
    clearMemberDrafts(owner)
    clearNoticeReadState(owner)
    clearSession()
    navigate('/', { replace: true })
    showToast({ message: '회원 탈퇴가 완료되었습니다. 그동안 함께해 주셔서 감사합니다.', tone: 'success' })
  }

  return (
    <div className={`${cardClass} space-y-3`}>
      <div>
        <h3 className="font-semibold">계정 삭제</h3>
        <p className={`${helperTextClass} mt-1`}>
          탈퇴하면 회원 정보, 커뮤니티 글·댓글, 출석·일정 조율·모임·스터디 기록, 알림, 지원서, 프로필 사진과 받은 보상이 바로 삭제되며 되돌릴 수 없습니다.
          운영진이 삭제한 글의 보관본, 이용 제한 기록, 해커톤 평가, 운영 작업 기록, 알고리즘 풀이 기록은 분쟁 대응을 위해 남습니다.
          같은 학번으로 다시 가입할 수 있지만 이전 기록은 돌아오지 않습니다.{' '}
          <Link to="/privacy" className="underline">보관 기간 자세히 보기</Link>
        </p>
      </div>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-11 items-center justify-center rounded-lg border border-[var(--verdict-wrong)] px-5 text-sm font-semibold text-[var(--verdict-wrong)] transition hover:bg-[var(--verdict-wrong)]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--verdict-wrong)]"
      >
        회원 탈퇴
      </button>
      {open && <WithdrawDialog busy={busy} error={error} wrongPassword={wrongPassword} password={password} onPasswordChange={setPassword} onConfirm={confirm} onCancel={close} />}
    </div>
  )
}
