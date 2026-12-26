import DiscordLink from './DiscordLink'
import PageHeading from '../components/PageHeading'
import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  changePassword,
  confirmEmailVerification,
  requestEmailVerification,
  updateProfile,
} from '../services/authApi'
import { listFonts } from '../services/fontApi'
import { BUILT_IN_FONTS, fontFamilyValue, injectBuiltinFontStylesheet } from '../services/fontPreferences'
import { listProfileMiniAppDocuments } from '../services/miniAppsApi'
import { getNotificationPreferences, updateNotificationPreferences } from '../services/notificationApi'
import {
  readPushEnvironment,
  rebindExistingSubscription,
  resolvePushState,
  subscribeToPush,
  unsubscribeFromPush,
  type PushUiState,
} from '../services/webPush'
import { useAuth } from '../contexts/useAuth'
import { DISCORD_STATUS_KEY, useDiscordStatus } from '../hooks/useDiscordStatus'
import { showToast } from '../components/common/Toast'
import { PASSWORD_PATTERN, PASSWORD_MESSAGE, PASSWORD_TOO_LONG_MESSAGE, isPasswordTooLong } from '../utils/passwordPolicy'
import { getClubRoom } from '../services/siteSettingsApi'
import { canSeeClubRoom } from '../utils/roleAccess'
import { usePermissions } from '../contexts/usePermissions'
import SettingsSection from '../components/common/SettingsSection'
import ProfileEditor from './members/ProfileEditor'
import WithdrawSection from './WithdrawSection'
import { fieldErrorProps } from '../utils/fieldError'
const SETTINGS_LINKS = [
  ['settings-profile', '회원 정보'],
  ['settings-customize', '프로필 꾸미기'],
  ['settings-notifications', '알림'],
  ['settings-email', '이메일'],
  ['settings-discord', '디스코드'],
  ['settings-password', '비밀번호'],
  ['settings-miniapps', '미니앱 저장공간'],
]
const NOTIFICATION_CATEGORIES = [
  { key: 'commentOnPost', label: '내 글의 새 댓글', description: '내가 쓴 게시글에 댓글이 달리면 알려드립니다.' },
  { key: 'replyOnComment', label: '내 댓글의 답글', description: '내가 쓴 댓글에 답글이 달리면 알려드립니다.' },
  { key: 'noticeCreated', label: '새 공지사항', description: '새로운 공지가 등록되면 알려드립니다.' },
  { key: 'externalInvite', label: '초대 알림', description: '다른 회원이 보낸 초대를 알려드립니다.' },
  { key: 'communityPostRestored', label: '글 복원 안내', description: '내 글이 삭제 보관함에서 복원되면 알려드립니다.' },
  { key: 'communityPostDeleted', label: '글 삭제 안내', description: '내 글이 관리자에 의해 삭제되면 알려드립니다.' },
  { key: 'recruitApplication', label: '새 지원서 (관리자)', description: '새 지원서가 도착하면 알려드립니다.' },
  { key: 'emailWeeklyDigest', label: '주간 소식 메일', description: '매주 월요일 아침 8시에 이번 주 일정·공지·스터디 요약을 메일로 보냅니다. 기본은 꺼짐입니다.' },
]

