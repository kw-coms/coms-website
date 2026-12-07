import { rng } from './_rng.mjs'

// 12061 배열 두 번째 최솟값: 2 ≤ N ≤ 100,000, equal values count once. Values are not bounded by the statement;
// they stay within ±1,000,000. Every case has a second distinct value (the visible cases cover "undefined").
export const cases = [
  { seed: 1, args: { n: 100000, shape: 'random' } },
  { seed: 2, args: { n: 100000, shape: 'repeated-minimum' } },
  { seed: 3, args: { n: 100000, shape: 'descending' } },
  { seed: 4, args: { n: 2, shape: 'extremes' } },
]
export function generate({ seed, n, shape }) {
  const r = rng(seed)
  let values = r.ints(n, -1000000, 1000000)
  if (shape === 'repeated-minimum') values = values.map((value, i) => i % 2 ? -1000000 : Math.max(value, -999999))
  if (shape === 'descending') values.sort((a, b) => b - a)
  if (shape === 'extremes') values = [1000000, -1000000]
  return `${n}\n${values.join(' ')}\n`
}
