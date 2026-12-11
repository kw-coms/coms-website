import { useCallback, useMemo, useSyncExternalStore } from 'react'
import type { ChoiceQuestion } from './bank'
import type { CertificationTrack } from './certificationTypes'

// ponytail: progress lives in this browser only, per member and certification (like useFavorites).
// Upgrade path: a per-member API when members ask to see it on every device.
/** q: latest answer per question id (1 correct, 0 wrong; wrong ones are the 오답 노트). p: solved practical ids. */
export interface CertProgress { q: Record<string, 0 | 1>; p: string[] }

const PREFIX = 'coms-cert:v1:'
const MAX_ENTRIES = 600
const listeners = new Set<() => void>()
const EMPTY: CertProgress = { q: {}, p: [] }

export const progressKey = (owner: string, trackId: string) => `${PREFIX}${owner}:${trackId}`
function storage() {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}
function notify() { for (const listener of listeners) listener() }
function subscribe(listener: () => void) {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => { if (event.key === null || event.key.startsWith(PREFIX)) listener() }
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** A damaged or foreign entry reads as empty progress. */
export function parseProgress(raw: string | null | undefined): CertProgress {
  if (!raw) return EMPTY
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return EMPTY
    const { q, p } = parsed as { q?: unknown; p?: unknown }
    const answers: Record<string, 0 | 1> = {}
    if (q && typeof q === 'object') {
      for (const [id, value] of Object.entries(q as Record<string, unknown>).slice(0, MAX_ENTRIES)) {
        if (id.length <= 80 && (value === 0 || value === 1)) answers[id] = value
      }
    }
    const solved = Array.isArray(p) ? p.filter((id): id is string => typeof id === 'string' && id.length <= 80).slice(0, MAX_ENTRIES) : []
    return { q: answers, p: solved }
  } catch { return EMPTY }
}

/** Raw entries of several certifications under one string, so the snapshot is stable until one of them changes. */
export function useCertProgressMap(owner: string | null | undefined, trackIds: readonly string[]): Record<string, CertProgress> {
  const idsKey = trackIds.join(',')
  const snapshot = useSyncExternalStore(
    subscribe,
    () => (owner ? idsKey.split(',').map((id) => storage()?.getItem(progressKey(owner, id)) ?? '').join('\u0000') : ''),
    () => '',
  )
  return useMemo(() => {
    const raws = snapshot.split('\u0000')
    return Object.fromEntries(idsKey.split(',').map((id, index) => [id, parseProgress(raws[index])]))
  }, [snapshot, idsKey])
}

export function useCertProgress(owner: string | null | undefined, trackId: string) {
  const map = useCertProgressMap(owner, [trackId])
  const progress = map[trackId] ?? EMPTY
  const write = useCallback((change: (current: CertProgress) => CertProgress) => {
    if (!owner) return
    const key = progressKey(owner, trackId)
    try {
      const next = change(parseProgress(storage()?.getItem(key)))
      storage()?.setItem(key, JSON.stringify(next))
    } catch { /* progress stays unsaved for this visit */ }
    notify()
  }, [owner, trackId])
  const recordAnswers = useCallback((results: readonly { id: string; ok: boolean }[]) => write((current) => {
    const q = { ...current.q }
    for (const { id, ok } of results) q[id] = ok ? 1 : 0
    return { ...current, q }
  }), [write])
  const recordPractical = useCallback((id: string) => write((current) => current.p.includes(id) ? current : { ...current, p: [...current.p, id] }), [write])
  return { progress, recordAnswers, recordPractical }
}

export interface ProgressTotals { correct: number; wrong: number; solved: number }

/** Counts only ids that still exist in the track, so removed questions never inflate the numbers. */
export function writtenTotals(questions: readonly ChoiceQuestion[], progress: CertProgress): ProgressTotals {
  let correct = 0
  let wrong = 0
  for (const question of questions) {
    if (progress.q[question.id] === 1) correct++
    else if (progress.q[question.id] === 0) wrong++
  }
  return { correct, wrong, solved: new Set(progress.p).size }
}

export function practicalsSolved(track: Pick<CertificationTrack, 'practicals'>, progress: CertProgress) {
  const solved = new Set(progress.p)
  return track.practicals.filter((problem) => solved.has(problem.id)).length
}

/** Per topic: the chapter name is the section title in every track's data. */
export function topicStats(track: Pick<CertificationTrack, 'sections' | 'questions'>, progress: CertProgress) {
  return track.sections.map((section) => {
    const own = track.questions.filter((question) => question.chapter === section.title)
    const totals = writtenTotals(own, progress)
    return { id: section.id, title: section.title, total: own.length, correct: totals.correct, wrong: totals.wrong }
  })
}

export const wrongQuestions = (questions: readonly ChoiceQuestion[], progress: CertProgress) => questions.filter((question) => progress.q[question.id] === 0)

export const MOCK_QUESTIONS = 20
/** About 1.5 minutes a question, between the pace of the real written exams (about 1 to 1.8). */
export const MOCK_MINUTES = 30

/** Random picks across every topic; `random` is injectable so tests are deterministic. */
export function pickMockExam<T>(items: readonly T[], count = MOCK_QUESTIONS, random: () => number = Math.random): T[] {
  const pool = [...items]
  for (let index = pool.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1))
    ;[pool[index], pool[swap]] = [pool[swap], pool[index]]
  }
  return pool.slice(0, count)
}

/** The exam note as its original sentences, in order and untouched. */
export function examFacts(note: string): string[] {
  return note.trim().split(/(?<=[.])\s+/).filter(Boolean)
}
