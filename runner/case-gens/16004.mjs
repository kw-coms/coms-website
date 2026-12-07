// 16004 회문수 개수: 1 ≤ N ≤ 100,000. Just below the bound and palindromes at the edges of a digit length.
export const cases = [
  { seed: 1, args: { n: 99999 } },
  { seed: 2, args: { n: 90009 } },
  { seed: 3, args: { n: 12321 } },
  { seed: 4, args: { n: 9 } },
]
export const generate = ({ n }) => `${n}\n`
