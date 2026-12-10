import PageHeading from '../components/PageHeading'
import { useState } from 'react'
import { ArrowLeft, KeyRound, LogIn, Mail, RotateCcw, UserPlus, type LucideIcon } from 'lucide-react'
import {
  confirmPasswordReset,
  loginUser,
  requestPasswordReset,
  requestSignupEmailVerification,
} from '../services/authApi'
import { useAuth } from '../contexts/useAuth'
import { getLogoAsset } from '../utils/logoAssets'
import { EmailVerifyStep } from '../components/EmailVerifyStep'
import { PASSWORD_PATTERN, PASSWORD_MESSAGE, PASSWORD_TOO_LONG_MESSAGE, isPasswordTooLong } from '../utils/passwordPolicy'
import { fieldErrorProps } from '../utils/fieldError'
import { useScrollReveal } from '../hooks/useScrollReveal'

const panelClass =
  'appearance-auth-panel rounded-lg border border-black/10 bg-white/86 p-5 text-[#1d1d1f] shadow-[0_24px_70px_rgba(0,0,0,0.1)] backdrop-blur-xl sm:p-8'
// Fields and the primary button now draw their own border and pill shape, so the old 1px frame wrapper only adds a square outline.
const frameClass = ''
const inputClass =
  'ui-field w-full min-w-0 placeholder:text-[var(--app-subtle)]'
const btnClass =
  'apple-action-primary flex min-h-12 w-full items-center justify-center gap-2 px-4 text-base disabled:cursor-not-allowed disabled:opacity-60'
const linkButtonClass =
  'w-full rounded-full border border-black/10 bg-white/70 px-4 py-2 text-center font-semibold text-[var(--app-accent-text)] transition hover:bg-white sm:w-auto sm:border-0 sm:bg-transparent sm:px-0 sm:py-0 sm:text-left'

const emptyResetForm = {
  email: '',
  code: '',
  newPassword: '',
  newPasswordConfirm: '',
}

function TextInput({ id, label, value, onChange, type = 'text', placeholder, autoComplete, inputMode, invalid = false, errorId = '' }: {
  id: string
  label: string
  value: string
  onChange: React.ChangeEventHandler<HTMLInputElement>
  type?: string
  placeholder?: string
  autoComplete?: string
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode']
  invalid?: boolean
  errorId?: string
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm text-[var(--theme-body-muted)]/90">{label}</label>
      <div className={frameClass}>
        <input
          id={id}
          type={type}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          autoComplete={autoComplete}
          inputMode={inputMode}
          className={inputClass}
          {...fieldErrorProps(invalid, errorId)}
        />
      </div>
    </div>
  )
}

function ActionButton({ children, icon: Icon, loading = false, ...props }: {
  children: React.ReactNode
  icon?: LucideIcon
  loading?: boolean
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <div className={frameClass}>
      <button type="submit" className={btnClass} disabled={loading} {...props}>
        {Icon && <Icon size={16} aria-hidden="true" />}
        <span>{children}</span>
      </button>
    </div>
  )
}

