import MemberAwards from '../../features/records/MemberAwards'
import { useEffect, useMemo, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Award, BookOpen, ChevronRight, Code2, FileText, Flag, MessageSquare, Pencil, ThumbsUp, Users } from 'lucide-react'
import PageHeading from '../../components/PageHeading'
import { Skeleton, SkeletonGroup } from '../../components/common/Skeleton'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { getMemberReputation, listPostsByAuthor } from '../../services/communityApi'
import { getMemberProfile, getMemberSolves, resolveProfileId, type MemberProfile as Profile } from '../../services/memberProfileApi'
import { queryKeys } from '../../services/queryKeys'
import { badgeLabel, isSafeLink, linkDisplay, linkTypeOption, memberProfilePath, PROFILE_ID_PATTERN } from '../../utils/memberProfile'
import { findStudy } from '../study/studies'
import { JUDGE_TIER_FAMILIES, judgeTier } from '../study/exercises/judgeTiers'
import { JudgeTierBadge } from '../study/exercises/JudgeTierBadge'
import { useNumberedCatalog } from '../study/exercises/useNumberedCatalog'
import { CTF_CATEGORIES } from '../ctf/ctfLabels'
import CommunityPostRow from '../community/CommunityPostRow'
import { useBookmarkMutation } from '../community/useBookmarkMutation'
import BadgeEmblem from '../../features/rewards/art/BadgeEmblem'
import ProfileBackground from '../../features/rewards/art/ProfileBackground'
import { RARITY_LABELS } from '../../features/rewards/rewards'
import { apiUrl } from '../../services/apiClient'
import LinkIcon from './LinkIcon'
import ProfileAvatar from './ProfileAvatar'
import './members.css'

// DESIGN.md values: panels r16 + 1px line, chips 24 high 12/600 pill, buttons 44 high 14/700 pill. The profile keeps
// its panels tight (16/20 inside, 16 headings) so a page of them reads as one sheet, not a stack of big boxes.
const panelClass = 'min-w-0 rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] p-4 sm:p-5'
const chipClass = 'inline-flex h-6 items-center gap-1 rounded-full border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] px-2.5 text-xs font-semibold text-[var(--app-text)]'
const accentChipClass = 'inline-flex h-6 items-center gap-1 rounded-full border border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] px-2.5 text-xs font-semibold text-[var(--app-accent-text)]'
const primaryButtonClass = 'apple-action-primary inline-flex h-11 shrink-0 items-center justify-center gap-2 px-5 text-sm'
const secondaryButtonClass = 'apple-action-secondary inline-flex h-11 items-center justify-center gap-2 px-5 text-sm'
// Tool-page title. `!` because the shared .page-heading > h1.page-title rule sits outside Tailwind's layers.
const titleClass = 'break-words text-[length:clamp(1.75rem,3vw,2.75rem)]! leading-[1.2]! font-bold'
const nameClass = 'break-words text-[length:clamp(1.5rem,2.4vw,2rem)]! leading-[1.2]! font-bold'
const listTitleClass = 'mb-2 text-xs font-semibold text-[var(--app-subtle)]'
const rowClass = 'flex min-h-11 items-center justify-between gap-3 py-2'
const rowLinkClass = 'min-w-0 truncate text-sm font-semibold text-[var(--app-text)] hover:text-[var(--app-accent-text)] hover:underline'
const metaClass = 'text-[13px] tabular-nums text-[var(--app-subtle)]'

// The judge's tier families, harder first, with unrated last; their colours come from .judge-tier.
const TIER_FAMILIES = [...JUDGE_TIER_FAMILIES.slice(1), JUDGE_TIER_FAMILIES[0]]

const shortDate = (value: string | number) => new Date(value).toLocaleDateString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' })

/**
 * /members/:profileId. An old link carries a student id instead (/members/2026…): it is swapped for the profile id the
 * server gives back, and the address in the bar is replaced, so the student id does not stay in the history.
 */
