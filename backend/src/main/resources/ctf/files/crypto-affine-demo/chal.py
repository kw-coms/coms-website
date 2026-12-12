import random

ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789_"     # space is written as "_"
N = len(ALPHABET)
FLAG = open("flag.txt").read().strip()
message = open("message.txt").read().strip()[:420] + "_the_secret_phrase_is_" + FLAG[5:-1]

a = random.randrange(2, N)             # N is prime, so every a != 0 has an inverse
b = random.randrange(1, N)
print("".join(ALPHABET[(a * ALPHABET.index(c) + b) % N] for c in message))
