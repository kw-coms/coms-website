// 16002 소수 나열: 2 ≤ N ≤ 100,000. The bound, the largest prime below it (inclusive), one below that prime, N = 3.
export const cases = [
  { seed: 1, args: { n: 100000 } },
  { seed: 2, args: { n: 99991 } },
  { seed: 3, args: { n: 99990 } },
  { seed: 4, args: { n: 3 } },
]
export const generate = ({ n }) => `${n}\n`
