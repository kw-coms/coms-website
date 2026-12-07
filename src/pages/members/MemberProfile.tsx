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
import { judgeTier } from '../study/exercises/judgeTiers'
import { JudgeTierBadge } from '../study/exercises/JudgeTierBadge'
import { useNumberedCatalog } from '../study/exercises/useNumberedCatalog'
import { CTF_CATEGORIES } from '../ctf/ctfLabels'
import CommunityPostRow from '../community/CommunityPostRow'
import { useBookmarkMutation } from '../community/useBookmarkMutation'
import ProfileAvatar from './ProfileAvatar'

const cardClass = 'apple-board-shell p-5 sm:p-6'
const chipClass = 'inline-flex items-center gap-1 rounded-full border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] px-3 py-1 text-xs font-bold text-[var(--app-text)]'

// Bar fills, mid-tones that read on both themes; the labels beside them carry the meaning.
const TIER_FAMILIES = [
  { key: 'bronze', label: '브론즈', color: '#ad6a3f' },
  { key: 'silver', label: '실버', color: '#8a9bb3' },
  { key: 'gold', label: '골드', color: '#d4a43a' },
  { key: 'platinum', label: '플래티넘', color: '#3fa69a' },
  { key: 'diamond', label: '다이아몬드', color: '#4a9fe0' },
  { key: 'ruby', label: '루비', color: '#e0517f' },
  { key: 'master', label: '마스터', color: '#9b6fe0' },
  { key: 'unrated', label: '미평가', color: 'var(--app-hairline-strong)' },
]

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
      <SkeletonGroup label="회원 프로필을 불러오는 중">
        <div className={`${cardClass} space-y-4`}>
          <Skeleton className="size-20 rounded-full" />
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </SkeletonGroup>
    )
  }
  if (!profile) {
    const missing = (profileQuery.error as { status?: number } | null)?.status === 404
    return (
      <section className={`${cardClass} text-center`}>
        <PageHeading className="text-xl font-black">{missing ? '회원을 찾을 수 없습니다.' : '프로필을 불러오지 못했습니다.'}</PageHeading>
        <Link to="/community" className="apple-action-secondary mt-4 inline-flex px-4 py-2 text-sm">커뮤니티로 가기</Link>
      </section>
    )
  }

  return (
    <div className="min-w-0 space-y-5">
      <ProfileHeader profile={profile} />
      <div className="grid gap-5 lg:grid-cols-2">
        <AlgorithmSection studentId={profile.studentId} mine={profile.mine} />
        <CtfSection profile={profile} />
        <StudySection profile={profile} />
        <CommunitySection studentId={profile.studentId} />
      </div>
      <PostsSection studentId={profile.studentId} mine={profile.mine} />
    </div>
  )
}

