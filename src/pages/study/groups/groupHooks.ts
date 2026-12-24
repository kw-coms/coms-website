import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../../../contexts/useAuth'
import { getStudyRoster, listStudySessions, type GroupView, type RosterRow, type StudySession } from '../../../services/studyGroupApi'

export function useAction(invalidate: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<unknown>, refreshAfter = true) {
    if (busy) return
    setBusy(true); setError('')
    try { await action(); if (refreshAfter) invalidate() }
    catch (cause) { setError(cause instanceof Error ? cause.message : '요청을 처리하지 못했습니다.') }
    finally { setBusy(false) }
  }
  return { busy, error, run, clear: () => setError('') }
}

export function useRounds(group: GroupView) {
  const { user } = useAuth()
  return useQuery({ queryKey: ['study', group.id, user?.studentId, 'sessions'], queryFn: () => listStudySessions(group.id), enabled: Boolean(group.manager || group.myMembership?.status === 'APPROVED') })
}

/** The roster of one round and the manual mark, shared by the club card and the study room's card. */
export function useRoster(group: GroupView, session: StudySession, manage: boolean, refresh: () => void) {
  const { user } = useAuth()
  // Only a manager gets the other members' ids, so a roster read before a role change is never reused after it.
  const query = useQuery({ queryKey: ['study', group.id, user?.studentId, 'session', session.id, 'roster', manage], queryFn: () => getStudyRoster(group.id, session.id), enabled: Boolean(group.manager || group.myMembership?.status === 'APPROVED') })
  const refreshRoster = () => { void query.refetch(); refresh() }
  const mark = useAction(refreshRoster)
  return { query, mark, refresh: refreshRoster }
}

export const presentCount = (rows: RosterRow[]) => rows.filter(row => row.status === 'PRESENT' || row.status === 'LATE').length
