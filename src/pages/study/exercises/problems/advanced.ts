import type { Exercise } from '../types'

const starter = {
  java: `import java.util.*;
public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        // 입력을 읽고 답을 출력하세요.
    }
}
`,
  python: `import sys
# 입력을 읽고 답을 출력하세요.
`,
}

const problems: Exercise[] = [
  {
    id: 'advanced-one-free-road', title: '무료 통행권 한 장', level: 5, difficultyTier: 24,
    topics: ['그래프', '최단 경로', '상태 확장'], langs: ['java', 'python'],
    chapter: { java: 'array', python: 'data' }, mode: 'stdio',
    statement: '도시 1에서 도시 N까지 가려고 합니다. 도로마다 통행료가 있고, 무료 통행권 한 장으로 도로 한 개의 요금을 0으로 만들 수 있습니다. 통행권은 사용하지 않아도 됩니다. 낼 요금의 최솟값을 구하세요. 도로는 양방향이며 서로 다른 두 도시 사이에 여러 도로가 있을 수 있습니다.',
    inputSpec: '첫 줄에 도시 수 `N`과 도로 수 `M`이 주어집니다 (`2 ≤ N ≤ 2000`, `0 ≤ M ≤ 10000`). 다음 M줄에 `u v w`가 주어집니다 (`1 ≤ u,v ≤ N`, `u ≠ v`, `1 ≤ w ≤ 1000000`).',
    outputSpec: '최소 요금을 출력합니다. 도착할 수 없으면 `-1`을 출력합니다.',
    examples: [{ stdin: '4 4\n1 2 6\n2 4 7\n1 3 4\n3 4 10\n', expected: '4\n', explain: '1→3은 4를 내고 3→4에서 통행권을 쓰면 4입니다.' }],
    tests: [
      { stdin: '2 0\n', expected: '-1\n' },
      { stdin: '2 1\n1 2 1000000\n', expected: '0\n' },
      { stdin: '3 3\n1 2 5\n1 2 2\n2 3 4\n', expected: '2\n' },
      { stdin: '4 4\n1 2 1\n2 4 2\n1 3 8\n3 4 8\n', expected: '1\n' },
      { stdin: '5 3\n1 2 3\n2 3 4\n4 5 1\n', expected: '-1\n' },
      { stdin: '4 3\n1 2 1000000\n2 3 1000000\n3 4 1000000\n', expected: '2000000\n' },
    ],
    starter,
    hints: ['도시마다 통행권을 아직 갖고 있는 상태와 이미 쓴 상태의 거리를 따로 저장하세요.', '통행권을 쓸 때만 두 번째 상태로 이동하고, 우선순위 큐로 가장 싼 상태부터 확정하세요.'],
    explain: '',
    solution: { "java": '', "python": '' },
  },
  {
    id: 'advanced-range-minimum', title: '실시간 대역폭 기록', level: 5, difficultyTier: 26,
    topics: ['자료구조', '느리게 갱신하는 세그먼트 트리'], langs: ['java', 'python'],
    chapter: { java: 'array', python: 'data' }, mode: 'stdio',
    statement: '서버의 시간대별 여유 대역폭을 정수 배열로 기록했습니다. 운영 중에는 연속된 시간대 모두에 같은 값을 더하고, 지정한 구간의 가장 작은 여유 대역폭을 묻습니다. 갱신과 질의를 입력 순서대로 처리하세요.',
    inputSpec: '첫 줄에 배열 길이 `N`과 작업 수 `Q`가 주어집니다 (`1 ≤ N,Q ≤ 100000`). 둘째 줄에 정수 N개가 주어집니다 (각 `-1000000000~1000000000`). 다음 Q줄은 `1 l r x` (구간에 x 더하기, `-1000000000 ≤ x ≤ 1000000000`) 또는 `2 l r` (최솟값 묻기)입니다. 인덱스는 1부터 시작하고 `1 ≤ l ≤ r ≤ N`입니다. 최소 한 개의 질의가 있습니다.',
    outputSpec: '각 2번 작업의 답을 한 줄씩 출력합니다.',
    examples: [{ stdin: '5 4\n5 1 4 3 2\n2 1 5\n1 2 4 3\n2 1 5\n2 2 4\n', expected: '1\n2\n4\n', explain: '갱신 뒤 배열은 5, 4, 7, 6, 2입니다.' }],
    tests: [
      { stdin: '1 4\n-2\n2 1 1\n1 1 1 7\n2 1 1\n2 1 1\n', expected: '-2\n5\n5\n' },
      { stdin: '4 4\n0 0 0 0\n1 1 4 -5\n1 2 3 2\n2 2 3\n2 1 4\n', expected: '-3\n-5\n' },
      { stdin: '3 5\n1000000000 1000000000 1000000000\n1 1 3 1000000000\n1 2 2 1000000000\n2 1 3\n1 3 3 -1000000000\n2 2 3\n', expected: '2000000000\n1000000000\n' },
      { stdin: '5 3\n9 8 7 6 5\n2 2 4\n1 1 2 -10\n2 1 5\n', expected: '6\n-2\n' },
      { stdin: '2 5\n-7 9\n1 1 1 -3\n2 1 2\n1 2 2 -30\n2 1 2\n2 2 2\n', expected: '-10\n-21\n-21\n' },
    ],
    starter,
    hints: ['각 구간의 최소와 아직 자식에 전달하지 않은 더하기 값을 저장하세요.', '부분 구간을 방문하기 전에 미뤄 둔 값을 두 자식에게 전달하세요.'],
    explain: '',
    solution: { "java": '', "python": '' },
  },
  {
    id: 'advanced-all-cities', title: '모든 도시를 한 번씩', level: 5, difficultyTier: 27,
    topics: ['그래프', '비트마스크', '동적 계획법'], langs: ['java', 'python'],
    chapter: { java: 'array', python: 'data' }, mode: 'stdio',
    statement: '도시 1에서 출발해 방향이 있는 도로만 따라 이동합니다. 각 도시를 정확히 한 번 방문하고 도시 N에서 끝나는 경로의 수를 구하세요. 같은 두 도시 사이의 도로는 최대 한 개입니다.',
    inputSpec: '첫 줄에 도시 수 `N`과 도로 수 `M`이 주어집니다 (`1 ≤ N ≤ 15`, `0 ≤ M ≤ N(N-1)`). 다음 M줄에 방향 도로의 시작 도시 `u`와 도착 도시 `v`가 주어집니다 (`u ≠ v`).',
    outputSpec: '조건을 만족하는 경로 수를 `1000000007`로 나눈 나머지를 출력합니다. 도시가 한 개면 답은 1입니다.',
    examples: [{ stdin: '4 6\n1 2\n1 3\n2 3\n3 2\n2 4\n3 4\n', expected: '2\n', explain: '1→2→3→4와 1→3→2→4가 가능합니다.' }],
    tests: [
      { stdin: '1 0\n', expected: '1\n' },
      { stdin: '2 0\n', expected: '0\n' },
      { stdin: '3 2\n1 2\n2 3\n', expected: '1\n' },
      { stdin: '3 3\n1 3\n1 2\n2 3\n', expected: '1\n' },
      { stdin: '4 4\n1 2\n2 3\n3 2\n3 4\n', expected: '1\n' },
      { stdin: '4 4\n1 2\n1 3\n2 4\n3 4\n', expected: '0\n' },
      { stdin: '5 20\n1 2\n1 3\n1 4\n1 5\n2 1\n2 3\n2 4\n2 5\n3 1\n3 2\n3 4\n3 5\n4 1\n4 2\n4 3\n4 5\n5 1\n5 2\n5 3\n5 4\n', expected: '6\n' },
    ],
    starter,
    hints: ['방문한 도시의 집합과 마지막 도시를 상태로 두세요.', '아직 방문하지 않은 이웃으로만 이동하면 같은 도시를 두 번 방문하지 않습니다.'],
    explain: '',
    solution: { "java": '', "python": '' },
  },
]

export default problems
