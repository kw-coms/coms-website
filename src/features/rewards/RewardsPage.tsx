import { Children, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Check, Lock } from 'lucide-react'
import PageHeading from '../../components/PageHeading'
import ErrorState from '../../components/common/ErrorState'
import { Skeleton, SkeletonGroup } from '../../components/common/Skeleton'
import { useAuth } from '../../contexts/useAuth'
import { apiUrl } from '../../services/apiClient'
import { equipRewards, getMyRewards, type MyRewards, type Reward } from '../../services/memberProfileApi'
import { queryKeys } from '../../services/queryKeys'
import { badgeLabel, memberProfilePath } from '../../utils/memberProfile'
import BadgeEmblem from './art/BadgeEmblem'
import ProfileBackground from './art/ProfileBackground'
import { progressPercent, RARITY_LABELS, rewardDate } from './rewards'

const MAX_FEATURED = 3
const chip = (active: boolean) => `inline-flex h-8 max-sm:h-11 max-sm:min-w-11 items-center gap-1 rounded-full border px-3 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)] ${active
  ? 'border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] text-[var(--app-accent-text)]'
  : 'border-[var(--app-hairline)] bg-[var(--app-surface-soft)] text-[var(--app-text)] hover:border-[var(--app-accent-border)]'}`
// The selected button is also disabled (nothing left to do), so it must not take the dimmed disabled look: white on a 45% blue was unreadable.
const equipButton = (active: boolean) => `inline-flex h-8 shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-semibold transition disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)] ${active
  ? 'border-transparent bg-[var(--app-accent)] text-[var(--app-accent-on,#fff)]'
  : 'border-[var(--app-hairline)] bg-[var(--app-surface)] text-[var(--app-text)] hover:border-[var(--app-accent-border)] disabled:opacity-45'}`

type Filter = 'all' | 'unlocked' | 'locked'
type Equip = Partial<Pick<MyRewards, 'featuredBadges' | 'background'>>
const FILTERS: { id: Filter; label: string }[] = [{ id: 'all', label: '전체' }, { id: 'unlocked', label: '받은 것' }, { id: 'locked', label: '남은 것' }]

