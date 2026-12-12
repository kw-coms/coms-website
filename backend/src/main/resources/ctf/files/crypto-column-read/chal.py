from Crypto.Util.number import getPrime, bytes_to_long

FLAG = open("flag.txt", "rb").read().strip()

n = getPrime(512) * getPrime(512)      # one modulus for both keys
e1, e2 = 17, 65537
m = bytes_to_long(FLAG)

print(f"n  = {n}")
print(f"e1 = {e1}")
print(f"e2 = {e2}")
print(f"c1 = {pow(m, e1, n)}")        # the same message sent to two recipients
print(f"c2 = {pow(m, e2, n)}")
