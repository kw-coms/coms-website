from Crypto.Util.number import getPrime, bytes_to_long

FLAG = open("flag.txt", "rb").read().strip()

p, q = getPrime(512), getPrime(512)
n = p * q
e = 3
m = bytes_to_long(FLAG)         # textbook RSA: no padding
c = pow(m, e, n)

print(f"n = {n}")
print(f"e = {e}")
print(f"c = {c}")
