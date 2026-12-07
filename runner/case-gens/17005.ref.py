import os, sys
data = sys.stdin.buffer.read().split()
n = int(data[0])
prices = list(map(int, data[1:1 + n]))
if os.environ.get('CHECK_LIMITS'):
    assert 1 <= n <= 100000 and len(data) == n + 1
best, low = 0, prices[0]
for p in prices:
    best = max(best, p - low)
    low = min(low, p)
print(best)
