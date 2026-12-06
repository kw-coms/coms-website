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
    explain: '도시와 통행권 사용 여부를 한 상태로 보는 다익스트라를 실행합니다. 통행권이 없는 상태에서는 다음 도로의 요금을 내고, 있는 상태에서는 내거나 0으로 처리하는 두 선택이 있습니다.',
    solution: {
      java: `import java.util.*;
public class Main {
    static class Road {
        int to, cost;
        Road(int to, int cost) { this.to = to; this.cost = cost; }
    }
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int n = sc.nextInt(), m = sc.nextInt();
        List<Road>[] graph = new ArrayList[n + 1];
        for (int i = 1; i <= n; i++) graph[i] = new ArrayList<>();
        for (int i = 0; i < m; i++) {
            int u = sc.nextInt(), v = sc.nextInt(), w = sc.nextInt();
            graph[u].add(new Road(v, w));
            graph[v].add(new Road(u, w));
        }
        long[][] dist = new long[n + 1][2];
        for (long[] row : dist) Arrays.fill(row, Long.MAX_VALUE);
        PriorityQueue<long[]> queue = new PriorityQueue<>(Comparator.comparingLong(a -> a[0]));
        dist[1][0] = 0;
        queue.add(new long[]{0, 1, 0});
        while (!queue.isEmpty()) {
            long[] state = queue.remove();
            long cost = state[0];
            int city = (int) state[1], used = (int) state[2];
            if (cost != dist[city][used]) continue;
            for (Road road : graph[city]) {
                long paid = cost + road.cost;
                if (paid < dist[road.to][used]) {
                    dist[road.to][used] = paid;
                    queue.add(new long[]{paid, road.to, used});
                }
                if (used == 0 && cost < dist[road.to][1]) {
                    dist[road.to][1] = cost;
                    queue.add(new long[]{cost, road.to, 1});
                }
            }
        }
        long best = Math.min(dist[n][0], dist[n][1]);
        System.out.println(best == Long.MAX_VALUE ? -1 : best);
    }
}
`,
      python: `import heapq
import sys
data = list(map(int, sys.stdin.buffer.read().split()))
n, m = data[:2]
graph = [[] for _ in range(n + 1)]
for i in range(2, 2 + 3 * m, 3):
    u, v, w = data[i:i + 3]
    graph[u].append((v, w))
    graph[v].append((u, w))
inf = 10**30
dist = [[inf, inf] for _ in range(n + 1)]
dist[1][0] = 0
queue = [(0, 1, 0)]
while queue:
    cost, city, used = heapq.heappop(queue)
    if cost != dist[city][used]:
        continue
    for neighbor, fee in graph[city]:
        paid = cost + fee
        if paid < dist[neighbor][used]:
            dist[neighbor][used] = paid
            heapq.heappush(queue, (paid, neighbor, used))
        if not used and cost < dist[neighbor][1]:
            dist[neighbor][1] = cost
            heapq.heappush(queue, (cost, neighbor, 1))
answer = min(dist[n])
print(-1 if answer == inf else answer)
`,
    },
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
    explain: '최솟값 세그먼트 트리에 구간 더하기를 지연시켜 저장합니다. 완전히 포함된 노드는 최소값과 지연값만 바꾸고, 부분적으로 겹친 노드는 값을 자식에게 전파한 뒤 재귀합니다.',
    solution: {
      java: `import java.io.*;
import java.util.*;
public class Main {
    static long[] tree, lazy, values;
    static void build(int node, int left, int right) {
        if (left == right) { tree[node] = values[left]; return; }
        int mid = (left + right) / 2;
        build(node * 2, left, mid);
        build(node * 2 + 1, mid + 1, right);
        tree[node] = Math.min(tree[node * 2], tree[node * 2 + 1]);
    }
    static void push(int node) {
        if (lazy[node] == 0) return;
        for (int child : new int[]{node * 2, node * 2 + 1}) {
            tree[child] += lazy[node];
            lazy[child] += lazy[node];
        }
        lazy[node] = 0;
    }
    static void add(int node, int left, int right, int from, int to, long delta) {
        if (to < left || right < from) return;
        if (from <= left && right <= to) {
            tree[node] += delta;
            lazy[node] += delta;
            return;
        }
        push(node);
        int mid = (left + right) / 2;
        add(node * 2, left, mid, from, to, delta);
        add(node * 2 + 1, mid + 1, right, from, to, delta);
        tree[node] = Math.min(tree[node * 2], tree[node * 2 + 1]);
    }
    static long minimum(int node, int left, int right, int from, int to) {
        if (to < left || right < from) return Long.MAX_VALUE;
        if (from <= left && right <= to) return tree[node];
        push(node);
        int mid = (left + right) / 2;
        return Math.min(minimum(node * 2, left, mid, from, to),
                minimum(node * 2 + 1, mid + 1, right, from, to));
    }
    public static void main(String[] args) throws Exception {
        FastScanner sc = new FastScanner(System.in);
        int n = sc.nextInt(), q = sc.nextInt();
        values = new long[n + 1];
        for (int i = 1; i <= n; i++) values[i] = sc.nextLong();
        tree = new long[4 * n + 4]; lazy = new long[4 * n + 4];
        build(1, 1, n);
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < q; i++) {
            int kind = sc.nextInt(), l = sc.nextInt(), r = sc.nextInt();
            if (kind == 1) add(1, 1, n, l, r, sc.nextLong());
            else out.append(minimum(1, 1, n, l, r)).append('\\n');
        }
        System.out.print(out);
    }
    static class FastScanner {
        private final InputStream in;
        private final byte[] buffer = new byte[1 << 16];
        private int pointer, length;
        FastScanner(InputStream in) { this.in = in; }
        int read() throws IOException {
            if (pointer >= length) { length = in.read(buffer); pointer = 0; if (length < 0) return -1; }
            return buffer[pointer++];
        }
        long nextLong() throws IOException {
            int c; do { c = read(); } while (c <= 32 && c >= 0);
            long sign = 1; if (c == '-') { sign = -1; c = read(); }
            long result = 0;
            while (c > 32) { result = result * 10 + c - '0'; c = read(); }
            return result * sign;
        }
        int nextInt() throws IOException { return (int) nextLong(); }
    }
}
`,
      python: `import sys
data = list(map(int, sys.stdin.buffer.read().split()))
iterator = iter(data)
n, q = next(iterator), next(iterator)
values = [next(iterator) for _ in range(n)]
tree = [0] * (4 * n + 4)
lazy = [0] * (4 * n + 4)
def build(node, left, right):
    if left == right:
        tree[node] = values[left - 1]
        return
    mid = (left + right) // 2
    build(node * 2, left, mid)
    build(node * 2 + 1, mid + 1, right)
    tree[node] = min(tree[node * 2], tree[node * 2 + 1])
def push(node):
    if lazy[node]:
        for child in (node * 2, node * 2 + 1):
            tree[child] += lazy[node]
            lazy[child] += lazy[node]
        lazy[node] = 0
def add(node, left, right, start, end, delta):
    if end < left or right < start:
        return
    if start <= left and right <= end:
        tree[node] += delta
        lazy[node] += delta
        return
    push(node)
    mid = (left + right) // 2
    add(node * 2, left, mid, start, end, delta)
    add(node * 2 + 1, mid + 1, right, start, end, delta)
    tree[node] = min(tree[node * 2], tree[node * 2 + 1])
def minimum(node, left, right, start, end):
    if end < left or right < start:
        return 10**30
    if start <= left and right <= end:
        return tree[node]
    push(node)
    mid = (left + right) // 2
    return min(minimum(node * 2, left, mid, start, end),
               minimum(node * 2 + 1, mid + 1, right, start, end))
build(1, 1, n)
answer = []
for _ in range(q):
    kind = next(iterator)
    left, right = next(iterator), next(iterator)
    if kind == 1:
        add(1, 1, n, left, right, next(iterator))
    else:
        answer.append(str(minimum(1, 1, n, left, right)))
sys.stdout.write('\\n'.join(answer))
`,
    },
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
    explain: '`dp[방문 집합][마지막 도시]`에 경로 수를 저장합니다. 1에서 시작해 현재 도시에서 방문하지 않은 다음 도시로 전이합니다. 전체 도시를 방문하고 마지막이 N인 상태가 답입니다.',
    solution: {
      java: `import java.util.*;
public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int n = sc.nextInt(), m = sc.nextInt();
        boolean[][] road = new boolean[n][n];
        for (int i = 0; i < m; i++) road[sc.nextInt() - 1][sc.nextInt() - 1] = true;
        int states = 1 << n, mod = 1000000007;
        int[][] ways = new int[states][n];
        ways[1][0] = 1;
        for (int mask = 1; mask < states; mask += 2) {
            for (int last = 0; last < n; last++) {
                int count = ways[mask][last];
                if (count == 0) continue;
                for (int next = 0; next < n; next++) {
                    if ((mask & (1 << next)) != 0 || !road[last][next]) continue;
                    int destination = mask | (1 << next);
                    ways[destination][next] = (int)(((long)ways[destination][next] + count) % mod);
                }
            }
        }
        System.out.println(ways[states - 1][n - 1]);
    }
}
`,
      python: `import sys
data = list(map(int, sys.stdin.buffer.read().split()))
n, m = data[:2]
neighbors = [0] * n
for i in range(2, 2 + 2 * m, 2):
    neighbors[data[i] - 1] |= 1 << (data[i + 1] - 1)
states = 1 << n
mod = 1000000007
ways = [[0] * n for _ in range(states)]
ways[1][0] = 1
for mask in range(1, states, 2):
    for last, count in enumerate(ways[mask]):
        if not count:
            continue
        options = neighbors[last] & ~mask
        while options:
            bit = options & -options
            options -= bit
            nxt = bit.bit_length() - 1
            destination = mask | bit
            ways[destination][nxt] = (ways[destination][nxt] + count) % mod
print(ways[-1][-1])
`,
    },
  },
]

export default problems
