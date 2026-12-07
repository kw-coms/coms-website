import type { CtfCategory, CtfDifficulty, CtfSummary } from '../../services/ctfApi'
import { CTF_CATEGORIES, CTF_DIFFICULTIES } from './ctfLabels'

export type CtfStatus = '' | 'solved' | 'unsolved' | 'favorite'
export type CtfSort = 'recommended' | 'points' | 'solved'
export type CtfFilters = { query: string; category: CtfCategory | ''; difficulty: CtfDifficulty | ''; status: CtfStatus; sort: CtfSort }

/** Reads the catalog URL params; `status` only applies to signed-in members. */
export function parseCtfFilters(params: URLSearchParams, signedIn: boolean): CtfFilters {
  const category = params.get('category') ?? ''
  const difficulty = params.get('difficulty') ?? ''
  const status = params.get('status') ?? ''
  const sort = params.get('sort') ?? ''
  return {
    query: params.get('q') ?? '',
    category: Object.hasOwn(CTF_CATEGORIES, category) ? category as CtfCategory : '',
    difficulty: Object.hasOwn(CTF_DIFFICULTIES, difficulty) ? difficulty as CtfDifficulty : '',
    status: signedIn && ['solved', 'unsolved', 'favorite'].includes(status) ? status as CtfStatus : '',
    sort: sort === 'points' || sort === 'solved' ? sort : 'recommended',
  }
}

export function filterCtf(items: readonly CtfSummary[], f: CtfFilters, solved: ReadonlySet<string>, favorites: readonly string[]): CtfSummary[] {
  const term = f.query.trim().toLocaleLowerCase('ko-KR')
  return items.filter((item) =>
    (!f.category || item.category === f.category) &&
    (!f.difficulty || item.difficulty === f.difficulty) &&
    (f.status !== 'solved' && f.status !== 'unsolved' || solved.has(item.id) === (f.status === 'solved')) &&
    (f.status !== 'favorite' || favorites.includes(item.id)) &&
    (!term || `${item.title} ${item.summary} ${CTF_CATEGORIES[item.category]}`.toLocaleLowerCase('ko-KR').includes(term)),
  ).sort((a, b) => {
    if (f.sort === 'points') return b.points - a.points || a.id.localeCompare(b.id)
    if (f.sort === 'solved') return b.solvedCount - a.solvedCount || a.id.localeCompare(b.id)
    return a.points - b.points || a.id.localeCompare(b.id)
  })
}
