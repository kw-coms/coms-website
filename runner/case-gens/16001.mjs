import { rng } from './_rng.mjs'

// 16001 배열 정렬: 1 ≤ N ≤ 100,000. Values are not bounded by the statement; they stay within the visible
// cases' ±1,000,000. Reverse order and all-equal values defeat quadratic and naive quicksort solutions.
export const cases = [
  { seed: 1, args: { n: 100000, order: 'random' } },
  { seed: 2, args: { n: 100000, order: 'descending' } },
  { seed: 3, args: { n: 100000, order: 'equal' } },
  { seed: 4, args: { n: 100000, order: 'few' } },
]
export function generate({ seed, n, order }) {
  const r = rng(seed)
  const values = order === 'equal' ? Array(n).fill(-1000000)
    : order === 'few' ? r.ints(n, -5, 5)
      : r.ints(n, -1000000, 1000000)
  if (order === 'descending') values.sort((a, b) => b - a)
  return `${n}\n${values.join(' ')}\n`
}
