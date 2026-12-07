import os, sys
from bisect import bisect_left
data = sys.stdin.buffer.read().split()
n = int(data[0])
values = list(map(int, data[1:1 + n]))
if os.environ.get('CHECK_LIMITS'):
    assert 1 <= n <= 100000 and len(data) == n + 1
tails = []
for v in values:
    i = bisect_left(tails, v)
    if i == len(tails):
        tails.append(v)
    else:
        tails[i] = v
print(len(tails))
