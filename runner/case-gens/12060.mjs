// 12060 다음 큰 수: 1 ≤ N ≤ 1,000,000. The upper bound, a power of two, a block of ones followed by zeros, alternating bits.
export const cases = [
  { seed: 1, args: { n: 1000000 } },
  { seed: 2, args: { n: 524288 } },
  { seed: 3, args: { n: 983040 } },
  { seed: 4, args: { n: 699050 } },
]
export const generate = ({ n }) => `${n}\n`
