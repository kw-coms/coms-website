// 11064 소인수분해: 2 ≤ N ≤ 1,000,000. A large prime, a prime square, 2 × a large prime (factor left after √N),
// a power of two and a product of seven small primes.
export const cases = [
  { seed: 1, args: { n: 999979 } },
  { seed: 2, args: { n: 994009 } },
  { seed: 3, args: { n: 999958 } },
  { seed: 4, args: { n: 524288 } },
  { seed: 5, args: { n: 510510 } },
]
export const generate = ({ n }) => `${n}\n`
