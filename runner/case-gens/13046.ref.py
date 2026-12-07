import os, sys
data = sys.stdin.buffer.read().split()
q = int(data[0])
pairs = list(map(int, data[1:1 + 2 * q]))
if os.environ.get('CHECK_LIMITS'):
    assert len(data) == 2 * q + 1 and all(1 <= pairs[i] <= pairs[i + 1] <= 1000000 for i in range(0, 2 * q, 2))
limit = max(pairs) if pairs else 1
sieve = bytearray([1]) * (limit + 1)
sieve[0] = 0
if limit >= 1:
    sieve[1] = 0
for i in range(2, int(limit ** 0.5) + 1):
    if sieve[i]:
        sieve[i * i::i] = bytearray(len(range(i * i, limit + 1, i)))
prefix = [0] * (limit + 1)
total = 0
for i in range(limit + 1):
    if sieve[i]:
        total += i
    prefix[i] = total
print('\n'.join(str(prefix[pairs[i + 1]] - prefix[pairs[i] - 1]) for i in range(0, 2 * q, 2)))
