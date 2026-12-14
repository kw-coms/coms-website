import hashlib, os
from font5x7 import render      # public 5x7 bitmap font (7 rows of 0/1); not attached and not needed to solve

FLAG = open("flag.txt").read().strip()
KEY = os.urandom(16)


def F(k, rnd, x):
    return hashlib.sha256(k + bytes([rnd]) + x).digest()[:4]


def encrypt_block(k, b):            # 8-byte block, 4-round Feistel, no chaining (ECB)
    L, R = b[:4], b[4:]
    for rnd in range(4):
        L, R = R, bytes(a ^ c for a, c in zip(L, F(k, rnd, R)))
    return L + R


bitmap = render(FLAG.lower())             # 7 rows x WIDTH pixels
out = b""
for row in bitmap:
    for px in row:                  # one pixel = one 8-byte block: 0xFF*8 if lit, 0x00*8 if not
        out += encrypt_block(KEY, b"\xff" * 8 if px else b"\x00" * 8)
open("scan.enc", "wb").write(out)
print("rows=7 width=%d blocks=%d" % (len(bitmap[0]), len(out) // 8))
