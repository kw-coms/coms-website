import os, sys
n = int(sys.stdin.read().split()[0])
if os.environ.get('CHECK_LIMITS'):
    assert 1 <= n <= 1000000
ones = bin(n).count('1')
m = n + 1
while bin(m).count('1') != ones:
    m += 1
print(m)
