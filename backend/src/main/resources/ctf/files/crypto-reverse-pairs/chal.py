import hashlib, os

SECRET = os.urandom(16)
FLAG = open("flag.txt", "rb").read().strip()


def sign(msg):
    return hashlib.sha256(SECRET + msg).digest()


def keystream(sig, n):
    out, c = b"", 0
    while len(out) < n:
        out += hashlib.sha256(sig + bytes([c])).digest()
        c += 1
    return out[:n]


def handle(msg, sig):
    if sign(msg) != sig:
        return b"bad signature"
    params = dict(p.split(b"=", 1) for p in msg.split(b"&") if b"=" in p)   # the last duplicate wins
    if params.get(b"admin") == b"1":
        # the reply is masked with the signature of the request that was accepted
        return bytes(a ^ b for a, b in zip(FLAG, keystream(sig, len(FLAG))))
    return b"files: notes.txt, roster.csv"