export default function MemberProfile() {
  const { profileId: address = '' } = useParams()
  const navigate = useNavigate()
  const isProfileId = PROFILE_ID_PATTERN.test(address)
  const legacy = useQuery({
    queryKey: ['members', 'profile-id', address],
    queryFn: () => resolveProfileId(address),
    enabled: Boolean(address) && !isProfileId,
    retry: false,
    staleTime: Infinity,
  })
  useEffect(() => {
    if (legacy.data) navigate(memberProfilePath(legacy.data), { replace: true })
  }, [legacy.data, navigate])
  const profileId = isProfileId ? address : ''
  const profileQuery = useQuery({
    queryKey: queryKeys.members.profile(profileId),
    queryFn: () => getMemberProfile(profileId),
    enabled: Boolean(profileId),
    retry: false,
  })
  const profile = profileQuery.data
  useDocumentTitle(profile?.name)

  if (isProfileId ? profileQuery.isPending : legacy.isPending || Boolean(legacy.data)) {
    return (
      <div className="member-profile min-w-0">
        <SkeletonGroup label="회원 프로필을 불러오는 중">
          <div className="space-y-4">
            <Skeleton className="size-20 rounded-full" />
            <Skeleton className="h-9 w-48" />
            <Skeleton className="h-5 w-2/3" />
          </div>
        </SkeletonGroup>
      </div>
    )
  }
  if (!profile) {
    const failed = isProfileId ? profileQuery.error : legacy.error
    const missing = !failed || (failed as { status?: number }).status === 404
    return (
      <div className="member-profile min-w-0">
        <PageHeading className={titleClass}>{missing ? '회원을 찾을 수 없습니다.' : '프로필을 불러오지 못했습니다.'}</PageHeading>
        <p className="mt-3 text-lg leading-relaxed text-[var(--app-muted)]">{missing ? '주소가 바뀌었거나 탈퇴한 회원일 수 있어요.' : '잠시 후 다시 시도해 주세요.'}</p>
        {!missing && <button type="button" className={`${secondaryButtonClass} mt-6 mr-3`} onClick={() => void (isProfileId ? profileQuery.refetch() : legacy.refetch())}>다시 시도</button>}
        <Link to="/community" className={`${secondaryButtonClass} mt-6`}>커뮤니티로 가기</Link>
      </div>
    )
  }

  return (
    <div className="member-profile min-w-0">
      <ProfileHeader profile={profile} />
      <StatsStrip profile={profile} />
      <BadgeShelf profile={profile} />
      <div className="grid gap-4 lg:grid-cols-2">
        <AlgorithmSection profileId={profile.profileId} mine={profile.mine} />
        <CtfSection profile={profile} />
        <StudySection profile={profile} />
        <CommunitySection profileId={profile.profileId} />
      </div>
      <MemberAwards profileId={profile.profileId} className="mt-4" />
      <div className="mt-4"><PostsSection profileId={profile.profileId} mine={profile.mine} /></div>
    </div>
  )
}

function featuredBadges(profile: Profile) {
  return profile.featuredBadges
    .map((id) => profile.badges.find((badge) => badge.id === id))
    .filter((badge) => badge !== undefined)
}

