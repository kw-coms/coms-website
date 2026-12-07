import { rng } from './_rng.mjs'

// 14021 가장 긴 증가하는 부분 수열 (O(NlogN)): the statement asks for O(N log N) without bounding N, so N is
// 100,000 (an O(N^2) DP takes 5·10^9 steps). Values stay within ±1,000,000. The visible cases make the LIS
// strictly increasing; many repeated values catch a non-strict binary search.
export const cases = [
  { seed: 1, args: { n: 100000, shape: 'random' } },
  { seed: 2, args: { n: 100000, shape: 'increasing' } },
  { seed: 3, args: { n: 100000, shape: 'decreasing' } },
  { seed: 4, args: { n: 100000, shape: 'repeats' } },
]
export function generate({ seed, n, shape }) {
  const r = rng(seed)
  let values = shape === 'repeats' ? r.ints(n, 0, 50) : r.ints(n, -1000000, 1000000)
  if (shape === 'increasing') values = Array.from({ length: n }, (_, i) => -1000000 + 20 * i)
  if (shape === 'decreasing') values.sort((a, b) => b - a)
  return `${n}\n${values.join(' ')}\n`
}
