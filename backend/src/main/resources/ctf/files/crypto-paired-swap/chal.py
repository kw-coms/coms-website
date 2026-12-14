import os

FLAG = open("flag.txt", "rb").read().strip()
KEY = os.urandom(1)[0]          # one secret byte, new every run
IV = 0x5A

prev, out = IV, []
for b in FLAG:
    c = b ^ prev ^ KEY          # each byte is mixed with the previous ciphertext byte
    out.append(c)
    prev = c
print(bytes(out).hex())
