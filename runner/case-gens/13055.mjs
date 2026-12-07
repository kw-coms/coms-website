// 13055 타일링 경우의 수: 1 ≤ N ≤ 1,000,000, answer mod 10007. Large N needs the O(N) recurrence with the modulus.
export const cases = [
  { seed: 1, args: { n: 1000000 } },
  { seed: 2, args: { n: 999999 } },
  { seed: 3, args: { n: 524287 } },
  { seed: 4, args: { n: 2 } },
]
export const generate = ({ n }) => `${n}\n`
