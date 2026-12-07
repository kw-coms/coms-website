import os, sys
data = sys.stdin.buffer.read().split()
n = int(data[0])
values = list(map(int, data[1:1 + n]))
if os.environ.get('CHECK_LIMITS'):
    assert 1 <= n <= 100000 and len(data) == n + 1
print(' '.join(map(str, sorted(values))))
