import heapq, os, sys
data = list(map(int, sys.stdin.buffer.read().split()))
n, m = data[:2]
if os.environ.get('CHECK_LIMITS'):
    assert 2 <= n <= 2000 and 0 <= m <= 10000 and len(data) == 2 + 3 * m
    for i in range(2, 2 + 3 * m, 3):
        u, v, w = data[i:i + 3]
        assert 1 <= u <= n and 1 <= v <= n and u != v and 1 <= w <= 1000000
graph = [[] for _ in range(n + 1)]
for i in range(2, 2 + 3 * m, 3):
    u, v, w = data[i:i + 3]
    graph[u].append((v, w))
    graph[v].append((u, w))
INF = float('inf')
dist = [[INF, INF] for _ in range(n + 1)]
dist[1][0] = 0
heap = [(0, 1, 0)]
while heap:
    d, u, used = heapq.heappop(heap)
    if d != dist[u][used]:
        continue
    for v, w in graph[u]:
        if d + w < dist[v][used]:
            dist[v][used] = d + w
            heapq.heappush(heap, (d + w, v, used))
        if not used and d < dist[v][1]:
            dist[v][1] = d
            heapq.heappush(heap, (d, v, 1))
best = min(dist[n])
print(-1 if best == INF else best)
