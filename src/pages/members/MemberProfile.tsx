import MemberAwards from '../../features/records/MemberAwards'
import { useMemo, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Award, BookOpen, Code2, ExternalLink, FileText, Flag, MessageSquare, Pencil, ThumbsUp, Users } from 'lucide-react'
import PageHeading from '../../components/PageHeading'
import { Skeleton, SkeletonGroup } from '../../components/common/Skeleton'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { getMemberReputation, listPostsByAuthor } from '../../services/communityApi'
import { getMemberProfile, getMemberSolves, type MemberProfile as Profile } from '../../services/memberProfileApi'
import { queryKeys } from '../../services/queryKeys'
import { badgeLabel, isHttpsUrl, linkDisplay, PROFILE_LINK_TYPES } from '../../utils/memberProfile'
import { findStudy } from '../study/studies'
import { JUDGE_TIER_FAMILIES, judgeTier } from '../study/exercises/judgeTiers'
import { JudgeTierBadge } from '../study/exercises/JudgeTierBadge'
import { useNumberedCatalog } from '../study/exercises/useNumberedCatalog'
import { CTF_CATEGORIES } from '../ctf/ctfLabels'
import CommunityPostRow from '../community/CommunityPostRow'
import { useBookmarkMutation } from '../community/useBookmarkMutation'
import ProfileAvatar from './ProfileAvatar'
import './members.css'

// DESIGN.md values: panels r16 + 1px line + 24 inside, chips 24 high 12/600 pill, buttons 44 high 14/700 pill.
const panelClass = 'min-w-0 rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] p-5 sm:p-6'
const chipClass = 'inline-flex h-6 items-center gap-1 rounded-full border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] px-2.5 text-xs font-semibold text-[var(--app-text)]'
const accentChipClass = 'inline-flex h-6 items-center gap-1 rounded-full border border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] px-2.5 text-xs font-semibold text-[var(--app-accent-text)]'
const primaryButtonClass = 'apple-action-primary inline-flex h-11 shrink-0 items-center justify-center gap-2 px-5 text-sm'
const secondaryButtonClass = 'apple-action-secondary inline-flex h-11 items-center justify-center gap-2 px-5 text-sm'
// Tool-page title. `!` because the shared .page-heading > h1.page-title rule sits outside Tailwind's layers.
const titleClass = 'break-words text-[length:clamp(1.75rem,3vw,2.75rem)]! leading-[1.2]! font-bold'
const listTitleClass = 'mb-2 text-xs font-semibold text-[var(--app-subtle)]'
const rowClass = 'flex min-h-11 items-center justify-between gap-3 py-2'
const rowLinkClass = 'min-w-0 truncate text-sm font-semibold text-[var(--app-text)] hover:text-[var(--app-accent-text)] hover:underline'
const metaClass = 'text-[13px] tabular-nums text-[var(--app-subtle)]'

// The judge's tier families, harder first, with unrated last; their colours come from .judge-tier.
const TIER_FAMILIES = [...JUDGE_TIER_FAMILIES.slice(1), JUDGE_TIER_FAMILIES[0]]

const shortDate = (value: string | number) => new Date(value).toLocaleDateString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' })

export default function MemberProfile() {
  const { studentId = '' } = useParams()
  const profileQuery = useQuery({
    queryKey: queryKeys.members.profile(studentId),
    queryFn: () => getMemberProfile(studentId),
    enabled: Boolean(studentId),
    retry: false,
  })
  const profile = profileQuery.data
  useDocumentTitle(profile?.name)

  if (profileQuery.isPending) {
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
    const missing = (profileQuery.error as { status?: number } | null)?.status === 404
    return (
      <div className="member-profile min-w-0">
        <PageHeading className={titleClass}>{missing ? '회원을 찾을 수 없습니다.' : '프로필을 불러오지 못했습니다.'}</PageHeading>
        <p className="mt-3 text-lg leading-relaxed text-[var(--app-muted)]">{missing ? '학번이 바뀌었거나 탈퇴한 회원일 수 있어요.' : '잠시 후 다시 시도해 주세요.'}</p>
        <Link to="/community" className={`${secondaryButtonClass} mt-6`}>커뮤니티로 가기</Link>
      </div>
    )
  }

  return (
    <div className="member-profile min-w-0">
      <ProfileHeader profile={profile} />
      <div className="grid gap-6 lg:grid-cols-2">
        <AlgorithmSection studentId={profile.studentId} mine={profile.mine} />
        <CtfSection profile={profile} />
        <StudySection profile={profile} />
        <CommunitySection studentId={profile.studentId} />
      </div>
      <MemberAwards studentId={profile.studentId} className="mt-6" />
      <div className="mt-6"><PostsSection studentId={profile.studentId} mine={profile.mine} /></div>
    </div>
  )
}

