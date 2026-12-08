import { useQuery } from '@tanstack/react-query'
import { getWeeklyDigest } from '../../services/weeklyApi'

export function useWeeklyDigest(enabled = true) {
  return useQuery({ queryKey: ['weekly', 'digest'], queryFn: getWeeklyDigest, enabled, staleTime: 5 * 60_000 })
}
