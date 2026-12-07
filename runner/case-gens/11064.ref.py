import os, sys
n = int(sys.stdin.read().split()[0])
if os.environ.get('CHECK_LIMITS'):
    assert 2 <= n <= 1000000
factors = []
d = 2
while d * d <= n:
    while n % d == 0:
        factors.append(d)
        n //= d
    d += 1
if n > 1:
    factors.append(n)
print('\n'.join(map(str, factors)))