function NotificationToggle({ checked, onChange, label, description, disabled }: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  description: string
  disabled?: boolean
}) {
  return (
    <label className="flex items-start justify-between gap-4 rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] p-3">
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-[var(--app-text)]">{label}</span>
        <span className="mt-0.5 block text-xs leading-5 text-[var(--app-subtle)]">{description}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]/40 disabled:cursor-not-allowed disabled:opacity-45 ${
          checked ? 'bg-[var(--app-accent)]' : 'bg-[var(--app-hairline-strong)]'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-[var(--app-surface-elevated)] ring-1 ring-[var(--app-hairline)] transition ${
            checked ? 'translate-x-5' : 'translate-x-1'
          }`}
        />
      </button>
    </label>
  )
}

const PUSH_STATE_COPY: Record<PushUiState, string> = {
  unsupported: '이 브라우저에서는 알림을 받을 수 없습니다.',
  'ios-install': '홈 화면에 추가한 뒤에 켤 수 있습니다. 공유 버튼에서 "홈 화면에 추가"를 고르고, 추가된 앱에서 다시 열어 주세요.',
  denied: '브라우저에서 알림이 차단되어 있습니다. 브라우저 설정에서 이 사이트의 알림을 허용해 주세요.',
  on: '이 기기로 알림을 받고 있습니다.',
  off: '이 기기로 알림을 받습니다. 켜면 브라우저가 권한을 물어봅니다.',
}

// Per-device push opt-in. The state comes from the browser (permission + real subscription), not
// from a stored flag, so it cannot drift. Permission is only requested from the toggle click.
function PushNotificationCard({ helperTextClass }: { helperTextClass: string }) {
  const { user } = useAuth()
  const memberId = user?.id
  const [state, setState] = useState<PushUiState | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = async () => setState(resolvePushState(await readPushEnvironment(memberId)))

  useEffect(() => {
    let mounted = true
    rebindExistingSubscription(memberId)
      .then(() => readPushEnvironment(memberId))
      .then((env) => { if (mounted) setState(resolvePushState(env)) })
    return () => { mounted = false }
  }, [memberId])

  const handleToggle = async (next: boolean) => {
    if (busy) return
    setBusy(true)
    try {
      if (next) {
        const result = await subscribeToPush(memberId)
        if (result.status === 'subscribed') {
          showToast({ message: '이 기기에서 알림을 켰습니다.', tone: 'success' })
        } else if (result.status === 'denied') {
          showToast({ message: '브라우저에서 알림 권한이 차단되어 있습니다. 브라우저 설정에서 허용해 주세요.', tone: 'error' })
        } else if (result.status === 'error') {
          showToast({ message: result.message, tone: 'error' })
        }
      } else {
        await unsubscribeFromPush(memberId)
        showToast({ message: '이 기기에서 알림을 껐습니다.', tone: 'success' })
      }
    } finally {
      await refresh()
      setBusy(false)
    }
  }

  if (!state) return null
  return (
    <div className="space-y-2">
      <NotificationToggle
        label="이 기기에서 알림 받기"
        description={PUSH_STATE_COPY[state]}
        checked={state === 'on'}
        disabled={busy || state === 'unsupported' || state === 'ios-install' || state === 'denied'}
        onChange={handleToggle}
      />
      <p className={helperTextClass}>알림 종류별 수신 여부는 아래에서 조정할 수 있습니다.</p>
    </div>
  )
}

function ClubRoomSection({ cardClass, helperTextClass }: { cardClass: string; helperTextClass: string }) {
  const [doorCode, setDoorCode] = useState<string | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let mounted = true
    getClubRoom()
      .then((data) => { if (mounted) setDoorCode(data?.doorCode || '') })
      .catch(() => { if (mounted) setError('동아리방 정보를 불러오지 못했습니다.') })
    return () => { mounted = false }
  }, [])

  return (
    <div className={`${cardClass}`}>
      <h3 className="text-base font-bold">동아리방</h3>
      <p className={helperTextClass}>동아리방 출입 비밀번호는 회원에게만 표시됩니다. 외부에 공유하지 마세요.</p>
      {error && <p role="alert" className="ui-error mt-2">{error}</p>}
      {!error && doorCode !== null && (
        doorCode === '' ? (
          <p className="mt-3 text-sm font-semibold text-[var(--app-subtle)]">아직 등록된 비밀번호가 없습니다.</p>
        ) : (
          <div className="mt-3 flex items-center gap-3">
            <span className="rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] px-4 py-2 font-mono text-lg font-bold tracking-[0.2em] text-[var(--app-text)]">
              {revealed ? doorCode : '•'.repeat(Math.max(doorCode.length, 4))}
            </span>
            <button
              type="button"
              onClick={() => setRevealed((value) => !value)}
              className="apple-action-secondary inline-flex h-9 items-center px-3.5 text-[13px]"
            >
              {revealed ? '가리기' : '보기'}
            </button>
          </div>
        )
      )}
    </div>
  )
}

function NotificationPreferencesSection({ cardClass, helperTextClass, primaryBtnClass }: {
  cardClass: string
  helperTextClass: string
  primaryBtnClass: string
}) {
  const [prefs, setPrefs] = useState<Record<string, boolean> | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState('')
  // Only the switches the member touched are sent, so a tab opened before an unsubscribe link
  // or a change elsewhere cannot write its stale copy of the other switches back.
  const [changed, setChanged] = useState<Record<string, boolean>>({})

  useEffect(() => {
    let mounted = true
    getNotificationPreferences()
      .then((data) => { if (mounted) { setPrefs(data); setLoading(false) } })
      .catch((err) => {
        if (mounted) { setLoadError(err?.message || '알림 설정을 불러오지 못했습니다.'); setLoading(false) }
      })
    return () => { mounted = false }
  }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!prefs || Object.keys(changed).length === 0) return
    setSaving(true)
    try {
      const updated = await updateNotificationPreferences(changed)
      setPrefs(updated)
      setChanged({})
      showToast({ message: '알림 설정이 저장되었습니다.', tone: 'success' })
    } catch (err) {
      showToast({ message: err?.message || '알림 설정 저장 중 오류가 발생했습니다.', tone: 'error' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className={`${cardClass} space-y-5`}>
      <div>
        <h3 className="text-base font-bold">알림 설정</h3>
        <p className={helperTextClass}>받고 싶은 알림 종류를 선택할 수 있습니다. 끈 항목은 더 이상 받지 않습니다.</p>
      </div>

      <PushNotificationCard helperTextClass={helperTextClass} />

      {loading && <p className={helperTextClass}>알림 설정을 불러오는 중...</p>}
      {loadError && <p className="ui-error">{loadError}</p>}

      {!loading && !loadError && prefs && (
        <>
          <div className="space-y-2">
            {NOTIFICATION_CATEGORIES.map((category) => (
              <NotificationToggle
                key={category.key}
                label={category.label}
                description={category.description}
                checked={Boolean(prefs[category.key])}
                disabled={saving}
                onChange={(next) => {
                  setPrefs((prev) => ({ ...prev, [category.key]: next }))
                  setChanged((prev) => ({ ...prev, [category.key]: next }))
                }}
              />
            ))}
          </div>

          <button type="submit" className={primaryBtnClass} disabled={saving}>
            {saving ? '저장 중...' : '알림 설정 저장'}
          </button>
        </>
      )}
    </form>
  )
}

export default function ChangePassword({ onBack }: { onBack: () => void }) {
  const { user, refreshUser, setUser, clearSession } = useAuth()
  const { permissions } = usePermissions()
  const [profileDraft, setProfileDraft] = useState<Record<string, string>>({})
  const [verificationCode, setVerificationCode] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [profileMessage, setProfileMessage] = useState('')
  const [emailMessage, setEmailMessage] = useState('')
  // One error per card, shown beside the button that caused it: the page is several screens
  // long, and a single banner at the top was off-screen for the e-mail and password forms.
  const [profileError, setProfileError] = useState('')
  const [emailError, setEmailError] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordErrorField, setPasswordErrorField] = useState('')
  const failPassword = (message: string, field = '') => { setPasswordError(message); setPasswordErrorField(field) }
  const passwordInvalid = (field: string) => Boolean(passwordError) && passwordErrorField === field
  const [loadingAction, setLoadingAction] = useState('')
  const [fonts, setFonts] = useState([])
  const [miniAppDocuments, setMiniAppDocuments] = useState({ worldcup: [], tier: [] })

  useEffect(() => {
    let mounted = true
    listFonts()
      .then((data) => { if (mounted) setFonts(data) })
      .catch(() => { if (mounted) setFonts([]) })
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    if (!user?.studentId) {
      return undefined
    }

    let mounted = true
    Promise.allSettled([
      listProfileMiniAppDocuments('worldcup'),
      listProfileMiniAppDocuments('tier'),
    ])
      .then(([worldcup, tier]) => {
        if (!mounted) return
        setMiniAppDocuments({
          worldcup: worldcup.status === 'fulfilled' && Array.isArray(worldcup.value) ? worldcup.value : [],
          tier: tier.status === 'fulfilled' && Array.isArray(tier.value) ? tier.value : [],
        })
      })

    return () => { mounted = false }
  }, [user?.studentId])

  const profileForm = {
    phone: profileDraft.phone ?? user?.phone ?? '',
    aspiration: profileDraft.aspiration ?? user?.aspiration ?? '',
    selectedFontValue: profileDraft.selectedFontValue ?? user?.selectedBuiltinFontKey ?? user?.selectedFontId ?? '',
  }
  const selectableFonts = [...BUILT_IN_FONTS, ...fonts]
  const selectedFont = selectableFonts.find((font) => String(font.id) === String(profileForm.selectedFontValue))
  // The picker previews a font the visitor has not applied yet, so its stylesheet
  // is not loaded site-wide — fetch just the previewed one on demand.
  useEffect(() => {
    injectBuiltinFontStylesheet(profileForm.selectedFontValue)
  }, [profileForm.selectedFontValue])
  const passwordChecks = [
    { label: '8자 이상', ok: newPassword.length >= 8 },
    { label: '영문 포함', ok: /[A-Za-z]/.test(newPassword) },
    { label: '숫자 포함', ok: /\d/.test(newPassword) },
    { label: '특수문자 포함', ok: /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(newPassword) },
    { label: '공백 없음', ok: newPassword.length > 0 && !/\s/.test(newPassword) },
  ]

  // DESIGN.md: inputs 44 high r8 with a 1px line (16px text on phones), pill buttons 44 high 14/700,
  // cards r8 with a 1px line and 20 inside, no shadows; --app-* tokens only so dark mode needs no overrides.
  const frameClass = 'min-w-0'
  const controlClass = 'ui-field w-full'
  const inputClass = controlClass
  const textareaClass = `min-h-30 resize-y leading-relaxed ${controlClass}`
  const queryClient = useQueryClient()
  const discord = useDiscordStatus()
  const btnClass = 'apple-action-secondary inline-flex h-11 items-center justify-center px-5 text-sm disabled:cursor-not-allowed disabled:opacity-45'
  const primaryBtnClass = 'apple-action-primary inline-flex h-11 items-center justify-center px-5 text-sm disabled:cursor-not-allowed disabled:opacity-45'
  const cardClass = 'rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] p-5 text-[var(--app-text)]'
  const fieldCardClass = 'min-w-0'
  const helperTextClass = 'text-[13px] leading-5 text-[var(--app-muted)]'
  // Tool-page title. `!` because the shared .page-heading > h1.page-title rule sits outside Tailwind's layers.
  const titleClass = 'text-[length:clamp(1.75rem,3vw,2.75rem)]! leading-[1.2]! font-bold'
  const miniAppProfiles = [
    {
      key: 'worldcup',
      label: 'COMS 월드컵',
      description: '내가 만든 월드컵과 플레이 결과',
      href: 'https://coms.kw.ac.kr/worldcup/',
      documents: miniAppDocuments.worldcup,
    },
    {
      key: 'tier',
      label: 'COMS 티어표',
      description: '내가 만든 티어표와 저장한 결과',
      href: 'https://coms.kw.ac.kr/tier/',
      documents: miniAppDocuments.tier,
    },
  ]

  const resetMessages = () => {
    setProfileError('')
    setEmailError('')
    setPasswordError('')
    setProfileMessage('')
    setEmailMessage('')
  }

  const handleProfileSubmit = async (e) => {
    e.preventDefault()
    resetMessages()
    setLoadingAction('profile')

    try {
      const updated = await updateProfile({
        phone: profileForm.phone.trim() || null,
        aspiration: profileForm.aspiration.trim() || null,
        // Interests are not sent: the server keeps what signup stored, and the profile's own
        // interests are edited under 프로필 꾸미기.
        selectedFontId: profileForm.selectedFontValue && !String(profileForm.selectedFontValue).startsWith('b:')
          ? Number(profileForm.selectedFontValue)
          : null,
        selectedBuiltinFontKey: String(profileForm.selectedFontValue).startsWith('b:')
          ? profileForm.selectedFontValue
          : null,
      })
      setUser(updated)
      setProfileDraft({})
      setProfileMessage('회원 정보가 저장되었습니다.')
      showToast({ message: '회원 정보가 저장되었습니다.', tone: 'success' })
    } catch (err) {
      setProfileError(err.message || '회원 정보 저장 중 오류가 발생했습니다.')
    } finally {
      setLoadingAction('')
    }
  }

  const handleRequestEmailCode = async () => {
    resetMessages()
    setLoadingAction('emailRequest')

    try {
      const result = await requestEmailVerification()
      setEmailMessage(result.message || '인증코드를 이메일로 보냈습니다.')
      await refreshUser()
    } catch (err) {
      setEmailError(err.message || '이메일 인증코드 요청 중 오류가 발생했습니다.')
    } finally {
      setLoadingAction('')
    }
  }

  const handleConfirmEmailCode = async (e) => {
    e.preventDefault()
    resetMessages()

    if (!/^\d{6}$/.test(verificationCode.trim())) {
      setEmailError('인증코드는 숫자 6자리로 입력해주세요.')
      return
    }

    setLoadingAction('emailConfirm')
    try {
      const result = await confirmEmailVerification(verificationCode.trim())
      setEmailMessage(result.message || '이메일 인증이 완료되었습니다.')
      setVerificationCode('')
      // The Discord section was waiting for this.
      void queryClient.invalidateQueries({ queryKey: DISCORD_STATUS_KEY })
      await refreshUser()
    } catch (err) {
      setEmailError(err.message || '이메일 인증 중 오류가 발생했습니다.')
    } finally {
      setLoadingAction('')
    }
  }

  const handlePasswordSubmit = async (e) => {
    e.preventDefault()
    resetMessages()

    if (!PASSWORD_PATTERN.test(newPassword)) {
      failPassword(PASSWORD_MESSAGE, 'new-password')
      return
    }
    if (isPasswordTooLong(newPassword)) {
      failPassword(PASSWORD_TOO_LONG_MESSAGE, 'new-password')
      return
    }
    if (newPassword !== confirmPassword) {
      failPassword('새 비밀번호가 일치하지 않습니다.', 'confirm-password')
      return
    }

    setLoadingAction('password')
    try {
      await changePassword(currentPassword, newPassword)
      // A password change bumps the token version and revokes every refresh session
      // (AuthService.changePassword), this device's included, so the session is already over.
      // Say so and hand over to the login screen rather than leave a signed-in page whose next
      // request fails with "로그인이 만료되었습니다".
      showToast({ message: '비밀번호가 변경되었습니다. 새 비밀번호로 다시 로그인해주세요.', tone: 'success' })
      clearSession()
    } catch (err) {
      const message = err.message || '비밀번호 변경 중 오류가 발생했습니다.'
      failPassword(message, message.includes('현재 비밀번호') ? 'current-password' : '')
    } finally {
      setLoadingAction('')
    }
  }

  return (
    // A form page: 960px wide (DESIGN.md --w-form), the page header on the page itself, not in a panel.
    <div className="mx-auto w-full max-w-240">
        <section className="text-[var(--app-text)]">
          <PageHeading>계정 설정</PageHeading>

          {/* Phones keep the single column; from 1024px the section list stays beside the content. */}
          <div className="lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-10">
          <nav aria-label="설정 바로가기" className="hidden lg:block">
            <ul className="sticky top-24 mt-4 space-y-1">
              {SETTINGS_LINKS.filter(([id]) => id !== 'settings-discord' || discord.listed).map(([id, label]) => (
                <li key={id}>
                  <a href={`#${id}`} className="flex min-h-9 items-center rounded-lg px-3 text-sm font-semibold text-[var(--app-muted)] transition hover:bg-[var(--app-surface-soft)] hover:text-[var(--app-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)]">{label}</a>
                </li>
              ))}
              <li><Link to="/dues" className="flex min-h-9 items-center rounded-lg px-3 text-sm font-semibold text-[var(--app-muted)] transition hover:bg-[var(--app-surface-soft)] hover:text-[var(--app-text)]">회비 현황</Link></li>
              {/* Leaving the club is last, after every everyday link. */}
              <li><a href="#settings-withdraw" className="flex min-h-9 items-center rounded-lg px-3 text-sm font-semibold text-[var(--app-muted)] transition hover:bg-[var(--app-surface-soft)] hover:text-[var(--app-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)]">회원 탈퇴</a></li>
            </ul>
          </nav>
          <div className="min-w-0">

          <SettingsSection id="settings-profile" title="회원 정보">
          <form onSubmit={handleProfileSubmit} className={`${cardClass} space-y-5`}>
            <div>
              <h3 className="text-base font-bold">회원 정보</h3>
              <p className={helperTextClass}>연락처와 사이트 글꼴을 바꿀 수 있습니다.</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className={fieldCardClass}>
                <label className="mb-1.5 block text-sm font-semibold text-[var(--app-text)]">이름</label>
                <div className={frameClass}>
                  <input value={user?.name || ''} className={inputClass} disabled />
                </div>
              </div>
              <div className={fieldCardClass}>
                <label className="mb-1.5 block text-sm font-semibold text-[var(--app-text)]">학번</label>
                <div className={frameClass}>
                  <input value={user?.studentId || ''} className={inputClass} disabled />
                </div>
              </div>
            </div>

            <div className={fieldCardClass}>
              <label className="mb-1.5 block text-sm font-semibold text-[var(--app-text)]">전화번호</label>
              <div className={frameClass}>
                <input
                  value={profileForm.phone}
                  onChange={(e) => setProfileDraft((prev) => ({ ...prev, phone: e.target.value }))}
                  placeholder="01012345678"
                  autoComplete="tel"
                  maxLength={20}
                  className={inputClass}
                />
              </div>
            </div>

            <div className={fieldCardClass}>
              <label htmlFor="account-font-select" className="mb-1.5 block text-sm font-semibold text-[var(--app-text)]">사이트 폰트</label>
              <div className={frameClass}>
                <select
                  id="account-font-select"
                  value={profileForm.selectedFontValue}
                  onChange={(e) => setProfileDraft((prev) => ({ ...prev, selectedFontValue: e.target.value }))}
                  className={inputClass}
                >
                  <option value="">기본 고딕체</option>
                  {selectableFonts.map((font) => (
                    <option key={font.id} value={font.id}>{font.name}</option>
                  ))}
                </select>
              </div>
              <p
                data-testid="account-font-preview"
                className="mt-3 rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] px-4 py-3 text-base text-[var(--app-text)]"
                style={{ fontFamily: fontFamilyValue(selectedFont) }}
              >
                한글 English 123 · 선택한 폰트 미리보기
              </p>
            </div>

            <div className={fieldCardClass}>
              <label className="mb-1.5 block text-sm font-semibold text-[var(--app-text)]">포부</label>
              <div className={frameClass}>
                <textarea
                  value={profileForm.aspiration}
                  onChange={(e) => setProfileDraft((prev) => ({ ...prev, aspiration: e.target.value }))}
                  placeholder="COM's에서 해보고 싶은 활동이나 목표를 적어주세요"
                  maxLength={2000}
                  className={textareaClass}
                />
              </div>
            </div>

            {profileMessage && <div className="text-sm text-[var(--app-accent-text)]">{profileMessage}</div>}
            {profileError && <div role="alert" className="ui-error">{profileError}</div>}

            <button type="submit" className={primaryBtnClass} disabled={loadingAction === 'profile'}>
              {loadingAction === 'profile' ? '저장 중...' : '회원 정보 저장'}
            </button>
          </form>
          {canSeeClubRoom(permissions) && (
            <ClubRoomSection cardClass={cardClass} helperTextClass={helperTextClass} />
          )}
          </SettingsSection>

          <SettingsSection id="settings-customize" title="프로필 꾸미기">
            <div className={cardClass}>
              <ProfileEditor />
            </div>
          </SettingsSection>

          <SettingsSection id="settings-notifications" title="알림">
          <NotificationPreferencesSection
            cardClass={cardClass}
            helperTextClass={helperTextClass}
            primaryBtnClass={primaryBtnClass}
          />
          </SettingsSection>

          <SettingsSection id="settings-email" title="이메일" needsAction={user && !user.emailVerified ? '미인증' : ''}>
          <div className={cardClass}>
            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-semibold">이메일 인증</h3>
                <p className="text-sm text-[var(--app-muted)]">{user?.email || '-'}</p>
                <p className={helperTextClass}>인증이 필요한 기능을 쓰기 전에 이메일 상태를 확인합니다.</p>
              </div>
              <span className={`inline-flex h-6 w-fit items-center rounded-full border px-2.5 text-xs font-semibold ${user?.emailVerified ? 'border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] text-[var(--app-accent-text)]' : 'border-[var(--verdict-wrong)] text-[var(--verdict-wrong)]'}`}>
                {user?.emailVerified ? '인증 완료' : '미인증'}
              </span>
            </div>

            {!user?.emailVerified && (
              <form onSubmit={handleConfirmEmailCode} className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
                <div className={frameClass}>
                  <input
                    value={verificationCode}
                    onChange={(e) => setVerificationCode(e.target.value)}
                    placeholder="6자리 인증코드"
                    inputMode="numeric"
                    maxLength={6}
                    className={inputClass}
                  />
                </div>
                <button type="button" onClick={handleRequestEmailCode} className={btnClass} disabled={loadingAction === 'emailRequest'}>
                  {loadingAction === 'emailRequest' ? '발송 중...' : '코드 받기'}
                </button>
                <button type="submit" className={btnClass} disabled={loadingAction === 'emailConfirm'}>
                  {loadingAction === 'emailConfirm' ? '확인 중...' : '인증 확인'}
                </button>
              </form>
            )}

            {emailMessage && <div className="mt-3 text-sm text-[var(--app-accent-text)]">{emailMessage}</div>}
            {emailError && <div role="alert" className="ui-error mt-3">{emailError}</div>}
          </div>
          </SettingsSection>

          <DiscordLink cardClass={cardClass} helperTextClass={helperTextClass} primaryBtnClass={primaryBtnClass} />

          <SettingsSection id="settings-password" title="비밀번호">
          <form onSubmit={handlePasswordSubmit} className={`${cardClass} space-y-5`}>
            <div>
              <h3 className="font-semibold">비밀번호 변경</h3>
              <p className={helperTextClass}>변경하면 이 기기를 포함한 모든 기기에서 로그아웃되며, 새 비밀번호로 다시 로그인해야 합니다.</p>
            </div>
            <div className={fieldCardClass}>
              <label htmlFor="current-password" className="mb-1.5 block text-sm font-semibold text-[var(--app-text)]">현재 비밀번호</label>
              <div className={frameClass}>
                <input
                  id="current-password"
                  type="password"
                  value={currentPassword}
                  {...fieldErrorProps(passwordInvalid('current-password'), 'password-error')}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="현재 비밀번호를 입력하세요"
                  autoComplete="current-password"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className={fieldCardClass}>
                <label htmlFor="new-password" className="mb-1.5 block text-sm font-semibold text-[var(--app-text)]">새 비밀번호</label>
                <div className={frameClass}>
                  <input
                    id="new-password"
                    type="password"
                    value={newPassword}
                    {...fieldErrorProps(passwordInvalid('new-password'), 'password-error')}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="8자 이상, 영문·숫자·특수문자 포함"
                    autoComplete="new-password"
                    className={inputClass}
                  />
                </div>
              </div>
              <div className={fieldCardClass}>
                <label htmlFor="confirm-password" className="mb-1.5 block text-sm font-semibold text-[var(--app-text)]">새 비밀번호 확인</label>
                <div className={frameClass}>
                  <input
                    id="confirm-password"
                    type="password"
                    value={confirmPassword}
                    {...fieldErrorProps(passwordInvalid('confirm-password'), 'password-error')}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="새 비밀번호를 다시 입력하세요"
                    autoComplete="new-password"
                    className={inputClass}
                  />
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] p-3">
              <p className="mb-2 text-xs font-semibold text-[var(--app-muted)]">비밀번호 조건</p>
              <div className="flex flex-wrap gap-2">
                {passwordChecks.map((check) => (
                  <span
                    key={check.label}
                    className={`inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold ${
                      check.ok ? 'bg-[var(--app-accent-soft)] text-[var(--app-accent-text)]' : 'bg-[var(--app-surface-soft)] text-[var(--app-muted)]'
                    }`}
                  >
                    {check.ok ? '✓ ' : ''}{check.label}
                  </span>
                ))}
              </div>
            </div>

            {passwordError && <div id="password-error" role="alert" className="ui-error">{passwordError}</div>}

            <button type="submit" className={btnClass} disabled={loadingAction === 'password'}>
              {loadingAction === 'password' ? '변경 중...' : '비밀번호 변경'}
            </button>

            <p className={helperTextClass}>
              비밀번호는 8자 이상, 영문·숫자·특수문자를 모두 포함해야 하며 공백은 사용할 수 없습니다.
            </p>
          </form>
          </SettingsSection>
          <SettingsSection id="settings-miniapps" title="미니앱 저장공간">
          <div className={cardClass}>
            <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h3 className="text-base font-bold">미니앱 저장함</h3>
                <p className={helperTextClass}>월드컵과 티어표에서 저장한 템플릿·결과를 COMS 계정 기준으로 모아봅니다.</p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {miniAppProfiles.map((profile) => {
                const sharedCount = profile.documents.filter((document) => document.shared).length
                return (
                  <a
                    key={profile.key}
                    href={profile.href}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] p-4 text-left transition hover:border-[var(--app-accent-border)]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-[var(--app-accent-text)]">{profile.label}</p>
                        <p className="mt-1 text-xs font-semibold leading-5 text-[var(--app-subtle)]">{profile.description}</p>
                      </div>
                      <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-[var(--app-accent-soft)] px-2.5 text-xs font-semibold text-[var(--app-accent-text)]">
                        {profile.documents.length}개
                      </span>
                    </div>
                    <p className="mt-3 text-xs font-semibold text-[var(--app-muted)]">공유 중 {sharedCount}개</p>
                    <div className="mt-3 space-y-1">
                      {profile.documents.slice(0, 2).map((document) => (
                        <p key={`${document.contentType}-${document.contentId}`} className="truncate text-sm font-semibold text-[var(--app-text)]">
                          {document.contentType === 'result' ? '결과' : '템플릿'} · {document.title}
                        </p>
                      ))}
                      {profile.documents.length === 0 && (
                        <p className="text-sm font-semibold text-[var(--app-subtle)]">아직 저장한 항목이 없습니다.</p>
                      )}
                    </div>
                  </a>
                )
              })}
            </div>
          </div>

          </SettingsSection>

          <SettingsSection id="settings-withdraw" title="회원 탈퇴">
            <WithdrawSection cardClass={cardClass} helperTextClass={helperTextClass} />
          </SettingsSection>
          </div>
          </div>

        </section>
    </div>
  )
}
