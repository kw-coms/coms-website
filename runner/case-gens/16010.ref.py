import os, sys
data = sys.stdin.buffer.read().split()
n = int(data[0])
heights = list(map(int, data[1:1 + n]))
if os.environ.get('CHECK_LIMITS'):
    assert 1 <= n <= 100000 and len(data) == n + 1 and all(1 <= h <= 10000 for h in heights)
best = 0
stack = []
for i, h in enumerate(heights + [0]):
    start = i
    while stack and stack[-1][1] >= h:
        start, top = stack.pop()
        best = max(best, top * (i - start))
    stack.append((start, h))
print(best)
