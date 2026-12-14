import random

ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789_"
N = len(ALPHABET)                      # 37
FLAG = open("flag.txt").read().strip()
msg = "coms_" + FLAG[5:-1]             # a message about the club, then the secret
if len(msg) % 2:
    msg += "_"

while True:                            # random invertible 2x2 key
    K = [[random.randrange(N) for _ in range(2)] for _ in range(2)]
    if (K[0][0] * K[1][1] - K[0][1] * K[1][0]) % N:
        break

out = ""
for i in range(0, len(msg), 2):        # encrypt two letters at a time
    x, y = ALPHABET.index(msg[i]), ALPHABET.index(msg[i + 1])
    out += ALPHABET[(K[0][0] * x + K[0][1] * y) % N]
    out += ALPHABET[(K[1][0] * x + K[1][1] * y) % N]
print(out)
