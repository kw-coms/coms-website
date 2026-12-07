import os, sys
data = list(map(int, sys.stdin.buffer.read().split()))
n, q = data[0], data[1]
values = data[2:2 + n]
pos = 2 + n
ops = []
for _ in range(q):
    if data[pos] == 1:
        ops.append(tuple(data[pos:pos + 4]))
        pos += 4
    else:
        ops.append(tuple(data[pos:pos + 3]))
        pos += 3
if os.environ.get('CHECK_LIMITS'):
    assert 1 <= n <= 100000 and 1 <= q <= 100000 and pos == len(data)
    assert all(abs(v) <= 10**9 for v in values) and any(op[0] == 2 for op in ops)
    assert all(op[0] in (1, 2) and 1 <= op[1] <= op[2] <= n and (op[0] == 2 or abs(op[3]) <= 10**9) for op in ops)
size = 1
while size < n:
    size *= 2
INF = float('inf')
tree = [INF] * (2 * size)
lazy = [0] * (2 * size)
tree[size:size + n] = values
for i in range(size - 1, 0, -1):
    tree[i] = min(tree[2 * i], tree[2 * i + 1])
def add(node, lo, hi, l, r, x):
    if r < lo or hi < l:
        return
    if l <= lo and hi <= r:
        tree[node] += x
        lazy[node] += x
        return
    mid = (lo + hi) // 2
    add(2 * node, lo, mid, l, r, x)
    add(2 * node + 1, mid + 1, hi, l, r, x)
    tree[node] = min(tree[2 * node], tree[2 * node + 1]) + lazy[node]
def query(node, lo, hi, l, r):
    if r < lo or hi < l:
        return INF
    if l <= lo and hi <= r:
        return tree[node]
    mid = (lo + hi) // 2
    return min(query(2 * node, lo, mid, l, r), query(2 * node + 1, mid + 1, hi, l, r)) + lazy[node]
out = []
for op in ops:
    if op[0] == 1:
        add(1, 1, size, op[1], op[2], op[3])
    else:
        out.append(str(query(1, 1, size, op[1], op[2])))
print('\n'.join(out))
