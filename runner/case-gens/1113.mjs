import { rng } from './_rng.mjs'

// 1113 구간 더하기와 최솟값 (advanced-range-minimum): 1 ≤ N, Q ≤ 100,000, values and x within ±10^9,
// 1 ≤ l ≤ r ≤ N, at least one query. Sizes stay under the 1 MiB input cap: 20,000 wide random operations (the
// recursive Python answer of the lesson takes 1.4 s for 40,000), repeated full-range additions of 10^9 (values
// reach 2.5·10^13, past 32 bits), full-range operations on N = 100,000 (a per-element loop takes 6·10^9 steps)
// and a single cell.
export const cases = [
  { seed: 1, args: { n: 100000, q: 20000, shape: 'wide' } },
  { seed: 2, args: { n: 1000, q: 50000, shape: 'grow' } },
  { seed: 3, args: { n: 100000, q: 60000, shape: 'full' } },
  { seed: 4, args: { n: 1, q: 50000, shape: 'cell' } },
]
export function generate({ seed, n, q, shape }) {
  const r = rng(seed)
  const values = shape === 'wide' ? r.ints(n, -9, 9) : shape === 'grow' ? r.ints(n, -1000000000, 1000000000)
    : shape === 'full' ? Array(n).fill(0) : [-1000000000]
  const ops = Array.from({ length: q }, (_, i) => {
    // Every second operation (and always the last) is a query.
    const query = i % 2 === 1 || i === q - 1
    const [l, rr] = shape === 'wide' ? [r.int(1, n / 10), r.int(n - n / 10, n)] : [1, n]
    if (query) return `2 ${l} ${rr}`
    const x = shape === 'wide' ? r.int(-9, 9) : shape === 'grow' ? 1000000000 : r.int(-1000, 1000)
    return `1 ${l} ${rr} ${x}`
  })
  return `${n} ${q}\n${values.join(' ')}\n${ops.join('\n')}\n`
}
