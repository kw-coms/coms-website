import os, sys
data = sys.stdin.buffer.read().split()
n = int(data[0])
values = sorted(set(map(int, data[1:1 + n])))
if os.environ.get('CHECK_LIMITS'):
    assert 2 <= n <= 100000 and len(data) == n + 1 and len(values) >= 2
print(values[1] if len(values) >= 2 else 'undefined')
