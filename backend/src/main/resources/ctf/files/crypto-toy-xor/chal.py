import os
from itertools import cycle

FLAG = open("flag.txt", "rb").read().strip()
KEY = os.urandom(6)             # never printed

ct = bytes(a ^ b for a, b in zip(FLAG, cycle(KEY)))
print(ct.hex())
