// 11051 소수 판별: 2 ≤ N ≤ 1,000,000. Boundaries: largest primes, a prime square and a product of two primes near √N.
export const cases = [
  { seed: 1, args: { n: 999979 } },
  { seed: 2, args: { n: 994009 } },
  { seed: 3, args: { n: 999919 } },
  { seed: 4, args: { n: 1000000 } },
]
export const generate = ({ n }) => `${n}\n`
