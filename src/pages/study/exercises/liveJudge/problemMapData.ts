import { judgeTier, votedProblem } from '../judgeTiers'
import type { CtfCategory, CtfSummary } from '../../../../services/ctfApi'
import { ctfEffectiveTier, ctfPath } from '../../../ctf/ctfFilter'
import { numberedProblemPath } from '../problemNumbers'

// The data behind the problem map of the algorithm hub and the CTF catalog: every numbered algorithm problem the app lists, and every CTF
// challenge the public catalog API returns. Nothing here is typed by hand.

export type MapCell = { key: string; title: string; tier: number; to: string; label: string }
export type AlgorithmCell = MapCell & { number: number; topics: number[] }
export type CtfCell = MapCell & { category: CtfCategory }

type NumberedEntry = { number: number; problem: { title: string; level: number; difficultyTier?: number; topics: string[] } }

export const TOPIC_CHIPS = 14

/** The most common topics, most frequent first (ties keep first-seen order). */
export function topTopics(entries: Pick<NumberedEntry['problem'], 'topics'>[], limit = TOPIC_CHIPS): string[] {
  const counts = new Map<string, number>()
  for (const { topics } of entries) for (const topic of topics) counts.set(topic, (counts.get(topic) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([topic]) => topic)
}

/** `stats` carries the members' voted tier per problem number, so a cell is as bright as the list's badge says. */
export function buildAlgorithmCells(entries: NumberedEntry[], stats?: Record<number, { votedTier?: number } | undefined>): { cells: AlgorithmCell[]; topics: string[] } {
  const topics = topTopics(entries.map((entry) => entry.problem))
  const cells = [...entries].sort((a, b) => a.number - b.number).map(({ number, problem }) => {
    const tier = judgeTier(votedProblem(problem, stats?.[number]))
    return {
      key: `a${number}`,
      number,
      title: problem.title,
      tier: tier.value,
      to: numberedProblemPath(number),
      label: `${number}번 ${problem.title} ${tier.label}`,
      topics: problem.topics.map((topic) => topics.indexOf(topic)).filter((i) => i >= 0),
    }
  })
  return { cells, topics }
}

export function buildCtfCells(challenges: CtfSummary[]): CtfCell[] {
  return challenges.map((challenge) => {
    const tier = ctfEffectiveTier(challenge)
    return {
      key: `c${challenge.id}`,
      title: challenge.title,
      tier: tier.value,
      to: ctfPath(challenge),
      label: `CTF ${challenge.number === undefined ? '' : `${challenge.number}번 `}${challenge.title} ${tier.label}`,
      category: challenge.category,
    }
  })
}

/** Loaded on demand: the problem set is large and only the map needs all of it at once. */
export const loadAlgorithmCells = () => import('../problems').then((m) => buildAlgorithmCells(m.numberedExercises))

/** 0..4 brightness step of a tier: Bronze, Silver, Gold, Platinum, Diamond and above (unrated is the dimmest). */
export const brightness = (tier: number): 0 | 1 | 2 | 3 | 4 => (tier <= 5 ? 0 : tier <= 10 ? 1 : tier <= 15 ? 2 : tier <= 20 ? 3 : 4)
