import os

FLAG = open("flag.txt", "rb").read().strip()


class LCG:
    M, A, C = 1 << 24, 1664525, 1013904223

    def __init__(self):
        self.s = int.from_bytes(os.urandom(3), "big")      # 24-bit secret seed

    def next_byte(self):
        self.s = (self.A * self.s + self.C) % self.M
        return self.s >> 16                                # top 8 of the 24 state bits


g = LCG()
ct = bytes(b ^ g.next_byte() for b in FLAG)
print(ct.hex())
