import os, sys
data = list(map(int, sys.stdin.buffer.read().split()))
n = data[0]
values = data[1:1 + n]
if os.environ.get('CHECK_LIMITS'):
    assert 1 <= n <= 100000 and len(data) == n + 1 and all(-10000 <= v <= 10000 for v in values)
best = current = values[0]
for v in values[1:]:
    current = max(v, current + v)
    best = max(best, current)
print(best)
