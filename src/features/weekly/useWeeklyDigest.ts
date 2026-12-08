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
