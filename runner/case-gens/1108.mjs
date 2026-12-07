import { rng } from './_rng.mjs'

// 1108 최대 부분 배열 합 (dc-max-subarray): 1 ≤ N ≤ 100,000, values -10,000..10,000. All-negative input catches a
// running sum started at 0; all-maximum input sums to 10^9.
export const cases = [
  { seed: 1, args: { n: 100000, shape: 'random' } },
  { seed: 2, args: { n: 100000, shape: 'negative' } },
  { seed: 3, args: { n: 100000, shape: 'max' } },
  { seed: 4, args: { n: 100000, shape: 'alternating' } },
]
export function generate({ seed, n, shape }) {
  const r = rng(seed)
  const values = Array.from({ length: n }, (_, i) =>
    shape === 'negative' ? r.int(-10000, -1) : shape === 'max' ? 10000
      : shape === 'alternating' ? (i % 2 ? -9999 : 10000) : r.int(-10000, 10000))
  return `${n}\n${values.join(' ')}\n`
}
