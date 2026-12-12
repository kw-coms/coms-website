import os

ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789_"     # space is written as "_"
FLAG = open("flag.txt").read().strip()
message = open("message.txt").read().strip() + "_the_secret_phrase_is_" + FLAG[5:-1]

key = "".join(ALPHABET[b % 26] for b in os.urandom(6))     # a short word, never printed
out = "".join(ALPHABET[(ALPHABET.index(c) + ALPHABET.index(key[i % len(key)])) % len(ALPHABET)]
              for i, c in enumerate(message))
print(out)