export default function Login({ onCancel, onSuccess, goSignup }: {
  onCancel: () => void
  onSuccess: () => void
  goSignup: () => void
}) {
  const { user, login } = useAuth()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(false)
  const [step, setStep] = useState('login')
  useScrollReveal([step])
  const [verifyStudentId, setVerifyStudentId] = useState('')
  const [verifyError, setVerifyError] = useState('')
  const [resetForm, setResetForm] = useState(emptyResetForm)
  const [resetRequested, setResetRequested] = useState(false)
  const [resetMessage, setResetMessage] = useState('')
  const [resetError, setResetError] = useState('')
  const [resetErrorField, setResetErrorField] = useState('')
  const failReset = (message: string, field = '') => { setResetError(message); setResetErrorField(field) }
  const resetInvalid = (field: string) => Boolean(resetError) && resetErrorField === field
  const [resetLoading, setResetLoading] = useState(false)

  const isVerifyStep = step === 'verify'
  const isResetStep = step === 'reset'

  // A member who is already signed in has nothing to fill in here (a bookmarked /login). They
  // are told so and offered the way on, rather than redirected: the admin 화면 점검 tab opens
  // this page on purpose to check the form while signed in. Not shown mid-login — `login()`
  // sets the user before the submit handler has left the page.
  const alreadySignedIn = Boolean(user) && !loading && step === 'login'

  const stepTitle = isVerifyStep ? '이메일 인증' : isResetStep ? '비밀번호 찾기' : 'KW COM\'s 로그인'
  const stepDescription = isVerifyStep
    ? '가입하신 이메일로 발송된 인증코드를 입력해주세요.'
    : isResetStep
      ? '가입 이메일로 인증코드를 받아 새 비밀번호를 설정하세요.'
      : '동아리 계정으로 로그인하세요.'

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setNotice('')

    const trimmedIdentifier = identifier.trim()
    const submittedPassword = password

    if (!trimmedIdentifier || !submittedPassword) {
      setError('아이디와 비밀번호를 모두 입력해주세요.')
      return
    }

    setLoading(true)
    try {
      const data = await loginUser({ identifier: trimmedIdentifier, password: submittedPassword, rememberMe })
      await login(data)
      onSuccess()
    } catch (err) {
      const msg = err.message || '로그인 중 오류가 발생했습니다.'
      if (msg.includes('이메일 인증')) {
        setVerifyStudentId(trimmedIdentifier)
        try {
          await requestSignupEmailVerification(trimmedIdentifier)
        } catch {
          // 429 cooldown: existing code still valid; other errors: user can resend when ready
        }
        setStep('verify')
        setVerifyError('')
      } else {
        setError(msg)
      }
    } finally {
      setLoading(false)
    }
  }

  const handleVerified = async () => {
    setLoading(true)
    setVerifyError('')
    try {
      const data = await loginUser({ identifier: verifyStudentId, password, rememberMe })
      await login(data)
      onSuccess()
    } catch (err) {
      // Stay on verify step: verification succeeded, login failure is likely transient.
      setVerifyError(err.message || '로그인 중 오류가 발생했습니다. 다시 시도해주세요.')
    } finally {
      setLoading(false)
    }
  }

  const openResetStep = () => {
    setStep('reset')
    setError('')
    setNotice('')
    setResetError('')
    setResetMessage('')
    setResetRequested(false)
    setResetForm((current) => ({
      ...emptyResetForm,
      email: identifier.includes('@') ? identifier.trim() : current.email,
    }))
  }

  const updateResetForm = (field) => (e) => {
    setResetForm((current) => ({ ...current, [field]: e.target.value }))
  }

  const requestResetCode = async () => {
    const email = resetForm.email.trim()

    if (!email) {
      failReset('가입 이메일을 입력해주세요.', 'resetEmail')
      return
    }
    if (!email.includes('@')) {
      failReset('올바른 이메일 형식이 아닙니다.', 'resetEmail')
      return
    }

    setResetLoading(true)
    setResetError('')
    try {
      const result = await requestPasswordReset({ email })
      setResetRequested(true)
      setResetMessage(result.message || '입력 정보와 일치하는 계정이 있다면 인증코드를 이메일로 보냈습니다.')
    } catch (err) {
      failReset(err.message || '인증코드 요청 중 오류가 발생했습니다.')
    } finally {
      setResetLoading(false)
    }
  }

  const confirmResetCode = async () => {
    const email = resetForm.email.trim()
    const code = resetForm.code.trim()
    const newPassword = resetForm.newPassword

    if (!/^\d{6}$/.test(code)) {
      failReset('인증코드는 숫자 6자리여야 합니다.', 'resetCode')
      return
    }
    if (!PASSWORD_PATTERN.test(newPassword)) {
      failReset(PASSWORD_MESSAGE, 'resetNewPassword')
      return
    }
    if (isPasswordTooLong(newPassword)) {
      failReset(PASSWORD_TOO_LONG_MESSAGE, 'resetNewPassword')
      return
    }
    if (newPassword !== resetForm.newPasswordConfirm) {
      failReset('새 비밀번호 확인이 일치하지 않습니다.', 'resetNewPasswordConfirm')
      return
    }

    setResetLoading(true)
    setResetError('')
    try {
      await confirmPasswordReset({ email, code, newPassword })
      setIdentifier(email)
      setPassword('')
      setStep('login')
      setResetForm(emptyResetForm)
      setResetRequested(false)
      setNotice('비밀번호가 재설정되었습니다. 새 비밀번호로 로그인해주세요.')
    } catch (err) {
      failReset(err.message || '비밀번호 재설정 중 오류가 발생했습니다.')
    } finally {
      setResetLoading(false)
    }
  }

  const handleResetSubmit = async (e) => {
    e.preventDefault()
    if (resetRequested) {
      await confirmResetCode()
    } else {
      await requestResetCode()
    }
  }

  const goBack = () => {
    if (isVerifyStep || isResetStep) {
      setStep('login')
      return
    }
    onCancel()
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-center sm:justify-start" data-reveal style={{ '--reveal-delay': '0ms' } as React.CSSProperties}>
        <button
          type="button"
          onClick={goBack}
          className="page-back inline-flex items-center gap-2 rounded-full border border-black/10 bg-white/80 px-4 py-2 text-sm font-semibold text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition hover:bg-white"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          {isVerifyStep || isResetStep ? '로그인으로 돌아가기' : '메인으로 돌아가기'}
        </button>
      </div>

      <div className="appearance-auth-frame rounded-lg bg-white/70 p-px shadow-[0_24px_70px_rgba(0,0,0,0.1)]">
        <section className={panelClass}>
          <div className="mb-5 flex flex-col items-center gap-3 text-center sm:mb-6 sm:flex-row sm:items-center sm:gap-4 sm:text-left" data-reveal style={{ '--reveal-delay': '80ms' } as React.CSSProperties}>
            <img src={getLogoAsset('COMs_logo_vec')} alt="KW COM's" className="h-10 w-10 flex-shrink-0 object-contain sm:h-12 sm:w-12" />
            <div className="min-w-0">
              <PageHeading className="text-lg font-bold leading-snug sm:text-xl">{stepTitle}</PageHeading>
              <p className="break-keep text-sm leading-5 text-[var(--theme-body-muted)]/85">{stepDescription}</p>
            </div>
          </div>

          {isVerifyStep ? (
            <div className="space-y-4" data-reveal style={{ '--reveal-delay': '160ms' } as React.CSSProperties}>
              {verifyError && <div role="alert" className="ui-error">{verifyError}</div>}
              <EmailVerifyStep studentId={verifyStudentId} onDone={handleVerified} />
            </div>
          ) : isResetStep ? (
            <form onSubmit={handleResetSubmit} className="space-y-4" data-reveal style={{ '--reveal-delay': '160ms' } as React.CSSProperties}>
              <TextInput
                id="resetEmail"
                invalid={resetInvalid('resetEmail')}
                errorId="reset-error"
                label="가입 이메일"
                type="email"
                value={resetForm.email}
                onChange={updateResetForm('email')}
                placeholder="가입한 이메일을 입력하세요"
                autoComplete="email"
              />

              {resetRequested && (
                <div className="space-y-4">
                  <div>
                    <TextInput
                      id="resetCode"
                      invalid={resetInvalid('resetCode')}
                      errorId="reset-error"
                      label="인증코드"
                      value={resetForm.code}
                      onChange={updateResetForm('code')}
                      placeholder="숫자 6자리"
                      autoComplete="one-time-code"
                      inputMode="numeric"
                    />
                    <p className="mt-2 text-xs text-[var(--theme-body-muted)]">
                      메일이 오지 않으면 스팸함·프로모션함을 확인해주세요. 1분 후 다시 요청할 수 있습니다.
                    </p>
                  </div>
                  <TextInput
                    id="resetNewPassword"
                    invalid={resetInvalid('resetNewPassword')}
                    errorId="reset-error"
                    label="새 비밀번호"
                    type="password"
                    value={resetForm.newPassword}
                    onChange={updateResetForm('newPassword')}
                    placeholder="영문+숫자+특수문자 8자 이상"
                    autoComplete="new-password"
                  />
                  <TextInput
                    id="resetNewPasswordConfirm"
                    invalid={resetInvalid('resetNewPasswordConfirm')}
                    errorId="reset-error"
                    label="새 비밀번호 확인"
                    type="password"
                    value={resetForm.newPasswordConfirm}
                    onChange={updateResetForm('newPasswordConfirm')}
                    placeholder="새 비밀번호를 다시 입력하세요"
                    autoComplete="new-password"
                  />
                </div>
              )}

              {resetMessage && <div role="status" className="text-sm text-[var(--app-accent-text)]">{resetMessage}</div>}
              {resetError && <div id="reset-error" role="alert" className="ui-error">{resetError}</div>}

              <ActionButton icon={resetRequested ? KeyRound : Mail} loading={resetLoading}>
                {resetLoading ? '처리 중...' : resetRequested ? '비밀번호 재설정' : '인증코드 받기'}
              </ActionButton>

              {resetRequested && (
                <button
                  type="button"
                  onClick={requestResetCode}
                  className="inline-flex w-full items-center justify-center gap-2 text-sm font-semibold text-[var(--theme-body-muted)]/90 underline sm:w-auto"
                  disabled={resetLoading}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  인증코드 다시 받기
                </button>
              )}
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4" data-reveal style={{ '--reveal-delay': '160ms' } as React.CSSProperties}>
              {alreadySignedIn && (
                <p role="status" className="rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] px-3 py-2.5 text-sm text-[var(--app-text)]">
                  이미 {user.name ? `${user.name}님으로 ` : ''}로그인되어 있습니다.{' '}
                  <button type="button" onClick={onSuccess} className="font-semibold text-[var(--app-accent-text)] underline underline-offset-2">
                    계속하기
                  </button>
                </p>
              )}
              <TextInput
                id="identifier"
                invalid={Boolean(error)}
                errorId="login-error"
                label="학번 또는 이메일"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="학번 또는 이메일을 입력하세요"
                autoComplete="username"
              />

              <TextInput
                id="password"
                invalid={Boolean(error)}
                errorId="login-error"
                label="비밀번호"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="비밀번호를 입력하세요"
                autoComplete="current-password"
              />

              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-[var(--theme-body-muted)]/90">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="size-4 accent-[var(--theme-accent)]"
                />
                자동 로그인
              </label>

              {notice && <div role="status" className="text-sm text-[var(--app-accent-text)]">{notice}</div>}
              {error && <div id="login-error" role="alert" className="ui-error">{error}</div>}

              <ActionButton icon={LogIn} loading={loading}>
                {loading ? '로그인 중...' : '로그인'}
              </ActionButton>

              <div className="flex flex-col gap-3 text-sm text-[var(--theme-body-muted)]/90 sm:flex-row sm:items-center sm:justify-between">
                <button type="button" onClick={goSignup} className={linkButtonClass}>
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <UserPlus size={14} aria-hidden="true" />
                    회원가입
                  </span>
                </button>

                <button type="button" onClick={openResetStep} className={linkButtonClass}>
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <KeyRound size={14} aria-hidden="true" />
                    비밀번호 찾기
                  </span>
                </button>
              </div>

              <p className="mt-4 text-xs leading-5 text-[var(--theme-body-muted)]/80">
                학번이 기억나지 않는 졸업생은 가입 이메일로 로그인하거나 비밀번호를 재설정할 수 있습니다.
              </p>
            </form>
          )}
        </section>
      </div>
    </div>
  )
}
