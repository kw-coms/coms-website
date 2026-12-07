import { rng } from './_rng.mjs'

// 1112 무료 통행권 한 장 (advanced-one-free-road): 2 ≤ N ≤ 2,000, 0 ≤ M ≤ 10,000, u ≠ v, 1 ≤ w ≤ 1,000,000.
// Dijkstra over (city, ticket used) passes; trying every edge as the free one (M Dijkstras) does not.
export const cases = [
  { seed: 1, args: { n: 2000, m: 10000, shape: 'random' } },
  { seed: 2, args: { n: 2000, m: 10000, shape: 'chain' } },
  { seed: 3, args: { n: 2000, m: 10000, shape: 'split' } },
  { seed: 4, args: { n: 50, m: 10000, shape: 'random' } },
]
export function generate({ seed, n, m, shape }) {
  const r = rng(seed)
  const edges = []
  const add = (u, v, w) => edges.push(`${u} ${v} ${w}`)
  if (shape === 'chain') {
    // A cheap path 1-2-…-N plus heavy short detours: the answer frees the dearest road of the best route.
    for (let u = 1; u < n; u++) add(u, u + 1, r.int(1, 1000000))
    while (edges.length < m) { const u = r.int(1, n - 1); add(u, Math.min(n, u + r.int(1, 5)), 1000000) }
  } else {
    // split: cities 1..N/2 and N/2+1..N never meet, so the answer is -1.
    const half = n / 2
    while (edges.length < m) {
      const low = shape === 'split' && edges.length % 2 ? half + 1 : 1
      const high = shape === 'split' && !(edges.length % 2) ? half : n
      const u = r.int(low, high)
      let v = r.int(low, high - 1)
      if (v >= u) v++
      add(u, v, r.int(1, 1000000))
    }
  }
  r.shuffle(edges)
  return `${n} ${m}\n${edges.join('\n')}\n`
}
