// 11059 약수의 합: 1 ≤ N ≤ 100,000. A large prime, a perfect square (√N counted once), a highly composite number.
export const cases = [
  { seed: 1, args: { n: 99991 } },
  { seed: 2, args: { n: 99856 } },
  { seed: 3, args: { n: 83160 } },
  { seed: 4, args: { n: 65536 } },
]
export const generate = ({ n }) => `${n}\n`
