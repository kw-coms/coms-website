import os, sys
n = int(sys.stdin.read().split()[0])
if os.environ.get('CHECK_LIMITS'):
    assert 2 <= n <= 1000000
i = 2
prime = n >= 2
while i * i <= n:
    if n % i == 0:
        prime = False
        break
    i += 1
print('YES' if prime else 'NO')