function ProfileHeader({ profile }: { profile: Profile }) {
  const featured = featuredBadges(profile)
  const links = profile.links.filter((link) => isSafeLink(link.type, link.url))
  const background = profile.background ?? { id: 'bg:plain', artKey: 'bg:plain', imageUrl: null }
  return (
    // A cover from the equipped background (a ratio, not pixels, so the box is reserved at every width and most of the 3:1 art shows), the photo over its lower edge, then who the member is in a few lines.
    <header className="member-hero mb-4 overflow-hidden rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)]"
      aria-labelledby="member-profile-name" data-profile-color={profile.color} data-background={background.id}>
      <ProfileBackground artKey={background.artKey} imageUrl={background.imageUrl ? apiUrl(background.imageUrl) : null} eager className="member-hero-cover aspect-[5/2] max-h-[260px] w-full sm:aspect-[7/2] lg:aspect-[9/2]" />
      <div className="px-4 pb-4 sm:px-6 sm:pb-5">
        <div className="-mt-10 flex items-end justify-between gap-3 sm:-mt-12">
          <ProfileAvatar name={profile.name} color={profile.color} size="lg" src={profile.avatar?.large}
            className="ring-4 ring-[var(--app-surface)]" />
          {profile.mine && (
            <Link to="/settings#settings-customize" className={`${primaryButtonClass} h-9! px-4! text-[13px]!`}>
              <Pencil size={14} aria-hidden="true" />프로필 꾸미기
            </Link>
          )}
        </div>
        <div className="mt-3"><PageHeading id="member-profile-name" className={nameClass}>{profile.name}</PageHeading></div>
        {(profile.generation || featured.length > 0) && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {profile.generation && <span className={chipClass}>{profile.generation}기</span>}
            {featured.length > 0 && (
              <ul className="flex flex-wrap gap-1.5" aria-label="대표 배지">
                {featured.map((badge) => (
                  <li key={badge.id} className={`${accentChipClass} h-7! pl-1!`} title={badgeLabel(badge)}>
                    {badge.artKey
                      ? <BadgeEmblem artKey={badge.artKey} rarity={badge.rarity} size={24} imageUrl={badge.imageUrl ? apiUrl(badge.imageUrl) : null} />
                      : <Award size={12} aria-hidden="true" />}
                    {badgeLabel(badge)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {profile.headline
          ? <p className="mt-2 max-w-prose text-base leading-relaxed text-[var(--app-muted)]">{profile.headline}</p>
          : profile.mine && <p className="mt-2 text-sm text-[var(--app-subtle)]">한 줄 소개를 적으면 여기에 보여요.</p>}
        {(profile.interests.length > 0 || links.length > 0) && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            {profile.interests.length > 0 && (
              <ul className="flex flex-wrap gap-1.5" aria-label="관심 분야">
                {profile.interests.map((interest) => <li key={interest} className={chipClass}>{interest}</li>)}
              </ul>
            )}
            {links.length > 0 && (
              <ul className="flex flex-wrap gap-1" aria-label="링크">
                {links.map((link, index) => {
                  const label = `${linkTypeOption(link.type).label}: ${linkDisplay(link.url)}`
                  return (
                    <li key={`${link.type}-${index}`}>
                      <a href={link.url} target={link.type === 'EMAIL' ? undefined : '_blank'} rel="noopener noreferrer nofollow" aria-label={label} title={label}
                        className="member-link-icon inline-flex size-11 items-center justify-center rounded-full border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] text-[var(--app-muted)] transition hover:border-[var(--app-accent-border)] hover:text-[var(--app-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)]">
                        <LinkIcon type={link.type} />
                      </a>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}
        {profile.bio && (
          // Plain text: React escapes it, and the line breaks the member typed are kept.
          <p className="mt-3 max-w-prose whitespace-pre-line break-words text-[15px] leading-relaxed text-[var(--app-text)]">{profile.bio}</p>
        )}
      </div>
    </header>
  )
}

/** Four numbers in one row: what the sections below explain. Each comes from a query those sections share. */
function StatsStrip({ profile }: { profile: Profile }) {
  const solves = useQuery({
    queryKey: queryKeys.members.solves(profile.profileId),
    queryFn: ({ signal }) => getMemberSolves(profile.profileId, signal),
    retry: false,
  })
  const reputation = useQuery({
    queryKey: queryKeys.community.reputation(profile.profileId),
    queryFn: () => getMemberReputation(profile.profileId),
  })
  const stats = [
    { label: '알고리즘 해결', value: solves.data?.solved.length },
    { label: 'CTF 해결', value: profile.ctf.solved },
    { label: '강의 완주', value: profile.study.coursesCompleted },
    { label: '커뮤니티 점수', value: reputation.data?.score },
  ]
  return (
    <dl className="mb-4 grid grid-cols-4 divide-x divide-[var(--app-hairline)] rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)]" aria-label="활동 요약">
      {stats.map((stat) => (
        <div key={stat.label} className="flex min-w-0 flex-col-reverse items-center px-1 py-2.5 text-center sm:py-3">
          <dt className="truncate text-[11px] font-semibold text-[var(--app-subtle)] sm:text-xs">{stat.label}</dt>
          <dd className="text-lg font-bold tabular-nums text-[var(--app-text)] sm:text-xl">{stat.value === undefined ? '–' : Number(stat.value).toLocaleString('ko-KR')}</dd>
        </div>
      ))}
    </dl>
  )
}

const SHELF_MAX = 14

/** The member's badges as art: the ones they chose to show large with name and rarity, the rest smaller; on your own profile, the way to all rewards. */
function BadgeShelf({ profile }: { profile: Profile }) {
  if (profile.badges.length === 0 && !profile.mine) return null
  const featured = featuredBadges(profile)
  const rest = profile.badges.filter((badge) => !featured.includes(badge))
  const shown = rest.slice(0, SHELF_MAX)
  const art = (badge: Profile['badges'][number], size: number) =>
    <BadgeEmblem artKey={badge.artKey ?? 'badge:study:course'} rarity={badge.rarity} size={size} imageUrl={badge.imageUrl ? apiUrl(badge.imageUrl) : null} />
  return (
    <section className={`${panelClass} mb-4 py-3! sm:py-3.5!`} aria-label="배지">
      {featured.length > 0 && (
        <div className="mb-3">
          <h2 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-[var(--app-text)]"><Award size={15} aria-hidden="true" />대표 배지</h2>
          <ul className="flex flex-wrap gap-x-2 gap-y-3" aria-label="걸어 둔 배지">
            {featured.map((badge) => (
              <li key={badge.id} title={badgeLabel(badge)} className="flex w-[104px] flex-col items-center text-center">
                {art(badge, 72)}
                <span className="mt-1.5 line-clamp-2 text-xs font-bold leading-tight text-[var(--app-text)]">{badgeLabel(badge)}</span>
                <span className="text-[11px] font-semibold text-[var(--app-subtle)]">{RARITY_LABELS[badge.rarity ?? 'COMMON']}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex items-center gap-3">
        <h2 className="flex shrink-0 items-center gap-1.5 text-sm font-bold text-[var(--app-text)]">
          {featured.length === 0 && <Award size={15} aria-hidden="true" />}{featured.length > 0 ? '받은 배지' : '배지'} <span className="font-semibold tabular-nums text-[var(--app-subtle)]">{featured.length > 0 ? rest.length : profile.badges.length}</span>
        </h2>
        {shown.length > 0 ? (
          <ul className="flex min-w-0 flex-1 flex-wrap gap-2" aria-label="받은 배지">
            {shown.map((badge) => (
              <li key={badge.id} title={badgeLabel(badge)}>
                {art(badge, 48)}
                <span className="sr-only">{badgeLabel(badge)}</span>
              </li>
            ))}
            {rest.length > SHELF_MAX && <li className="self-center text-xs font-semibold text-[var(--app-subtle)]">+{rest.length - SHELF_MAX}</li>}
          </ul>
        ) : (
          <p className="min-w-0 flex-1 text-sm text-[var(--app-muted)]">{profile.badges.length === 0 ? '아직 받은 배지가 없어요.' : '더 받은 배지는 없어요.'}</p>
        )}
        {profile.mine && (
          <Link to="/rewards" className="inline-flex h-9 shrink-0 items-center gap-0.5 text-[13px] font-semibold text-[var(--app-accent-text)] hover:underline">
            보상 보기<ChevronRight size={14} aria-hidden="true" />
          </Link>
        )}
      </div>
    </section>
  )
}

function Section({ title, icon, summary, children }: { title: string; icon: ReactNode; summary?: ReactNode; children: ReactNode }) {
  return (
    <section className={panelClass} aria-label={title}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold leading-[1.3] text-[var(--app-text)]">{icon}{title}</h2>
        {summary}
      </div>
      {children}
    </section>
  )
}

function Count({ value, unit }: { value: number; unit: string }) {
  return <p className="ui-error text-[13px]"><span className="text-lg font-bold tabular-nums text-[var(--app-text)]">{value.toLocaleString('ko-KR')}</span> {unit}</p>
}

// DESIGN.md EmptyState: the situation in one line and, on your own profile, the one next step.
function Empty({ mine, text, action, to }: { mine: boolean; text: string; action: string; to: string }) {
  return (
    <div className="py-5 text-center">
      <p className="text-sm font-bold text-[var(--app-text)]">{text}</p>
      {mine && <Link to={to} className={`${secondaryButtonClass} mt-3 h-9! text-[13px]!`}>{action}</Link>}
    </div>
  )
}

function AlgorithmSection({ profileId, mine }: { profileId: string; mine: boolean }) {
  const catalog = useNumberedCatalog()
  const solvesQuery = useQuery({
    queryKey: queryKeys.members.solves(profileId),
    queryFn: ({ signal }) => getMemberSolves(profileId, signal),
    retry: false,
  })
  const byNumber = useMemo(() => new Map(catalog.map((entry) => [entry.number, entry.problem])), [catalog])
  const solved = useMemo(() => solvesQuery.data?.solved ?? [], [solvesQuery.data])
  const families = useMemo(() => {
    const counts = new Map<string, number>()
    for (const number of solved) {
      const problem = byNumber.get(number)
      const family = problem ? judgeTier(problem).family : 'unrated'
      counts.set(family, (counts.get(family) ?? 0) + 1)
    }
    return TIER_FAMILIES.map((family) => ({ ...family, count: counts.get(family.value) ?? 0 })).filter((family) => family.count > 0)
  }, [solved, byNumber])

  return (
    <Section title="알고리즘" icon={<Code2 size={17} aria-hidden="true" />} summary={solvesQuery.isSuccess && <Count value={solved.length} unit="문제 해결" />}>
      {solvesQuery.isPending && <Skeleton className="h-24 w-full" />}
      {solvesQuery.isError && <p className="ui-error">풀이 기록을 불러오지 못했습니다.</p>}
      {solvesQuery.isSuccess && solved.length === 0 && (
        <Empty mine={mine} text="아직 푼 문제가 없어요." action="알고리즘 문제 풀러 가기" to="/study/algorithms" />
      )}
      {solvesQuery.isSuccess && solved.length > 0 && (
        <div className="space-y-4">
          <div>
            <div className="member-tier-bar flex h-3 overflow-hidden rounded-full bg-[var(--app-surface-soft)]" role="img"
              aria-label={`티어별 푼 문제: ${families.map((family) => `${family.label} ${family.count}`).join(', ')}`}>
              {families.map((family) => <span key={family.value} className="judge-tier" data-family={family.value} style={{ width: `${(family.count / solved.length) * 100}%` }} />)}
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[var(--app-muted)]" aria-hidden="true">
              {families.map((family) => (
                <li key={family.value} className="inline-flex items-center gap-1.5">
                  <span className="member-tier-dot judge-tier" data-family={family.value} />{family.label} {family.count}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className={listTitleClass}>최근 푼 문제</h3>
            <ul className="divide-y divide-[var(--app-hairline)]">
              {solvesQuery.data.recent.slice(0, 5).map((entry) => {
                const problem = byNumber.get(entry.number)
                return (
                  <li key={entry.number} className={rowClass}>
                    <Link to={`/study/algorithms/${entry.number}`} className={rowLinkClass}>
                      {entry.number}번{problem ? ` ${problem.title}` : ''}
                    </Link>
                    <span className="flex shrink-0 items-center gap-2">
                      {problem && <JudgeTierBadge problem={problem} />}
                      <time className={metaClass} dateTime={new Date(entry.at).toISOString()}>{shortDate(entry.at)}</time>
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      )}
    </Section>
  )
}

function CtfSection({ profile }: { profile: Profile }) {
  const { ctf, mine } = profile
  const categories = Object.entries(ctf.byCategory).sort((a, b) => b[1] - a[1])
  return (
    <Section title="CTF" icon={<Flag size={17} aria-hidden="true" />} summary={<Count value={ctf.solved} unit="문제 해결" />}>
      {ctf.solved === 0 ? (
        <Empty mine={mine} text="아직 푼 CTF 문제가 없어요." action="CTF 문제 풀러 가기" to="/study/ctf" />
      ) : (
        <div className="space-y-4">
          <ul className="flex flex-wrap gap-2" aria-label="분야별 푼 문제">
            {categories.map(([category, count]) => (
              <li key={category} className={chipClass}>{CTF_CATEGORIES[category as keyof typeof CTF_CATEGORIES] ?? category} <span className="text-[var(--app-accent-text)]">{count}</span></li>
            ))}
          </ul>
          <div>
            <h3 className={listTitleClass}>최근 푼 문제</h3>
            <ul className="divide-y divide-[var(--app-hairline)]">
              {ctf.recent.map((solve) => (
                <li key={solve.id} className={rowClass}>
                  <Link to={`/study/ctf/${solve.number}`} className={rowLinkClass}>
                    {solve.number}번 {solve.title}
                  </Link>
                  <time className={`shrink-0 ${metaClass}`} dateTime={solve.solvedAt}>{shortDate(solve.solvedAt)}</time>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Section>
  )
}

function StudySection({ profile }: { profile: Profile }) {
  const { study, mine } = profile
  return (
    <Section title="스터디" icon={<BookOpen size={17} aria-hidden="true" />}
      summary={<p className="ui-error text-[13px]">강의 <span className="text-lg font-bold tabular-nums text-[var(--app-text)]">{study.chaptersDone}</span>장 · 완주 <span className="text-lg font-bold tabular-nums text-[var(--app-text)]">{study.coursesCompleted}</span>과목</p>}>
      {study.courses.length === 0 ? (
        <Empty mine={mine} text="아직 들은 강의가 없어요." action="스터디 강의 보러 가기" to="/study" />
      ) : (
        <ul className="space-y-3">
          {study.courses.slice(0, 6).map((course) => {
            const title = findStudy(course.courseId)?.title ?? course.courseId
            const percent = Math.round((course.chaptersDone / Math.max(course.chapterTotal, 1)) * 100)
            return (
              <li key={course.courseId}>
                <div className="flex min-h-9 items-center justify-between gap-3">
                  <Link to={`/study/${course.courseId}`} className={rowLinkClass}>{title}</Link>
                  <span className={`shrink-0 ${metaClass}`}>
                    {course.completed ? '완주' : `${course.chaptersDone}/${course.chapterTotal}장`}{course.practicesDone > 0 ? ` · 실습 ${course.practicesDone}` : ''}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[var(--app-surface-soft)]" aria-hidden="true">
                  <span className="block h-full rounded-full bg-[var(--app-accent)]" style={{ width: `${percent}%` }} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
}

function CommunitySection({ profileId }: { profileId: string }) {
  const reputationQuery = useQuery({
    queryKey: queryKeys.community.reputation(profileId),
    queryFn: () => getMemberReputation(profileId),
  })
  const reputation = reputationQuery.data
  const breakdown = reputation?.breakdown ?? {}
  const stats = [
    { icon: FileText, label: '작성글', value: breakdown.posts ?? 0 },
    { icon: MessageSquare, label: '댓글', value: breakdown.comments ?? 0 },
    { icon: ThumbsUp, label: '받은 추천', value: breakdown.upvotes ?? 0 },
  ]
  return (
    <Section title="커뮤니티" icon={<Users size={17} aria-hidden="true" />}
      summary={reputation && (
        <span className={accentChipClass}>
          <Award size={12} aria-hidden="true" />{reputation.tierLabel} · {(reputation.score ?? 0).toLocaleString('ko-KR')}점
        </span>
      )}>
      {reputationQuery.isPending && <Skeleton className="h-20 w-full" />}
      {reputationQuery.isError && <p className="ui-error">평판 정보를 불러오지 못했습니다.</p>}
      {reputation && (
        <div className="grid grid-cols-3 gap-2">
          {stats.map((item) => (
            <div key={item.label} className="rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] px-2 py-2 text-center">
              <item.icon size={14} className="mx-auto text-[var(--app-subtle)]" aria-hidden="true" />
              <p className="mt-1 text-base font-bold tabular-nums text-[var(--app-text)]">{Number(item.value).toLocaleString('ko-KR')}</p>
              <p className="text-xs font-semibold text-[var(--app-subtle)]">{item.label}</p>
            </div>
          ))}
        </div>
      )}
    </Section>
  )
}

function PostsSection({ profileId, mine }: { profileId: string; mine: boolean }) {
  const navigate = useNavigate()
  const bookmarkMutation = useBookmarkMutation()
  const postsQuery = useQuery({
    queryKey: queryKeys.community.byAuthor(profileId),
    queryFn: async () => {
      const result = await listPostsByAuthor(profileId)
      return Array.isArray(result) ? result : []
    },
  })
  const posts = postsQuery.data ?? []
  return (
    <Section title="작성한 글" icon={<FileText size={17} aria-hidden="true" />}>
      {postsQuery.isPending && <Skeleton className="h-16 w-full" />}
      {postsQuery.isError && <p className="ui-error">{postsQuery.error?.message || '작성한 글을 불러오지 못했습니다.'}</p>}
      {postsQuery.isSuccess && posts.length === 0 && (
        <Empty mine={mine} text="아직 쓴 글이 없어요." action="커뮤니티에 글 쓰러 가기" to="/community" />
      )}
      <div className="space-y-2">
        {posts.map((post) => (
          <CommunityPostRow
            key={post.id}
            post={post}
            onOpen={() => navigate(`/community/${post.id}`)}
            onToggleBookmark={() => { if (!bookmarkMutation.isPending) bookmarkMutation.mutate(post) }}
            bookmarkPending={bookmarkMutation.isPending}
          />
        ))}
      </div>
    </Section>
  )
}
