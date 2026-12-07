import os, sys
data = list(map(int, sys.stdin.buffer.read().split()))
n, q = data[:2]
values = data[2:2 + n]
if os.environ.get('CHECK_LIMITS'):
    assert 1 <= n <= 100000 and 1 <= q <= 1000 and len(data) == 2 + n + 2 * q
    assert all(abs(v) <= 100000 for v in values)
    assert all(1 <= data[i] <= data[i + 1] <= n for i in range(2 + n, 2 + n + 2 * q, 2))
prefix = [0]
for v in values:
    prefix.append(prefix[-1] + v)
print('\n'.join(str(prefix[data[i + 1]] - prefix[data[i] - 1]) for i in range(2 + n, 2 + n + 2 * q, 2)))