function ProfileHeader({ profile }: { profile: Profile }) {
  const featured = profile.featuredBadges
    .map((id) => profile.badges.find((badge) => badge.id === id))
    .filter((badge) => badge !== undefined)
  const links = profile.links.filter((link) => isHttpsUrl(link.url))
  return (
    // A page header, not a panel: crumb, title, lede, then the actions on the right.
    <header className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-6" aria-labelledby="member-profile-name" data-profile-color={profile.color}>
      <ProfileAvatar name={profile.name} color={profile.color} size="lg" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <PageHeading id="member-profile-name" className={titleClass}>{profile.name}</PageHeading>
          </div>
          {profile.mine && (
            <Link to="/settings#settings-customize" className={primaryButtonClass}>
              <Pencil size={16} aria-hidden="true" />프로필 꾸미기
            </Link>
          )}
        </div>
        {profile.headline
          ? <p className="mt-3 max-w-prose text-lg leading-relaxed text-[var(--app-muted)]">{profile.headline}</p>
          : profile.mine && <p className="mt-3 text-sm text-[var(--app-subtle)]">한 줄 소개를 적으면 여기에 보여요.</p>}
        {(profile.generation || featured.length > 0 || profile.interests.length > 0) && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {profile.generation && <span className={chipClass}>{profile.generation}기</span>}
            {featured.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label="대표 배지">
                {featured.map((badge) => (
                  <li key={badge.id} className={accentChipClass}><Award size={12} aria-hidden="true" />{badgeLabel(badge)}</li>
                ))}
              </ul>
            )}
            {profile.interests.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label="관심 분야">
                {profile.interests.map((interest) => <li key={interest} className={chipClass}>{interest}</li>)}
              </ul>
            )}
          </div>
        )}
        {links.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2" aria-label="링크">
            {links.map((link, index) => (
              <li key={`${link.type}-${index}`} className="min-w-0">
                <a href={link.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-9 max-w-full items-center gap-1.5 text-sm font-semibold text-[var(--app-accent-text)] underline-offset-2 hover:underline">
                  <ExternalLink size={14} aria-hidden="true" />
                  <span className="text-[var(--app-muted)]">{PROFILE_LINK_TYPES.find((type) => type.value === link.type)?.label ?? '링크'}</span>
                  <span className="truncate">{linkDisplay(link.url)}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
        {profile.bio && (
          // Plain text: React escapes it, and the line breaks the member typed are kept.
          <p className="mt-5 max-w-prose whitespace-pre-line break-words text-base leading-relaxed text-[var(--app-text)]">{profile.bio}</p>
        )}
      </div>
    </header>
  )
}

function Section({ title, icon, summary, children }: { title: string; icon: ReactNode; summary?: ReactNode; children: ReactNode }) {
  return (
    <section className={panelClass} aria-label={title}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[22px] font-bold leading-[1.3] text-[var(--app-text)]">{icon}{title}</h2>
        {summary}
      </div>
      {children}
    </section>
  )
}

function Count({ value, unit }: { value: number; unit: string }) {
  return <p className="ui-error"><span className="text-2xl font-bold tabular-nums text-[var(--app-text)]">{value.toLocaleString('ko-KR')}</span> {unit}</p>
}

// DESIGN.md EmptyState: the situation in one line and, on your own profile, the one next step.
function Empty({ mine, text, action, to }: { mine: boolean; text: string; action: string; to: string }) {
  return (
    <div className="py-12 text-center">
      <p className="text-base font-bold text-[var(--app-text)]">{text}</p>
      {mine && <Link to={to} className={`${secondaryButtonClass} mt-4`}>{action}</Link>}
    </div>
  )
}

function AlgorithmSection({ studentId, mine }: { studentId: string; mine: boolean }) {
  const catalog = useNumberedCatalog()
  const solvesQuery = useQuery({
    queryKey: queryKeys.members.solves(studentId),
    queryFn: ({ signal }) => getMemberSolves(studentId, signal),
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
      summary={<p className="ui-error">강의 <span className="text-2xl font-bold tabular-nums text-[var(--app-text)]">{study.chaptersDone}</span>장 · 완주 <span className="text-2xl font-bold tabular-nums text-[var(--app-text)]">{study.coursesCompleted}</span>과목</p>}>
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

function CommunitySection({ studentId }: { studentId: string }) {
  const reputationQuery = useQuery({
    queryKey: queryKeys.community.reputation(studentId),
    queryFn: () => getMemberReputation(studentId),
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
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {stats.map((item) => (
            <div key={item.label} className="rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] px-3 py-3 text-center">
              <item.icon size={16} className="mx-auto text-[var(--app-subtle)]" aria-hidden="true" />
              <p className="mt-1.5 text-lg font-bold tabular-nums text-[var(--app-text)]">{Number(item.value).toLocaleString('ko-KR')}</p>
              <p className="text-xs font-semibold text-[var(--app-subtle)]">{item.label}</p>
            </div>
          ))}
        </div>
      )}
    </Section>
  )
}

function PostsSection({ studentId, mine }: { studentId: string; mine: boolean }) {
  const navigate = useNavigate()
  const bookmarkMutation = useBookmarkMutation()
  const postsQuery = useQuery({
    queryKey: queryKeys.community.byAuthor(studentId),
    queryFn: async () => {
      const result = await listPostsByAuthor(studentId)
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
      <div className="space-y-3">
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