function ProfileHeader({ profile }: { profile: Profile }) {
  const featured = profile.featuredBadges
    .map((id) => profile.badges.find((badge) => badge.id === id))
    .filter((badge) => badge !== undefined)
  const links = profile.links.filter((link) => isHttpsUrl(link.url))
  return (
    <section className="apple-board-shell" aria-labelledby="member-profile-name" data-profile-color={profile.color}>
      <div className="px-5 py-6 sm:px-8 sm:py-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <ProfileAvatar name={profile.name} color={profile.color} size="lg" />
          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
              <PageHeading id="member-profile-name" className="apple-display break-words text-3xl sm:text-4xl">{profile.name}</PageHeading>
              {profile.generation && <span className={`${chipClass} mb-1.5`}>{profile.generation}기</span>}
            </div>
            {profile.headline
              ? <p className="text-base font-semibold text-[var(--app-text)] sm:text-lg">{profile.headline}</p>
              : profile.mine && <p className="text-sm font-semibold text-[var(--app-muted)]">한 줄 소개를 적으면 여기에 보여요.</p>}
            {featured.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label="대표 배지">
                {featured.map((badge) => (
                  <li key={badge.id} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] px-3 py-1 text-xs font-black text-[var(--app-accent-text)]">
                    <Award size={13} aria-hidden="true" />{badgeLabel(badge)}
                  </li>
                ))}
              </ul>
            )}
            {profile.interests.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label="관심 분야">
                {profile.interests.map((interest) => <li key={interest} className={chipClass}>{interest}</li>)}
              </ul>
            )}
            {links.length > 0 && (
              <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label="링크">
                {links.map((link) => (
                  <li key={link.url}>
                    <a href={link.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-full items-center gap-1.5 text-sm font-semibold text-[var(--app-accent-text)] underline-offset-2 hover:underline">
                      <ExternalLink size={14} aria-hidden="true" />
                      <span className="text-[var(--app-muted)]">{PROFILE_LINK_TYPES.find((type) => type.value === link.type)?.label ?? '링크'}</span>
                      <span className="truncate">{linkDisplay(link.url)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {profile.mine && (
            <Link to="/settings#settings-customize" className="apple-action-primary inline-flex shrink-0 items-center justify-center gap-1.5 px-4 py-2.5 text-sm">
              <Pencil size={14} aria-hidden="true" />프로필 꾸미기
            </Link>
          )}
        </div>
        {profile.bio && (
          // Plain text: React escapes it, and the line breaks the member typed are kept.
          <p className="mt-5 whitespace-pre-line break-words border-t border-[var(--app-hairline)] pt-5 text-sm leading-7 text-[var(--app-text)]">{profile.bio}</p>
        )}
      </div>
    </section>
  )
}

function Section({ title, icon, summary, children }: { title: string; icon: ReactNode; summary?: ReactNode; children: ReactNode }) {
  return (
    <section className={`${cardClass} min-w-0`} aria-label={title}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-black text-[var(--app-text)]">{icon}{title}</h2>
        {summary}
      </div>
      {children}
    </section>
  )
}

function Count({ value, unit }: { value: number; unit: string }) {
  return <p className="text-sm font-bold text-[var(--app-muted)]"><span className="text-2xl font-black text-[var(--app-text)]">{value.toLocaleString('ko-KR')}</span> {unit}</p>
}

function Empty({ mine, text, action, to }: { mine: boolean; text: string; action: string; to: string }) {
  return (
    <div className="rounded-lg border border-dashed border-[var(--app-hairline-strong)] px-4 py-6 text-center">
      <p className="text-sm font-semibold text-[var(--app-muted)]">{text}</p>
      {mine && <Link to={to} className="apple-action-secondary mt-3 inline-flex px-4 py-2 text-sm">{action}</Link>}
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
    return TIER_FAMILIES.map((family) => ({ ...family, count: counts.get(family.key) ?? 0 })).filter((family) => family.count > 0)
  }, [solved, byNumber])

  return (
    <Section title="알고리즘" icon={<Code2 size={17} aria-hidden="true" />} summary={solvesQuery.isSuccess && <Count value={solved.length} unit="문제 해결" />}>
      {solvesQuery.isPending && <Skeleton className="h-24 w-full" />}
      {solvesQuery.isError && <p className="text-sm font-semibold text-[var(--app-muted)]">풀이 기록을 불러오지 못했습니다.</p>}
      {solvesQuery.isSuccess && solved.length === 0 && (
        <Empty mine={mine} text="아직 푼 문제가 없어요." action="알고리즘 문제 풀러 가기" to="/study/algorithms" />
      )}
      {solvesQuery.isSuccess && solved.length > 0 && (
        <div className="space-y-4">
          <div>
            <div className="flex h-3 overflow-hidden rounded-full bg-[var(--app-surface-soft)]" role="img"
              aria-label={`티어별 푼 문제: ${families.map((family) => `${family.label} ${family.count}`).join(', ')}`}>
              {families.map((family) => <span key={family.key} style={{ width: `${(family.count / solved.length) * 100}%`, background: family.color }} />)}
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-[var(--app-muted)]" aria-hidden="true">
              {families.map((family) => (
                <li key={family.key} className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full" style={{ background: family.color }} />{family.label} {family.count}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="mb-2 text-xs font-black text-[var(--app-subtle)]">최근 푼 문제</h3>
            <ul className="divide-y divide-[var(--app-hairline)]">
              {solvesQuery.data.recent.slice(0, 5).map((entry) => {
                const problem = byNumber.get(entry.number)
                return (
                  <li key={entry.number} className="flex items-center justify-between gap-3 py-2">
                    <Link to={`/study/algorithms/${entry.number}`} className="min-w-0 truncate text-sm font-bold text-[var(--app-text)] hover:text-[var(--app-accent-text)] hover:underline">
                      {entry.number}번{problem ? ` ${problem.title}` : ''}
                    </Link>
                    <span className="flex shrink-0 items-center gap-2">
                      {problem && <JudgeTierBadge problem={problem} />}
                      <time className="text-xs text-[var(--app-subtle)]" dateTime={new Date(entry.at).toISOString()}>{shortDate(entry.at)}</time>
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
            <h3 className="mb-2 text-xs font-black text-[var(--app-subtle)]">최근 푼 문제</h3>
            <ul className="divide-y divide-[var(--app-hairline)]">
              {ctf.recent.map((solve) => (
                <li key={solve.id} className="flex items-center justify-between gap-3 py-2">
                  <Link to={`/study/ctf/${solve.number}`} className="min-w-0 truncate text-sm font-bold text-[var(--app-text)] hover:text-[var(--app-accent-text)] hover:underline">
                    {solve.number}번 {solve.title}
                  </Link>
                  <time className="shrink-0 text-xs text-[var(--app-subtle)]" dateTime={solve.solvedAt}>{shortDate(solve.solvedAt)}</time>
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
      summary={<p className="text-sm font-bold text-[var(--app-muted)]">강의 <span className="text-2xl font-black text-[var(--app-text)]">{study.chaptersDone}</span>장 · 완주 <span className="text-2xl font-black text-[var(--app-text)]">{study.coursesCompleted}</span>과목</p>}>
      {study.courses.length === 0 ? (
        <Empty mine={mine} text="아직 들은 강의가 없어요." action="스터디 강의 보러 가기" to="/study" />
      ) : (
        <ul className="space-y-3">
          {study.courses.slice(0, 6).map((course) => {
            const title = findStudy(course.courseId)?.title ?? course.courseId
            const percent = Math.round((course.chaptersDone / Math.max(course.chapterTotal, 1)) * 100)
            return (
              <li key={course.courseId}>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <Link to={`/study/${course.courseId}`} className="min-w-0 truncate font-bold text-[var(--app-text)] hover:text-[var(--app-accent-text)] hover:underline">{title}</Link>
                  <span className="shrink-0 text-xs font-semibold text-[var(--app-muted)]">
                    {course.completed ? '완주' : `${course.chaptersDone}/${course.chapterTotal}장`}{course.practicesDone > 0 ? ` · 실습 ${course.practicesDone}` : ''}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--app-surface-soft)]" aria-hidden="true">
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
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] px-3 py-1 text-xs font-black text-[var(--app-accent-text)]">
          <Award size={13} aria-hidden="true" />{reputation.tierLabel} · {(reputation.score ?? 0).toLocaleString('ko-KR')}점
        </span>
      )}>
      {reputationQuery.isPending && <Skeleton className="h-20 w-full" />}
      {reputationQuery.isError && <p className="text-sm font-semibold text-[var(--app-muted)]">평판 정보를 불러오지 못했습니다.</p>}
      {reputation && (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {stats.map((item) => (
            <div key={item.label} className="rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] px-3 py-3 text-center">
              <item.icon size={16} className="mx-auto text-[var(--app-subtle)]" aria-hidden="true" />
              <p className="mt-1.5 text-lg font-black text-[var(--app-text)]">{Number(item.value).toLocaleString('ko-KR')}</p>
              <p className="text-[11px] font-semibold text-[var(--app-subtle)]">{item.label}</p>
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
      {postsQuery.isError && <p className="text-sm font-semibold text-[var(--app-muted)]">{postsQuery.error?.message || '작성한 글을 불러오지 못했습니다.'}</p>}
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
