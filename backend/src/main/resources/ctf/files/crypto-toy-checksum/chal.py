import random, time

FLAG = open("flag.txt", "rb").read().strip()

random.seed(int(time.time()))                       # the key stream starts from the current time
key = bytes(random.getrandbits(8) for _ in FLAG)
print(bytes(a ^ b for a, b in zip(FLAG, key)).hex())
