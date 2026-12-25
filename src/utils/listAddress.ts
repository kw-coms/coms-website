export const LIST_STEP = 20
export type ListView = { category: string; query: string; sort: string; shown: number }

/**
 * What a list shows, as its address: the page is rebuilt when an item opens, so Back finds the same list only
 * if the address says it. Defaults are left out.
 */
export function listParams({ category, query, sort, shown }: ListView) {
  const params = new URLSearchParams()
  if (category !== 'ALL') params.set('category', category)
  if (query) params.set('q', query)
  if (sort !== 'default') params.set('sort', sort)
  if (shown > LIST_STEP) params.set('shown', String(shown))
  return params
}

/** Reads an address back. A value nobody offers falls back to the default. */
export function listView(params: URLSearchParams, categories: string[], sorts: string[]): ListView {
  const category = params.get('category') ?? ''
  const sort = params.get('sort') ?? ''
  const shown = Number(params.get('shown'))
  return {
    category: categories.includes(category) ? category : 'ALL',
    query: params.get('q') ?? '',
    sort: sorts.includes(sort) ? sort : 'default',
    shown: Number.isSafeInteger(shown) && shown > LIST_STEP ? shown : LIST_STEP,
  }
}
