import os, sys
n = int(sys.stdin.read().split()[0])
if os.environ.get('CHECK_LIMITS'):
    assert 1 <= n <= 100000
total = 0
i = 1
while i * i <= n:
    if n % i == 0:
        total += i
        if i != n // i:
            total += n // i
    i += 1
print(total)
