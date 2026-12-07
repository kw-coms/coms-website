// Seeded PRNG for hidden-case recipes (never Math.random): only integer and exact float operations, so a seed
// gives the same input on every Node version. mulberry32 with 53-bit floats from two draws.
export function rng(seed) {
  let state = seed >>> 0;
  const next32 = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  const float = () => (next32() * 2 ** 21 + (next32() >>> 11)) / 2 ** 53;
  const int = (lo, hi) => lo + Math.floor(float() * (hi - lo + 1));
  return {
    int,
    ints: (count, lo, hi) => Array.from({ length: count }, () => int(lo, hi)),
    shuffle(list) {
      for (let i = list.length - 1; i > 0; i--) { const j = int(0, i); [list[i], list[j]] = [list[j], list[i]]; }
      return list;
    },
  };
}
