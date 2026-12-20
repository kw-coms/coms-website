import type { CatalogProblemStats } from './clubApi'
import { JUDGE_TIER_FAMILIES, judgeTier, votedProblem } from './judgeTiers'
import { LANG_NAMES, type Exercise } from './types'

export type AlgorithmEntry = { number: number; problem: Exercise }
export type AlgorithmSort = 'number' | 'recent' | 'title' | 'easy' | 'hard' | 'solved' | 'fewest' | 'correct' | 'wrong' | 'likes'
export type AlgorithmFilters = { query: string; tier: string; language: string; status: '' | 'solved' | 'unsolved'; favorites: boolean; unsolvedByAll: boolean; sort: AlgorithmSort }
type Stats = Record<number, CatalogProblemStats> | undefined

const TIER_VALUES = new Set([...JUDGE_TIER_FAMILIES.map(({ value }) => value), ...Array.from({ length: 32 }, (_, value) => String(value))])
const LANG_VALUES = Object.keys(LANG_NAMES)
const SORT_VALUES: readonly AlgorithmSort[] = ['number', 'recent', 'title', 'easy', 'hard', 'solved', 'fewest', 'correct', 'wrong', 'likes']
// Sorts and the "nobody solved it" filter read the club's counts, which only members get.
const MEMBER_SORTS = new Set<AlgorithmSort>(['solved', 'fewest', 'correct', 'wrong', 'likes'])

/** Reads the catalog URL params; the list and the problem screen's previous/next links share this. */
export function parseAlgorithmFilters(params: URLSearchParams, signedIn: boolean, favoritesEnabled: boolean): AlgorithmFilters {
  const tier = params.get('tier') ?? ''
  const language = params.get('lang') ?? ''
  const status = params.get('status')
  const requestedSort = SORT_VALUES.find((value) => value === params.get('sort')) ?? 'number'
  return {
    query: params.get('q') ?? '',
    tier: TIER_VALUES.has(tier) ? tier : '',
    language: LANG_VALUES.includes(language) ? language : '',
    status: status === 'solved' || status === 'unsolved' ? status : '',
    favorites: favoritesEnabled && params.get('fav') === '1',
    unsolvedByAll: signedIn && params.get('nobody') === '1',
    sort: !signedIn && MEMBER_SORTS.has(requestedSort) ? 'number' : requestedSort,
  }
}

export const algorithmTier = (problem: Exercise, number: number, stats: Stats) => judgeTier(votedProblem(problem, stats?.[number]))

export function filterAlgorithms(entries: readonly AlgorithmEntry[], f: AlgorithmFilters, solved: ReadonlySet<number>, isFavorite: (number: number) => boolean, stats: Stats): AlgorithmEntry[] {
  const term = f.query.trim().replace(/^#/, '').toLocaleLowerCase('ko-KR')
  const exactNumber = /^\d+$/.test(term) && entries.some(({ number }) => String(number) === term)
  const acceptance = (item?: CatalogProblemStats) => item && item.accepted + item.wrong > 0 ? item.accepted / (item.accepted + item.wrong) : -1
  return entries.filter(({ problem, number }) =>
    (!f.tier || algorithmTier(problem, number, stats).family === f.tier || String(algorithmTier(problem, number, stats).value) === f.tier) &&
    (!f.language || problem.langs.some((lang) => lang === f.language)) &&
    (!f.status || solved.has(number) === (f.status === 'solved')) &&
    (!f.favorites || isFavorite(number)) &&
    // Without the counts there is nothing to compare: keep the list whole until they arrive.
    (!f.unsolvedByAll || !stats || (stats[number]?.solved ?? 0) === 0) &&
    (!term || (exactNumber ? String(number) === term : String(number).startsWith(term)) || problem.title.toLocaleLowerCase('ko-KR').includes(term) ||
      problem.topics.some((topic) => topic.toLocaleLowerCase('ko-KR').includes(term))),
  ).sort((left, right) => {
    const a = stats?.[left.number]
    const b = stats?.[right.number]
    let order = 0
    if (f.sort === 'recent') order = right.number - left.number
    if (f.sort === 'title') order = left.problem.title.localeCompare(right.problem.title, 'ko-KR')
    if (f.sort === 'easy') order = (algorithmTier(left.problem, left.number, stats).value || 32) - (algorithmTier(right.problem, right.number, stats).value || 32)
    if (f.sort === 'hard') order = algorithmTier(right.problem, right.number, stats).value - algorithmTier(left.problem, left.number, stats).value
    if (f.sort === 'solved') order = (b?.solved ?? 0) - (a?.solved ?? 0)
    if (f.sort === 'fewest') order = (a?.solved ?? 0) - (b?.solved ?? 0)
    if (f.sort === 'correct') order = acceptance(b) - acceptance(a)
    if (f.sort === 'wrong') {
      const leftRate = acceptance(a)
      const rightRate = acceptance(b)
      order = leftRate === rightRate ? 0 : leftRate < 0 ? 1 : rightRate < 0 ? -1 : leftRate - rightRate
    }
    if (f.sort === 'likes') order = (b?.likes ?? 0) - (a?.likes ?? 0)
    return order || left.number - right.number
  })
}
