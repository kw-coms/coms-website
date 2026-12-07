// 13057 이항 계수 3: 1 ≤ K ≤ N ≤ 4,000,000, mod 1,000,000,007. N at the bound with K in the middle and at both ends.
export const cases = [
  { seed: 1, args: { n: 4000000, k: 2000000 } },
  { seed: 2, args: { n: 4000000, k: 1 } },
  { seed: 3, args: { n: 4000000, k: 4000000 } },
  { seed: 4, args: { n: 3999999, k: 1234567 } },
]
export const generate = ({ n, k }) => `${n} ${k}\n`
