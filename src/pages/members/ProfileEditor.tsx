import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Check, Loader2, Plus, Trash2 } from 'lucide-react'
import { useAuth } from '../../contexts/useAuth'
import { showToast } from '../../components/common/Toast'
import { getMemberProfile, updateMyProfile, type MemberProfile, type ProfileLinkType, type ProfileUpdate } from '../../services/memberProfileApi'
import { queryKeys } from '../../services/queryKeys'
import {
  BIO_MAX, HEADLINE_MAX, MAX_FEATURED_BADGES, MAX_INTERESTS, MAX_LINKS, PROFILE_COLORS, PROFILE_INTERESTS, PROFILE_LINK_TYPES,
  badgeLabel, isHttpsUrl, memberProfilePath,
} from '../../utils/memberProfile'
import ProfileAvatar from './ProfileAvatar'

// DESIGN.md FormField: label 14/600 above, 6 to the input, inputs 44 high r8 with a 1px line
// (16px text on phones so iOS does not zoom), fields 20 apart; toggles are 32-high filter chips.
const fieldClass = 'min-w-0'
const labelClass = 'mb-1.5 flex items-baseline justify-between gap-3 text-sm font-semibold text-[var(--app-text)]'
const counterClass = 'text-[13px] font-normal tabular-nums text-[var(--app-subtle)]'
const controlClass = 'w-full rounded-lg border border-[var(--app-hairline-strong)] bg-[var(--app-surface)] px-3 text-base text-[var(--app-text)] outline-none placeholder:text-[var(--app-subtle)] focus:border-[var(--app-accent)] focus:ring-2 focus:ring-[var(--app-accent-border)] sm:text-sm'
const inputClass = `h-11 ${controlClass}`
const textareaClass = `min-h-30 resize-y py-2.5 leading-relaxed ${controlClass}`
const secondarySmallClass = 'apple-action-secondary inline-flex h-9 items-center justify-center gap-1.5 px-3.5 text-[13px]'
const toggleClass = (active: boolean) => `inline-flex h-8 items-center gap-1 rounded-full border px-3 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)] disabled:cursor-not-allowed disabled:opacity-45 ${active
  ? 'border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] text-[var(--app-accent-text)]'
  : 'border-[var(--app-hairline)] bg-[var(--app-surface-soft)] text-[var(--app-text)] hover:border-[var(--app-accent-border)]'}`

/** "프로필 꾸미기": the signed-in member's own profile. Lives in /settings; the profile page links here. */
export default function ProfileEditor() {
  const { user } = useAuth()
  const studentId = user?.studentId ?? ''
  const query = useQuery({
    queryKey: queryKeys.members.profile(studentId),
    queryFn: () => getMemberProfile(studentId),
    enabled: Boolean(studentId),
    retry: false,
    // The profile page caches this for 30s; the editor starts from what the server holds now (badges come and go).
    staleTime: 0,
  })
  if (query.isPending) return <p role="status" className="text-sm text-[var(--app-muted)]">프로필을 불러오는 중…</p>
  if (!query.data) return <p role="alert" className="text-sm text-[var(--app-danger)]">프로필을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
  return <EditorForm profile={query.data} />
}