/** 보상: every badge and background, earned or not, and what the member shows on their profile. */
export default function RewardsPage() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState<Filter>('all')
  const [error, setError] = useState('')
  const memberId = user?.studentId ?? ''
  const query = useQuery({ queryKey: queryKeys.members.rewards(memberId), queryFn: getMyRewards, staleTime: 0 })
  // Who is signed in now: an equip answered after the account changed belongs to the member who sent it, not this page.
  const signedIn = useRef(memberId)
  useEffect(() => { signedIn.current = memberId })
  const equip = useMutation({
    mutationFn: ({ patch }: { memberId: string; patch: Equip }) => equipRewards(patch),
    onSuccess: (saved, sent) => {
      if (sent.memberId !== signedIn.current) return
      queryClient.setQueryData(queryKeys.members.rewards(sent.memberId), saved)
      queryClient.invalidateQueries({ queryKey: queryKeys.members.profile(sent.memberId) })
      setError('')
    },
    onError: (err: Error, sent) => {
      if (sent.memberId === signedIn.current) setError(err.message || '장착하지 못했습니다.')
    },
  })

  const data = query.data
  if (query.isPending) {
    return <SkeletonGroup label="보상을 불러오는 중"><div className="space-y-3"><Skeleton className="h-9 w-40" /><Skeleton className="h-28 w-full" /></div></SkeletonGroup>
  }
  if (!data) return <ErrorState title="보상을 불러오지 못했습니다." message="잠시 후 다시 시도해 주세요." onRetry={() => void query.refetch()} />

  const badges = data.rewards.filter((reward) => reward.type === 'BADGE')
  const backgrounds = data.rewards.filter((reward) => reward.type === 'BACKGROUND')
  const shown = (list: Reward[]) => list.filter((reward) => filter === 'all' || (filter === 'unlocked') === reward.unlocked)
  // Each control sends only what it changes, so a badge and a background picked in quick succession both stay.
  const save = (patch: Equip) => equip.mutate({ memberId, patch })
  const toggleBadge = (id: string) => save({
    featuredBadges: data.featuredBadges.includes(id) ? data.featuredBadges.filter((item) => item !== id) : [...data.featuredBadges, id],
  })
  const unlockedCount = data.rewards.filter((reward) => reward.unlocked).length

  // member-rewards takes the problem screens' column (1132px content); the aligned layout sets its own edge.
  return (
    <div className="member-rewards mx-auto min-w-0 max-w-[1132px] [[data-appearance-layout=aligned]_&]:max-w-none">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <PageHeading className="text-[length:clamp(1.5rem,2.4vw,2rem)]! leading-[1.2]! font-bold">보상</PageHeading>
          <p className="mt-1 text-sm text-[var(--app-muted)]">활동하면 배지와 프로필 배경이 열려요. 대표 배지 {MAX_FEATURED}개와 배경 1개를 프로필에 걸 수 있어요.</p>
        </div>
        {user?.studentId && (
          <Link to={memberProfilePath(user.profileId)} className="apple-action-secondary inline-flex h-9 items-center px-3.5 text-[13px]">내 프로필 보기</Link>
        )}
      </header>

      <Equipped data={data} />

      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="보상 거르기">
        {FILTERS.map((item) => (
          <button key={item.id} type="button" aria-pressed={filter === item.id} className={chip(filter === item.id)} onClick={() => setFilter(item.id)}>
            {item.label}{item.id === 'unlocked' && <span className="tabular-nums">{unlockedCount}</span>}
            {item.id === 'locked' && <span className="tabular-nums">{data.rewards.length - unlockedCount}</span>}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="ui-error mb-3 flex items-center gap-1.5"><AlertCircle size={14} aria-hidden="true" />{error}</p>}

      <RewardSection title="배지" total={badges.length} unlocked={badges.filter((reward) => reward.unlocked).length}>
        {shown(badges).map((reward) => {
          const featured = data.featuredBadges.includes(reward.id)
          return (
            <RewardCard key={reward.id} reward={reward}
              art={<BadgeEmblem artKey={reward.artKey} rarity={reward.rarity} size={56} locked={!reward.unlocked} imageUrl={reward.imageUrl ? apiUrl(reward.imageUrl) : null} />}
              action={reward.unlocked && (
                <button type="button" aria-pressed={featured} className={equipButton(featured)}
                  disabled={equip.isPending || (!featured && data.featuredBadges.length >= MAX_FEATURED)} onClick={() => toggleBadge(reward.id)}
                  aria-label={`${badgeLabel({ ...reward, label: reward.name })} 대표 배지로 걸기`}>
                  {featured && <Check size={12} aria-hidden="true" />}{featured ? '대표' : '대표로'}
                </button>
              )} />
          )
        })}
      </RewardSection>

      {[
        { title: '배경 · 획득', list: backgrounds.filter((reward) => reward.unlock !== 'FREE') },
        { title: '배경 · 기본 제공', list: backgrounds.filter((reward) => reward.unlock === 'FREE') },
      ].map(({ title, list }) => (
        <RewardSection key={title} title={title} total={list.length} unlocked={list.filter((reward) => reward.unlocked).length}>
          {shown(list).map((reward) => {
            const current = data.background === reward.id
            return (
              <RewardCard key={reward.id} reward={reward}
                art={<ProfileBackground artKey={reward.artKey} imageUrl={reward.imageUrl ? apiUrl(reward.imageUrl) : null}
                  className={`h-11 w-16 shrink-0 rounded-md border border-[var(--app-hairline)] ${reward.unlocked ? '' : 'opacity-45 grayscale'}`} />}
                action={reward.unlocked && (
                  <button type="button" aria-pressed={current} className={equipButton(current)} disabled={equip.isPending || current}
                    onClick={() => save({ background: reward.id })} aria-label={`${reward.name} 배경으로 쓰기`}>
                    {current && <Check size={12} aria-hidden="true" />}{current ? '쓰는 중' : '쓰기'}
                  </button>
                )} />
            )
          })}
        </RewardSection>
      ))}
    </div>
  )
}

/** What the profile shows now: the background as a strip with the featured badges on it. */
function Equipped({ data }: { data: MyRewards }) {
  const background = data.rewards.find((reward) => reward.id === data.background)
  const featured = data.featuredBadges.map((id) => data.rewards.find((reward) => reward.id === id)).filter((reward) => reward !== undefined)
  return (
    <section aria-label="프로필에 건 보상" className="relative mb-4 overflow-hidden rounded-lg border border-[var(--app-hairline)]">
      <ProfileBackground artKey={background?.artKey ?? 'bg:plain'} imageUrl={background?.imageUrl ? apiUrl(background.imageUrl) : null} eager className="absolute inset-0" />
      {/* Opaque where the text is (left), clear on the right where the art's subject sits. */}
      <div className="relative flex min-h-24 flex-wrap items-center gap-x-4 gap-y-2 sm:min-h-[132px] bg-[linear-gradient(to_right,var(--app-surface)_0%,color-mix(in_srgb,var(--app-surface)_92%,transparent)_55%,color-mix(in_srgb,var(--app-surface)_25%,transparent)_100%)] px-4 py-3">
        <p className="text-sm font-bold text-[var(--app-text)]">배경 <span className="font-semibold text-[var(--app-muted)]">{background?.name ?? '기본'}</span></p>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-[var(--app-text)]">대표 배지</span>
          <ul className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label="대표 배지">
            {featured.map((reward) => (
              <li key={reward.id} title={reward.name} className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-full bg-[var(--app-surface)] py-0.5 pl-0.5 pr-2 text-xs font-semibold text-[var(--app-text)]">
                <BadgeEmblem artKey={reward.artKey} rarity={reward.rarity} size={28} imageUrl={reward.imageUrl ? apiUrl(reward.imageUrl) : null} />
                <span className="min-w-0 truncate">{badgeLabel({ ...reward, label: reward.name })}</span>
                <span className="shrink-0 text-[11px] font-semibold text-[var(--app-subtle)]">{RARITY_LABELS[reward.rarity] ?? reward.rarity}</span>
              </li>
            ))}
            {Array.from({ length: MAX_FEATURED - featured.length }, (_, index) => (
              <li key={`empty-${index}`} aria-hidden="true" className="size-7 rounded-full border border-dashed border-[var(--app-hairline-strong)]" />
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

function RewardSection({ title, total, unlocked, children }: { title: string; total: number; unlocked: number; children: ReactNode }) {
  // A filter that leaves a section empty hides it rather than showing a heading over nothing.
  if (Children.toArray(children).length === 0) return null
  return (
    <section aria-label={title} className="mb-5">
      <h2 className="mb-2 text-base font-bold text-[var(--app-text)]">{title} <span className="text-sm font-semibold tabular-nums text-[var(--app-subtle)]">{unlocked}/{total}</span></h2>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{children}</ul>
    </section>
  )
}

function RewardCard({ reward, art, action }: { reward: Reward; art: ReactNode; action: ReactNode }) {
  const name = reward.type === 'BADGE' ? badgeLabel({ ...reward, label: reward.name }) : reward.name
  const percent = progressPercent(reward.progress)
  return (
    <li aria-label={name} data-unlocked={reward.unlocked}
      className={`flex min-w-0 gap-3 rounded-lg border p-3 ${reward.unlocked ? 'border-[var(--app-hairline)] bg-[var(--app-surface)]' : 'border-dashed border-[var(--app-hairline)] bg-[var(--app-surface-soft)]'}`}>
      {art}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className={`truncate text-sm font-bold ${reward.unlocked ? 'text-[var(--app-text)]' : 'text-[var(--app-muted)]'}`}>{name}</p>
            <p className="text-[11px] font-semibold text-[var(--app-subtle)]">
              {RARITY_LABELS[reward.rarity] ?? reward.rarity}{reward.unlock === 'GRANT' && ' · 운영진 지급'}{reward.unlock === 'FREE' && ' · 기본 제공'}
            </p>
          </div>
          {action || (!reward.unlocked && <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[var(--app-subtle)]"><Lock size={12} aria-hidden="true" />잠김</span>)}
        </div>
        {reward.unlocked ? (
          reward.unlock !== 'FREE' && (
            <p className="mt-1 line-clamp-2 text-xs text-[var(--app-muted)]">
              {rewardDate(reward.unlockedAt) ? `${rewardDate(reward.unlockedAt)} 받음` : '받음'}{reward.source ? ` · ${reward.source}` : ''}
            </p>
          )
        ) : (
          <>
            <p className="mt-1 line-clamp-2 text-xs text-[var(--app-muted)]">{reward.description || '운영진이 대회나 행사에서 줘요.'}</p>
            {reward.progress && (
              <div className="mt-1.5 flex items-center gap-2">
                <div role="progressbar" aria-label={`${name} 진행도`} aria-valuemin={0} aria-valuemax={reward.progress.target} aria-valuenow={Math.min(reward.progress.current, reward.progress.target)}
                  className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--app-hairline)]">
                  <div className="h-full rounded-full bg-[var(--app-accent)]" style={{ width: `${percent}%` }} />
                </div>
                <span className="shrink-0 text-[11px] font-semibold tabular-nums text-[var(--app-subtle)]">{reward.progress.current.toLocaleString('ko-KR')}/{reward.progress.target.toLocaleString('ko-KR')}</span>
              </div>
            )}
          </>
        )}
      </div>
    </li>
  )
}
