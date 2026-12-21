import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../../../contexts/useAuth'
import { getCtfProgress, listCtfChallenges } from '../../../services/ctfApi'
import { listStudyCourseProgress } from '../../../services/studyCourseProgressApi'
import { getRating, listRatings, ratingKey, ratingsKey, type RatingEntry, type RatingKind } from '../../../services/ratingApi'
import { studyProgressKey } from '../progress/useCourseProgress'
import { weightedRating, type CourseDone, type Rated } from '../unitModel'

/** Who is looking: a member (progress is loaded) or a guest (it is not). `loading` while the account is still being checked. */
export function useViewer() {
  const { user, loading } = useAuth()
  return { user, loading, memberId: String(user?.studentId ?? '') }
}

/** Every course's progress of the signed-in member, keyed by course id. Null for guests and while loading or failed. */
export function useAllProgress() {
  const { memberId } = useViewer()
  const query = useQuery({ queryKey: studyProgressKey(memberId), queryFn: listStudyCourseProgress, enabled: Boolean(memberId) })
  const byCourse = useMemo(() => {
    if (!query.isSuccess || !Array.isArray(query.data)) return null
    const map: Record<string, CourseDone> = {}
    for (const row of query.data) if (row && typeof row.courseId === 'string') map[row.courseId] = { chapters: Array.isArray(row.chapters) ? row.chapters : [], practices: Array.isArray(row.practices) ? row.practices : [] }
    return map
  }, [query.isSuccess, query.data])
  return { query, byCourse }
}

/** The CTF catalogue (public) and, for members, the ids they solved. */
export function useCtf() {
  const { memberId } = useViewer()
  const challenges = useQuery({ queryKey: ['ctf', 'challenges'], queryFn: listCtfChallenges })
  const progress = useQuery({ queryKey: ['ctf', 'progress', memberId], queryFn: getCtfProgress, enabled: Boolean(memberId) })
  const solved = useMemo(() => new Set(progress.data?.solvedIds ?? []), [progress.data])
  // `failed` lets a screen say so instead of showing the missing CTF problems as zero.
  return { all: challenges.data ?? null, solved, failed: challenges.isError || progress.isError }
}

/** Average rating and count of every rated unit, one request. */
export function useUnitRatings() {
  const query = useQuery({ queryKey: ratingsKey('UNIT'), queryFn: () => listRatings('UNIT') })
  const byId = useMemo(() => {
    const map: Record<string, RatingEntry> = {}
    for (const entry of Array.isArray(query.data) ? query.data : []) map[entry.id] = entry
    return map
  }, [query.data])
  const rated = (ids: string[]): Rated => weightedRating(ids.map((id) => byId[id] ?? { average: null, count: 0 }))
  return { byId, rated }
}

/** One member-aware summary (average, count, mine) shared by the rail's average and the picker. */
export function useRating(kind: RatingKind, id: string, memberId: string) {
  return useQuery({ queryKey: ratingKey(kind, id, memberId), queryFn: () => getRating(kind, id) })
}
