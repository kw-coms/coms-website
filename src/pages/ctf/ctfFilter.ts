import type { CtfCategory, CtfSummary } from '../../services/ctfApi'
import { judgeTier, votedProblem } from '../study/exercises/judgeTiers'
import { CTF_CATEGORIES } from './ctfLabels'

export type CtfStatus = '' | 'solved' | 'unsolved'
/** `number` is the default, like the algorithm catalog; `recommended` is the easy-first order; `newest` is the highest number first. */
export type CtfSort = 'recommended' | 'number' | 'newest' | 'title' | 'hard' | 'solved' | 'fewest'
/** The tier families the catalog spans; CtfCatalog.MAX_TIER keeps every challenge at Platinum I or below. */
export const CTF_TIER_FAMILIES = [['bronze', '브론즈'], ['silver', '실버'], ['gold', '골드'], ['platinum', '플래티넘']] as const
export type CtfTierFamily = typeof CTF_TIER_FAMILIES[number][0]
export type CtfFilters = { query: string; category: CtfCategory | ''; tier: CtfTierFamily | ''; status: CtfStatus; favorites: boolean; unsolvedByAll: boolean; sort: CtfSort }

/** The tier members see: the club's vote once it counts, like the algorithm catalog. */
/** Mirrors CtfCatalog.MAX_TIER (Platinum I): votes and medians above it count as this tier. */
export const CTF_MAX_TIER = 20
/** The vote stats for JudgeTierBadge, with the median clamped to the catalog's range. */
export const ctfVoted = (item: Pick<CtfSummary, 'votes' | 'votedTier'>) => ({ votes: item.votes, votedTier: item.votedTier ? Math.min(item.votedTier, CTF_MAX_TIER) : undefined })
export const ctfEffectiveTier = (item: CtfSummary) => judgeTier(votedProblem({ level: 1, difficultyTier: item.tier ?? 0 }, ctfVoted(item)))
export const ctfTierFamily = (item: CtfSummary) => ctfEffectiveTier(item).family

/** Reads the catalog URL params; `status` only applies to signed-in members. */
export function parseCtfFilters(params: URLSearchParams, signedIn: boolean): CtfFilters {
  const category = params.get('category') ?? ''
  const tier = params.get('tier') ?? ''
  const status = params.get('status') ?? ''
  const sort = params.get('sort') ?? ''
  return {
    query: params.get('q') ?? '',
    category: Object.hasOwn(CTF_CATEGORIES, category) ? category as CtfCategory : '',
    tier: CTF_TIER_FAMILIES.some(([key]) => key === tier) ? tier as CtfTierFamily : '',
    status: signedIn && (status === 'solved' || status === 'unsolved') ? status : '',
    favorites: signedIn && params.get('fav') === '1',
    unsolvedByAll: params.get('nobody') === '1',
    // An old `?sort=points` link falls back to the number order: points are no longer shown.
    sort: sort === 'solved' || sort === 'recommended' || sort === 'newest' || sort === 'title' || sort === 'hard' || sort === 'fewest' ? sort : 'number',
  }
}

export function filterCtf(items: readonly CtfSummary[], f: CtfFilters, solved: ReadonlySet<string>, favorites: readonly string[]): CtfSummary[] {
  const term = f.query.trim().replace(/^#/, '').toLocaleLowerCase('ko-KR')
  const exactNumber = /^\d+$/.test(term) && items.some((item) => String(item.number) === term)
  // An old backend sends no numbers: the default order is then the easy-first one.
  const sort = f.sort === 'number' && !items.some((item) => item.number !== undefined) ? 'recommended' : f.sort
  const numberMatch = (item: CtfSummary) => item.number !== undefined && (exactNumber ? String(item.number) === term : String(item.number).startsWith(term))
  return items.filter((item) =>
    (!f.category || item.category === f.category) &&
    (!f.tier || ctfTierFamily(item) === f.tier) &&
    (f.status !== 'solved' && f.status !== 'unsolved' || solved.has(item.id) === (f.status === 'solved')) &&
    (!f.favorites || favorites.includes(item.id)) &&
    (!f.unsolvedByAll || item.solvedCount === 0) &&
    (!term || numberMatch(item) || `${item.title} ${item.summary} ${CTF_CATEGORIES[item.category]}`.toLocaleLowerCase('ko-KR').includes(term) || (!/^\d+$/.test(term) && item.id.toLocaleLowerCase('ko-KR').includes(term))),
  ).sort((a, b) => {
    if (sort === 'solved') return b.solvedCount - a.solvedCount || a.id.localeCompare(b.id)
    if (sort === 'fewest') return a.solvedCount - b.solvedCount || a.id.localeCompare(b.id)
    if (sort === 'newest') return (b.number ?? -Infinity) - (a.number ?? -Infinity) || a.id.localeCompare(b.id)
    if (sort === 'title') return a.title.localeCompare(b.title, 'ko-KR') || a.id.localeCompare(b.id)
    if (sort === 'hard') return ctfEffectiveTier(b).value - ctfEffectiveTier(a).value || a.id.localeCompare(b.id)
    if (sort === 'recommended') return ctfEffectiveTier(a).value - ctfEffectiveTier(b).value || a.id.localeCompare(b.id)
    return (a.number ?? Infinity) - (b.number ?? Infinity) || a.id.localeCompare(b.id)
  })
}

/** The URL segment that opens a challenge: its number, or the id while the backend sends no numbers. */
export const ctfRef = (item: Pick<CtfSummary, 'id' | 'number'>) => String(item.number ?? item.id)
export const ctfPath = (item: Pick<CtfSummary, 'id' | 'number'>, search = '') => `/study/ctf/${encodeURIComponent(ctfRef(item))}${search}`
