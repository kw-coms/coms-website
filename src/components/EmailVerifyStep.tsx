import { useEffect, useRef, useState } from 'react'
import { confirmSignupEmailVerification, requestSignupEmailVerification } from '../services/authApi'

const RESEND_COOLDOWN_SECONDS = 60

export function EmailVerifyStep({ studentId, email, attemptToken, onDone, onAttemptInvalid }: {
  studentId?: string | null
  email?: string
  // From the signup start; binds resend and confirm to the browser that started the signup.
  attemptToken?: string | null
  // The server answered 410: this signup was replaced or has expired and cannot be finished here.
  onAttemptInvalid?: (message: string) => void
  // awaitingApproval: the email is verified but the roster row has no email, so the account waits
  // for the 회장 to approve it.
  onDone: (result: { awaitingApproval?: boolean }) => void
}) {
  const [code, setCode] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [resending, setResending] = useState(false)
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS)
  const [error, setError] = useState('')
  const timerRef = useRef(null)

  useEffect(() => {
    timerRef.current = setInterval(() => {
      setCooldown((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(timerRef.current)
  }, [])

  const handleResend = async () => {
    if (cooldown > 0) return
    setResending(true)
    setError('')
    try {
      await requestSignupEmailVerification(studentId || null, email, attemptToken || null)
      setCooldown(RESEND_COOLDOWN_SECONDS)
      clearInterval(timerRef.current)
      timerRef.current = setInterval(() => {
        setCooldown((prev) => {
          if (prev <= 1) { clearInterval(timerRef.current); return 0 }
          return prev - 1
        })
      }, 1000)
    } catch (err) {
      if (err.status === 410 && onAttemptInvalid) { onAttemptInvalid(err.message); return }
      setError(err.message || '재전송 중 오류가 발생했습니다.')
    } finally {
      setResending(false)
    }
  }

  const handleVerify = async (event) => {
    event.preventDefault()
    if (!code.trim()) { setError('인증코드를 입력해주세요.'); return }
    setVerifying(true)
    setError('')
    try {
      const result = await confirmSignupEmailVerification(studentId || null, code.trim(), email, attemptToken || null)
      onDone(result ?? {})
    } catch (err) {
      if (err.status === 410 && onAttemptInvalid) { onAttemptInvalid(err.message); return }
      setError(err.message || '인증코드가 올바르지 않습니다.')
    } finally {
      setVerifying(false)
    }
  }

  const inputClass =
    'ui-field w-full min-w-0 placeholder:text-[var(--app-subtle)]'

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-[var(--app-accent)]/20 bg-[#e8f3ff] px-4 py-3 text-sm text-[var(--app-accent-text)]">
        <p className="font-semibold">이메일로 인증코드를 발송했습니다.</p>
        <p className="mt-1 text-xs opacity-80">
          {email ? `${email} 받은편지함을 확인해주세요.` : '가입하신 이메일 받은편지함을 확인해주세요.'}{' '}
          10분 이내에 입력해야 합니다.
        </p>
      </div>

      <form onSubmit={handleVerify} className="space-y-4">
        <div>
          <label className="mb-2 block text-sm font-semibold text-[var(--theme-body-dark)]">인증코드 6자리</label>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            maxLength={6}
            placeholder="000000"
            inputMode="numeric"
            autoComplete="one-time-code"
            className={`${inputClass} text-center text-2xl tracking-[0.5em]`}
          />
          <p className="mt-2 text-xs text-[var(--theme-body-muted)]">
            메일이 오지 않으면 스팸함·프로모션함을 확인해주세요. 1분 후 다시 요청할 수 있습니다.
          </p>
        </div>

        {error && (
          <p className="ui-error ui-error--box">{error}</p>
        )}

        <button
          type="submit"
          disabled={verifying || code.length !== 6}
          className="apple-action-primary inline-flex min-h-12 w-full items-center justify-center px-4 text-base disabled:cursor-not-allowed disabled:opacity-60"
        >
          {verifying ? '인증 중...' : '인증 완료'}
        </button>
      </form>

      <div className="text-center text-sm text-[var(--theme-body-muted)]">
        이메일을 못 받으셨나요?{' '}
        <button
          type="button"
          onClick={handleResend}
          disabled={cooldown > 0 || resending}
          className="min-h-11 font-semibold text-[var(--app-accent-text)] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0"
        >
          {resending ? '전송 중...' : cooldown > 0 ? `재전송 (${cooldown}s)` : '코드 재전송'}
        </button>
      </div>
    </div>
  )
}
