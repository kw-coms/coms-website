import { useEffect, useReducer } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { nextRecruitBoundary, type RecruitSettingsLike } from '../utils/recruitState'

const MAX_TIMEOUT_MS = 2 ** 31 - 1

/**
 * Re-renders the page when the recruit state can change by itself: at the PERIOD start, at its end and
 * at Seoul midnight (the D-n count), so a tab left open flips to "모집 중" or "모집 마감" without a reload.
 * Coming back to the tab also refetches the settings, since the admin may have switched the mode meanwhile.
 * setTimeout cannot wait longer than ~24.8 days, so a far boundary is reached in capped steps.
 */
export function useRecruitClock(settings: RecruitSettingsLike | null | undefined) {
  const [, tick] = useReducer((n: number) => n + 1, 0)
  const queryClient = useQueryClient()
  const mode = settings?.recruitMode
  const start = settings?.recruitStartAt
  const end = settings?.recruitEndAt

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const arm = () => {
      clearTimeout(timer)
      const now = Date.now()
      const next = nextRecruitBoundary({ recruitMode: mode, recruitStartAt: start, recruitEndAt: end, recruitmentStatus: '' }, now)
      if (next === null) return
      timer = setTimeout(() => { tick(); arm() }, Math.min(next - now + 250, MAX_TIMEOUT_MS))
    }
    const refresh = () => {
      if (document.visibilityState === 'hidden') return
      tick()
      void queryClient.invalidateQueries({ queryKey: ['site-settings', 'public'] })
      arm()
    }
    arm()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [mode, start, end, queryClient])
}
