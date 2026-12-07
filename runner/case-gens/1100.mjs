import { rng } from './_rng.mjs'

// 1100 구간 합 (dc-range-sum): N ≤ 100,000, Q ≤ 1,000, |value| ≤ 100,000, 1 ≤ L ≤ R ≤ N. Full ranges of extreme
// values reach ±10^10, past 32 bits (the statement promises 64-bit sums).
export const cases = [
  { seed: 1, args: { n: 100000, q: 1000, shape: 'random' } },
  { seed: 2, args: { n: 100000, q: 1000, shape: 'max' } },
  { seed: 3, args: { n: 100000, q: 1000, shape: 'min' } },
  { seed: 4, args: { n: 1, q: 1000, shape: 'random' } },
]
export function generate({ seed, n, q, shape }) {
  const r = rng(seed)
  const values = shape === 'max' ? Array(n).fill(100000) : shape === 'min' ? Array(n).fill(-100000) : r.ints(n, -100000, 100000)
  const queries = Array.from({ length: q }, () => {
    if (shape !== 'random') return `1 ${n}`
    const left = r.int(1, n)
    return `${left} ${r.int(left, n)}`
  })
  return `${n} ${q}\n${values.join(' ')}\n${queries.join('\n')}\n`
}
