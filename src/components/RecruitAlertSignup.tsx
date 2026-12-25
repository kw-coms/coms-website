import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BellRing } from 'lucide-react'
import { subscribeRecruitAlert } from '../services/recruitApi'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** 모집이 열릴 때 메일로 알려 주는 신청. 로그인이 필요 없고, 확인 메일의 링크를 눌러야 신청이 끝난다. */
export default function RecruitAlertSignup({ heading }: { heading: string }) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [consent, setConsent] = useState(false)
  const [errors, setErrors] = useState<{ email?: string; consent?: string }>({})
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [serverError, setServerError] = useState('')

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const next: typeof errors = {}
    if (!EMAIL_PATTERN.test(email.trim())) next.email = '이메일 주소를 확인해주세요.'
    if (!consent) next.consent = '개인정보 수집·이용에 동의해주세요.'
    setErrors(next)
    setServerError('')
    if (Object.keys(next).length > 0) return
    setBusy(true)
    try {
      const result = await subscribeRecruitAlert({ email: email.trim(), name: name.trim(), consent })
      setDone(result?.message || '확인 메일을 보냈습니다. 몇 분 안에 도착합니다.')
    } catch (err) {
      setServerError(err instanceof Error && err.message ? err.message : '신청하지 못했습니다. 잠시 후 다시 시도해주세요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="recruit-alert-title" data-testid="recruit-alert" className="rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] p-5">
      <h2 id="recruit-alert-title" className="flex items-center gap-2 text-lg font-bold text-[var(--app-text)]">
        <BellRing size={18} aria-hidden="true" className="text-[var(--app-accent-text)]" />
        {heading}
      </h2>
      {done ? (
        <p role="status" className="mt-3 text-sm text-[var(--app-text)]">{done}</p>
      ) : (
        <form onSubmit={submit} noValidate className="mt-3 grid gap-3">
          <p className="text-sm text-[var(--app-muted)]">모집이 시작되면 메일로 한 번만 알려드립니다. 로그인은 필요 없습니다.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold text-[var(--app-text)]">
              이메일
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="email"
                aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'recruit-alert-email-error' : undefined}
                className="ui-field mt-1 w-full" />
              {errors.email && <span id="recruit-alert-email-error" role="alert" className="ui-error mt-1 block">{errors.email}</span>}
            </label>
            <label className="text-sm font-semibold text-[var(--app-text)]">
              이름 (선택)
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" className="ui-field mt-1 w-full" />
            </label>
          </div>
          <label className="flex items-start gap-2 text-sm text-[var(--app-text)]">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)}
              aria-invalid={Boolean(errors.consent)} aria-describedby={errors.consent ? 'recruit-alert-consent-error' : undefined} className="mt-1 size-4 shrink-0 accent-[var(--app-accent)]" />
            <span>
              모집 알림 발송을 위한 이메일(과 이름) 수집·이용에 동의합니다. 신청 1년 뒤 삭제하며, 메일의 링크로 언제든 삭제할 수 있습니다.{' '}
              <Link to="/privacy" className="font-semibold text-[var(--app-accent-text)] underline">개인정보처리방침</Link>
            </span>
          </label>
          {errors.consent && <p id="recruit-alert-consent-error" role="alert" className="ui-error -mt-1">{errors.consent}</p>}
          {serverError && <p role="alert" className="ui-error">{serverError}</p>}
          <div>
            <button type="submit" disabled={busy} className="apple-action-primary inline-flex min-h-11 items-center justify-center px-5 text-sm disabled:opacity-60">
              {busy ? '신청하는 중...' : '모집 알림 받기'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
