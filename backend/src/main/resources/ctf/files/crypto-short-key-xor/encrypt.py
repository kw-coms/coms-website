import os, sys

key = os.urandom(4)  # 4 random bytes, different for every run and never saved
flag = sys.argv[1].encode()
cipher = bytes(byte ^ key[i % len(key)] for i, byte in enumerate(flag))
print(cipher.hex())
