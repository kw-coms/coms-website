import { rng } from './_rng.mjs'

// 17005 최대 주식 수익: 1 ≤ N ≤ 100,000. Prices are not bounded by the statement; they stay in 1..1,000,000.
// Falling prices (answer 0) and a minimum late in the series defeat the all-pairs scan.
export const cases = [
  { seed: 1, args: { n: 100000, shape: 'random' } },
  { seed: 2, args: { n: 100000, shape: 'falling' } },
  { seed: 3, args: { n: 100000, shape: 'rising' } },
  { seed: 4, args: { n: 100000, shape: 'late' } },
]
export function generate({ seed, n, shape }) {
  const r = rng(seed)
  let prices = r.ints(n, 1, 1000000)
  if (shape === 'falling') prices.sort((a, b) => b - a)
  if (shape === 'rising') prices.sort((a, b) => a - b)
  // High prices first, then one dip near the end and a recovery: the best trade is in the last tenth.
  if (shape === 'late') prices = prices.map((price, i) => i < n - n / 10 ? 500000 + (price % 500000) : i === n - n / 10 ? 1 : price)
  return `${n}\n${prices.join(' ')}\n`
}
