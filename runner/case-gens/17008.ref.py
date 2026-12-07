import os, sys
data = sys.stdin.buffer.read().split()
n = int(data[0])
heights = list(map(int, data[1:1 + n]))
if os.environ.get('CHECK_LIMITS'):
    assert 1 <= n <= 500000 and len(data) == n + 1 and all(1 <= h <= 100000000 for h in heights)
answer = []
stack = []
for i, h in enumerate(heights):
    while stack and heights[stack[-1]] < h:
        stack.pop()
    answer.append(stack[-1] + 1 if stack else 0)
    stack.append(i)
print(' '.join(map(str, answer)))
