import os, sys
n = int(sys.stdin.read().split()[0])
if os.environ.get('CHECK_LIMITS'):
    assert 0 <= n <= 1000000
print(bin(n)[2:])
