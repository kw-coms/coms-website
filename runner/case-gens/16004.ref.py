import os, sys
n = int(sys.stdin.read().split()[0])
if os.environ.get('CHECK_LIMITS'):
    assert 1 <= n <= 100000
print(sum(1 for i in range(1, n + 1) if str(i) == str(i)[::-1]))
