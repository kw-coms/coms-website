import os, sys
n = int(sys.stdin.read().split()[0])
if os.environ.get('CHECK_LIMITS'):
    assert 1 <= n <= 1000000
a, b = 1, 1
for _ in range(n - 1):
    a, b = b, (a + b) % 10007
print(b)
