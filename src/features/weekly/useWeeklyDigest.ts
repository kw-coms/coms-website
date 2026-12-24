import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../../contexts/useAuth'
import { getWeeklyDigest } from '../../services/weeklyApi'

/** Keyed by member and idle until the member is known, so one member never sees another's cache. */
export function useWeeklyDigest() {
  const { user } = useAuth()
  const studentId = user?.studentId
  return useQuery({
    queryKey: ['weekly', 'digest', studentId],
    queryFn: getWeeklyDigest,
    enabled: Boolean(studentId),
    staleTime: 5 * 60_000,
  })
}

/** The digest in one line of counts. */
export function useWeeklySummary() {
  const { data } = useWeeklyDigest()
  const count = (key: string) => data?.sections.find((section) => section.key === key)?.items.length ?? 0
  return data ? `일정 ${count('schedule')}건 · 새 공지 ${count('notices')}건 · 내 스터디 ${count('study')}회차` : '일정·공지·스터디를 한 번에 봅니다'
}
