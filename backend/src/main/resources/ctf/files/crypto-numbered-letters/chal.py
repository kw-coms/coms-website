import random

ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789_"
FLAG = open("flag.txt").read().strip()          # COMS{...}
body = FLAG[5:-1]                               # only what is inside the braces

SHIFT = random.randrange(1, 37)                 # new every run, never printed

numbers = [(ALPHABET.index(c) + SHIFT) % len(ALPHABET) for c in body]
print(numbers)
