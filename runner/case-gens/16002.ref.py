import os, sys
n = int(sys.stdin.read().split()[0])
if os.environ.get('CHECK_LIMITS'):
    assert 2 <= n <= 100000
sieve = bytearray([1]) * (n + 1)
sieve[0] = sieve[1] = 0
for i in range(2, int(n ** 0.5) + 1):
    if sieve[i]:
        sieve[i * i::i] = bytearray(len(range(i * i, n + 1, i)))
print('\n'.join(str(i) for i in range(n + 1) if sieve[i]))
