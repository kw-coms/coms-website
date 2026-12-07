import type { CtfCategory, CtfSummary } from '../../services/ctfApi'
import { judgeTier } from '../study/exercises/judgeTiers'
import { CTF_CATEGORIES } from './ctfLabels'

export type CtfStatus = '' | 'solved' | 'unsolved'
/** `number` is the default, like the algorithm catalog; `recommended` is the easy-first order. */
export type CtfSort = 'recommended' | 'number' | 'points' | 'solved'
/** The tier families the catalog spans; CtfCatalog.MAX_TIER keeps every challenge at Platinum I or below. */
export const CTF_TIER_FAMILIES = [['bronze', '브론즈'], ['silver', '실버'], ['gold', '골드'], ['platinum', '플래티넘']] as const
export type CtfTierFamily = typeof CTF_TIER_FAMILIES[number][0]
export type CtfFilters = { query: string; category: CtfCategory | ''; tier: CtfTierFamily | ''; status: CtfStatus; favorites: boolean; sort: CtfSort }

export const ctfTierFamily = (item: CtfSummary) => judgeTier({ level: 1, difficultyTier: item.tier ?? 0 }).family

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
    sort: sort === 'points' || sort === 'solved' || sort === 'recommended' ? sort : 'number',
  }
}

export function filterCtf(items: readonly CtfSummary[], f: CtfFilters, solved: ReadonlySet<string>, favorites: readonly string[]): CtfSummary[] {
  const term = f.query.trim().toLocaleLowerCase('ko-KR')
  return items.filter((item) =>
    (!f.category || item.category === f.category) &&
    (!f.tier || ctfTierFamily(item) === f.tier) &&
    (f.status !== 'solved' && f.status !== 'unsolved' || solved.has(item.id) === (f.status === 'solved')) &&
    (!f.favorites || favorites.includes(item.id)) &&
    (!term || `${item.title} ${item.summary} ${CTF_CATEGORIES[item.category]}`.toLocaleLowerCase('ko-KR').includes(term)),
  ).sort((a, b) => {
    if (f.sort === 'points') return b.points - a.points || b.tier - a.tier || a.id.localeCompare(b.id)
    if (f.sort === 'solved') return b.solvedCount - a.solvedCount || a.id.localeCompare(b.id)
    if (f.sort === 'recommended') return a.tier - b.tier || a.points - b.points || a.id.localeCompare(b.id)
    return (a.number ?? Infinity) - (b.number ?? Infinity) || a.id.localeCompare(b.id)
  })
}

/** The URL segment that opens a challenge: its number, or the id while the backend sends no numbers. */
export const ctfRef = (item: Pick<CtfSummary, 'id' | 'number'>) => String(item.number ?? item.id)
export const ctfPath = (item: Pick<CtfSummary, 'id' | 'number'>, search = '') => `/study/ctf/${encodeURIComponent(ctfRef(item))}${search}`