function EditorForm({ profile }: { profile: MemberProfile }) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<ProfileUpdate>(() => ({
    headline: profile.headline, bio: profile.bio, interests: profile.interests, links: profile.links,
    color: profile.color, featuredBadges: profile.featuredBadges,
  }))
  const [error, setError] = useState('')
  const set = (patch: Partial<ProfileUpdate>) => setDraft((current) => ({ ...current, ...patch }))
  const toggle = (list: string[], value: string) => list.includes(value) ? list.filter((item) => item !== value) : [...list, value]
  const badLink = draft.links.findIndex((link) => !isHttpsUrl(link.url.trim()))
  // A badge lost since it was featured has no button to clear it, and the server refuses it: it drops out here.
  const earned = new Set(profile.badges.map((badge) => badge.id))
  const featured = draft.featuredBadges.filter((id) => earned.has(id))

  const save = useMutation({
    mutationFn: () => updateMyProfile({ ...draft, featuredBadges: featured, links: draft.links.map((link) => ({ ...link, url: link.url.trim() })) }),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.members.profile(saved.studentId), saved)
      setError('')
      showToast({ message: '프로필을 저장했어요.', tone: 'success' })
    },
    onError: (err: Error) => setError(err.message || '프로필을 저장하지 못했습니다.'),
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (badLink >= 0) { setError(`${badLink + 1}번째 링크는 https:// 로 시작하는 주소여야 합니다.`); return }
    save.mutate()
  }

  return (
    <form onSubmit={submit} className="space-y-5" aria-label="프로필 꾸미기">
      <div className="flex flex-wrap items-center gap-4">
        <ProfileAvatar name={profile.name} color={draft.color} />
        <div className="min-w-0">
          <p className="text-base font-bold text-[var(--app-text)]">{profile.name}</p>
          <p className="text-[13px] leading-snug text-[var(--app-muted)]">회원들이 보는 내 프로필을 꾸밉니다. 사진 대신 이름 글자와 프로필 색으로 보여요.</p>
        </div>
        <Link to={memberProfilePath(profile.studentId)} className={`${secondarySmallClass} ml-auto`}>내 프로필 보기</Link>
      </div>

      <div className={fieldClass}>
        <label htmlFor="profile-headline" className={labelClass}>한 줄 소개 <span className={counterClass}>{draft.headline.length}/{HEADLINE_MAX}</span></label>
        <input id="profile-headline" value={draft.headline} maxLength={HEADLINE_MAX} onChange={(event) => set({ headline: event.target.value })}
          placeholder="예: 알고리즘과 보안을 좋아하는 23학번" className={inputClass} />
      </div>

      <div className={fieldClass}>
        <label htmlFor="profile-bio" className={labelClass}>자기소개 <span className={counterClass}>{draft.bio.length}/{BIO_MAX}</span></label>
        <textarea id="profile-bio" value={draft.bio} maxLength={BIO_MAX} rows={5} onChange={(event) => set({ bio: event.target.value })}
          placeholder="하고 있는 일, 같이 하고 싶은 것을 자유롭게 적어 주세요. 글자 그대로 보여요." className={textareaClass} />
      </div>

      <fieldset className={fieldClass}>
        <legend className="sr-only">관심 분야</legend>
        <p className={labelClass} aria-hidden="true">관심 분야 <span className={counterClass}>{draft.interests.length}/{MAX_INTERESTS}</span></p>
        <div className="flex flex-wrap gap-2">
          {PROFILE_INTERESTS.map((interest) => {
            const active = draft.interests.includes(interest)
            return (
              <button key={interest} type="button" aria-pressed={active} className={toggleClass(active)}
                disabled={!active && draft.interests.length >= MAX_INTERESTS}
                onClick={() => set({ interests: toggle(draft.interests, interest) })}>
                {active && <Check size={12} aria-hidden="true" />}{interest}
              </button>
            )
          })}
        </div>
      </fieldset>

      <fieldset className={fieldClass}>
        <legend className="sr-only">링크</legend>
        <p className={labelClass} aria-hidden="true">링크 <span className={counterClass}>{draft.links.length}/{MAX_LINKS} · https 주소만</span></p>
        <div className="space-y-2">
          {draft.links.map((link, index) => {
            const type = PROFILE_LINK_TYPES.find((option) => option.value === link.type) ?? PROFILE_LINK_TYPES[3]
            const update = (patch: Partial<typeof link>) => set({ links: draft.links.map((item, i) => i === index ? { ...item, ...patch } : item) })
            return (
              <div key={index} className="flex flex-col gap-2 sm:flex-row">
                <select aria-label={`${index + 1}번째 링크 종류`} value={link.type} onChange={(event) => update({ type: event.target.value as ProfileLinkType })} className={`${inputClass} sm:w-44`}>
                  {PROFILE_LINK_TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
                <input aria-label={`${index + 1}번째 링크 주소`} aria-invalid={index === badLink && link.url !== ''} value={link.url} maxLength={200} inputMode="url"
                  placeholder={type.placeholder} onChange={(event) => update({ url: event.target.value })} className={`${inputClass} min-w-0 sm:flex-1`} />
                <button type="button" onClick={() => set({ links: draft.links.filter((_, i) => i !== index) })}
                  className="apple-action-secondary inline-flex h-11 shrink-0 items-center justify-center gap-2 px-5 text-sm sm:w-11 sm:px-0" aria-label={`${index + 1}번째 링크 지우기`}>
                  <Trash2 size={16} aria-hidden="true" /><span className="sm:sr-only">지우기</span>
                </button>
              </div>
            )
          })}
        </div>
        {draft.links.length < MAX_LINKS && (
          <button type="button" onClick={() => set({ links: [...draft.links, { type: 'GITHUB', url: '' }] })}
            className={`${secondarySmallClass} mt-2`}>
            <Plus size={16} aria-hidden="true" />링크 추가
          </button>
        )}
      </fieldset>

      <fieldset className={fieldClass}>
        <legend className="sr-only">프로필 색</legend>
        <p className={labelClass} aria-hidden="true">프로필 색 <span className={counterClass}>{PROFILE_COLORS[draft.color]?.label}</span></p>
        <div className="flex flex-wrap gap-2">
          {Object.entries(PROFILE_COLORS).map(([token, { label, value }]) => (
            <label key={token} className="relative cursor-pointer" title={label}>
              <input type="radio" name="profile-color" value={token} checked={draft.color === token} onChange={() => set({ color: token })} className="peer sr-only" />
              <span className="sr-only">{label}</span>
              <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-full text-white ring-offset-2 ring-offset-[var(--app-surface)] peer-checked:ring-2 peer-checked:ring-[var(--app-text)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-[var(--app-accent)]" style={{ background: value }}>
                {draft.color === token && <Check size={18} />}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className={fieldClass}>
        <legend className="sr-only">대표 배지</legend>
        <p className={labelClass} aria-hidden="true">대표 배지 <span className={counterClass}>{featured.length}/{MAX_FEATURED_BADGES}</span></p>
        {profile.badges.length === 0 ? (
          <p className="text-sm text-[var(--app-muted)]">아직 받은 배지가 없어요. 커뮤니티 활동, CTF 풀이, 강의 완주로 배지를 받을 수 있어요.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {profile.badges.map((badge) => {
              const active = featured.includes(badge.id)
              return (
                <button key={badge.id} type="button" aria-pressed={active} className={toggleClass(active)}
                  disabled={!active && featured.length >= MAX_FEATURED_BADGES}
                  onClick={() => set({ featuredBadges: toggle(featured, badge.id) })}>
                  {active && <Check size={12} aria-hidden="true" />}{badgeLabel(badge)}
                </button>
              )
            })}
          </div>
        )}
      </fieldset>

      {error && <p role="alert" className="flex items-center gap-1.5 text-[13px] text-[var(--app-danger)]"><AlertCircle size={14} aria-hidden="true" />{error}</p>}
      <button type="submit" disabled={save.isPending} aria-busy={save.isPending}
        className="apple-action-primary inline-flex h-11 items-center justify-center gap-2 px-5 text-sm disabled:cursor-not-allowed disabled:opacity-45">
        {save.isPending && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}프로필 저장
      </button>
    </form>
  )
}
