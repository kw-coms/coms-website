import os, sys
n, k = map(int, sys.stdin.read().split()[:2])
if os.environ.get('CHECK_LIMITS'):
    assert 1 <= k <= n <= 4000000
MOD = 1000000007
k = min(k, n - k)
num = den = 1
for i in range(k):
    num = num * (n - i) % MOD
    den = den * (i + 1) % MOD
print(num * pow(den, MOD - 2, MOD) % MOD)
