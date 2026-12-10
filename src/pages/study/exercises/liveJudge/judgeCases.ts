// The ten cases and the starter solution of the algorithm hub's live judge (12002 가장 긴 증가하는 부분 수열).
// Inputs are small literals plus two seeded random cases, so no large JSON ships with the page.
// EXPECTED is checked against an independent O(N^2) reference in tests/judgeZoneLive.test.mjs.

/** Problem number shown on the card. Title, tier and statement come from the app's own problem data. */
export const LIVE_PROBLEM_NUMBER = 12002

/** xorshift32 stream of integers in -1_000_000..1_000_000, as `N\na1 a2 ...`. */
export function generateInput(seed: number, n: number): string {
  let s = seed >>> 0 || 1
  const values = new Array<number>(n)
  for (let i = 0; i < n; i++) {
    s ^= s << 13; s >>>= 0
    s ^= s >>> 17
    s ^= s << 5; s >>>= 0
    values[i] = (s % 2000001) - 1000000
  }
  return `${n}\n${values.join(' ')}`
}

type CaseSource = { input: string } | { seed: number; n: number }

const SOURCES: CaseSource[] = [
  { input: '6\n10 20 10 30 20 50' },
  { input: '1\n7' },
  { input: '5\n3 3 3 3 3' },
  { input: '5\n5 4 3 2 1' },
  { input: '8\n1 2 3 4 5 6 7 8' },
  { input: '7\n-5 -9 -3 -7 0 -1 4' },
  { input: '9\n1 3 5 2 2 4 6 3 7' },
  { input: '8\n0 8 4 12 2 10 6 14' },
  { seed: 20241208, n: 1000 },
  { seed: 7919, n: 50000 },
]

export const EXPECTED = ['4', '1', '1', '1', '8', '4', '5', '4', '58', '445'] as const

export const CASE_COUNT = SOURCES.length

/** N of each case (the first number of its input), without generating the large inputs. */
export const CASE_SIZES: number[] = SOURCES.map((source) => ('input' in source ? Number(source.input.split('\n')[0]) : source.n))

export function caseInput(index: number): string {
  const source = SOURCES[index]
  return 'input' in source ? source.input : generateInput(source.seed, source.n)
}

export const caseExpected = (index: number): string => EXPECTED[index]

export const STARTER = `// 12002 · 가장 긴 증가하는 부분 수열
const n = +input();
const a = input().split(' ').map(Number);

const tails = [];                 // 길이 k+1인 증가 수열의 가장 작은 끝값
for (const x of a) {
  let lo = 0, hi = tails.length;
  while (lo < hi) {               // x 이상인 첫 위치를 이분 탐색
    const mid = (lo + hi) >> 1;
    if (tails[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  tails[lo] = x;
}
console.log(tails.length);
`

/** One-edit variants of STARTER that show each verdict. `from` must occur exactly once in STARTER. */
export const MUTATIONS = {
  wa: { from: 'tails[mid] < x', to: 'tails[mid] <= x' },
  tle: { from: 'while (lo < hi)', to: 'while (lo <= hi)' },
  re: { from: 'tails[lo] = x;', to: 'tails[lo].push(x);' },
  ce: { from: 'const n = +input();', to: 'const n = +input(;' },
} as const

export type MutationKey = keyof typeof MUTATIONS

export function mutate(key: MutationKey): string {
  const { from, to } = MUTATIONS[key]
  return STARTER.replace(from, to)
}
