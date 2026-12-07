import { rng } from './_rng.mjs'

// 17008 탑: 1 ≤ N ≤ 500,000. Visible cases count an equal tower as receiving, so the answer is the nearest tower to
// the left that is at least as tall. Heights are not bounded by the statement; they stay in 1..100,000,000. N is
// set by the 1 MiB input cap. Rising heights, also behind one tall tower, make the backwards scan quadratic.
export const cases = [
  { seed: 1, args: { n: 200000, shape: 'random', max: 1000 } },
  { seed: 2, args: { n: 100000, shape: 'random', max: 100000000 } },
  { seed: 3, args: { n: 130000, shape: 'rising', max: 130000 } },
  { seed: 4, args: { n: 130000, shape: 'wall', max: 100000000 } },
]
export function generate({ seed, n, shape, max }) {
  const r = rng(seed)
  const heights = shape === 'random' ? r.ints(n, 1, max)
    : Array.from({ length: n }, (_, i) => shape === 'wall' && i === 0 ? max : i + 1)
  return `${n}\n${heights.join(' ')}\n`
}
