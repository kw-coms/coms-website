import { rng } from './_rng.mjs'

// 16010 히스토그램 최대 직사각형: 1 ≤ N ≤ 100,000. Heights are not bounded by the statement; they stay in
// 1..10,000 so every area fits a 32-bit int. Sorted and equal heights make per-bar expansion quadratic.
export const cases = [
  { seed: 1, args: { n: 100000, shape: 'random' } },
  { seed: 2, args: { n: 100000, shape: 'increasing' } },
  { seed: 3, args: { n: 100000, shape: 'decreasing' } },
  { seed: 4, args: { n: 100000, shape: 'equal' } },
]
export function generate({ seed, n, shape }) {
  const r = rng(seed)
  const heights = Array.from({ length: n }, (_, i) =>
    shape === 'random' ? r.int(1, 10000) : shape === 'increasing' ? 1 + Math.floor(i / 10)
      : shape === 'decreasing' ? 10000 - Math.floor(i / 10) : 10000)
  return `${n}\n${heights.join(' ')}\n`
}
