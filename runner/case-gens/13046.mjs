import { rng } from './_rng.mjs'

// 13046 소수 구간 합: 1 ≤ l ≤ r ≤ 1,000,000. The statement does not bound Q; 10,000 queries are enough to make a
// per-query scan (up to 10^10 steps) time out while a sieve with prefix sums answers instantly.
export const cases = [
  { seed: 1, args: { q: 10000, shape: 'random' } },
  { seed: 2, args: { q: 10000, shape: 'full' } },
  { seed: 3, args: { q: 10000, shape: 'points' } },
  { seed: 4, args: { q: 1, shape: 'last' } },
]
export function generate({ seed, q, shape }) {
  const r = rng(seed)
  const lines = Array.from({ length: q }, () => {
    if (shape === 'full') return '1 1000000'
    if (shape === 'last') return '1000000 1000000'
    const l = r.int(1, 1000000)
    return `${l} ${shape === 'points' ? l : r.int(l, 1000000)}`
  })
  return `${q}\n${lines.join('\n')}\n`
}
