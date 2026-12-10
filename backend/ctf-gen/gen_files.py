#!/usr/bin/env python3
"""Regenerates the CTF attachment files under src/main/resources/ctf/files/<id>/.

The flags are never stored in the repo: pass each one in the environment when running, e.g.
  CTF_FLAG_PCAP='COMS{...}' CTF_FLAG_PNG=... CTF_FLAG_LOG=... CTF_FLAG_XOR=... python3 backend/ctf-gen/gen_files.py
The PCAP, PNG and log are seeded, so the same flags give byte-identical files; the crypto key is random (see xor()). The script prints
name/size/sha256 for each file to paste into the challenge JSON, then the digest of each flag
(sha256 of "<challenge id>\\n<flag>", the way CtfService checks answers). Digests go into the server-only
ctf-digests.json (docs/server-only-answers.md), never into the challenge JSON.
Needs Pillow for the PNG.
"""
import re, base64, hashlib, os, random, struct, sys
from pathlib import Path
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "src/main/resources/ctf/files"


def write(challenge, name, data):
    path = OUT / challenge / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    print(f'{challenge}/{name}: size={len(data)} sha256={hashlib.sha256(data).hexdigest()}')


def flag(env):
    value = os.environ.get(env)
    if not value or not re.fullmatch(r"COMS\{[a-z0-9_]{3,80}\}", value):
        sys.exit(f"set {env} to a flag matching COMS{{[a-z0-9_]{{3,80}}}}")
    return value


def checksum(data):
    if len(data) % 2: data += b"\0"
    total = sum(struct.unpack(f"!{len(data) // 2}H", data))
    while total >> 16: total = (total & 0xFFFF) + (total >> 16)
    return ~total & 0xFFFF


# ---- forensics: pcap -------------------------------------------------------
def tcp_frame(src, dst, sport, dport, seq, ack, flags, payload=b""):
    tcp = struct.pack("!HHIIBBHHH", sport, dport, seq, ack, 5 << 4, flags, 64240, 0, 0)
    pseudo = bytes(map(int, src.split("."))) + bytes(map(int, dst.split("."))) + struct.pack("!BBH", 0, 6, len(tcp) + len(payload))
    tcp = tcp[:16] + struct.pack("!H", checksum(pseudo + tcp + payload)) + tcp[18:]
    ip = struct.pack("!BBHHHBBH4s4s", 0x45, 0, 20 + len(tcp) + len(payload), 0x1000 + seq % 0x1000, 0x4000, 64, 6, 0,
                     bytes(map(int, src.split("."))), bytes(map(int, dst.split("."))))
    ip = ip[:10] + struct.pack("!H", checksum(ip)) + ip[12:]
    mac = {"10.0.0.5": b"\x02\x00\x00\x00\x00\x05", "10.0.0.9": b"\x02\x00\x00\x00\x00\x09"}
    return mac[dst] + mac[src] + b"\x08\x00" + ip + tcp + payload


def pcap(flag_text):
    client, server, port = "10.0.0.5", "10.0.0.9", 51234
    notes = [b"meeting moved to six", b"wifi password is on the whiteboard", b"backup key: " + flag_text.encode()]
    frames, t = [], 1_700_000_000.0
    seq_c, seq_s = 1000, 5000
    def add(frame):
        nonlocal t
        t += 0.013
        frames.append((t, frame))
    add(tcp_frame(client, server, port, 80, seq_c, 0, 0x02)); seq_c += 1
    add(tcp_frame(server, client, 80, port, seq_s, seq_c, 0x12)); seq_s += 1
    add(tcp_frame(client, server, port, 80, seq_c, seq_s, 0x10))
    for note in notes:
        body = b"note=" + base64.b64encode(note)
        request = (b"POST /api/notes HTTP/1.1\r\nHost: club.local\r\nContent-Type: application/x-www-form-urlencoded\r\n"
                   + f"Content-Length: {len(body)}\r\n\r\n".encode() + body)
        add(tcp_frame(client, server, port, 80, seq_c, seq_s, 0x18, request)); seq_c += len(request)
        add(tcp_frame(server, client, 80, port, seq_s, seq_c, 0x10))
        reply = b"HTTP/1.1 201 Created\r\nContent-Length: 2\r\n\r\nok"
        add(tcp_frame(server, client, 80, port, seq_s, seq_c, 0x18, reply)); seq_s += len(reply)
        add(tcp_frame(client, server, port, 80, seq_c, seq_s, 0x10))
    add(tcp_frame(client, server, port, 80, seq_c, seq_s, 0x11)); seq_c += 1
    add(tcp_frame(server, client, 80, port, seq_s, seq_c, 0x11)); seq_s += 1
    add(tcp_frame(client, server, port, 80, seq_c, seq_s, 0x10))
    out = struct.pack("<IHHiIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, 1)
    for stamp, frame in frames:
        out += struct.pack("<IIII", int(stamp), int((stamp % 1) * 1_000_000), len(frame), len(frame)) + frame
    return out


# ---- stego: PNG ------------------------------------------------------------
def png(flag_text):
    rng = random.Random(20261208)
    width, height = 320, 200
    image = Image.new("RGB", (width, height))
    pixels = image.load()
    message = flag_text.encode()
    bits = [int(bit) for byte in struct.pack("!H", len(message)) + message for bit in f"{byte:08b}"]
    for y in range(height):
        for x in range(width):
            r = (40 + x * 160 // width + rng.randint(-6, 6)) % 256
            g = (60 + y * 120 // height + rng.randint(-6, 6)) % 256
            b = (140 + (x + y) * 90 // (width + height) + rng.randint(-6, 6)) % 256
            index = y * width + x
            if index < len(bits): r = (r & ~1) | bits[index]
            pixels[x, y] = (r, g, b)
    from io import BytesIO
    buffer = BytesIO()
    image.save(buffer, "PNG", optimize=True)
    return buffer.getvalue()


# ---- logs: nginx access log ------------------------------------------------
def access_log(flag_text):
    rng = random.Random(77)
    paths = ["/", "/notices", "/study", "/ctf", "/members", "/assets/app.js", "/assets/app.css", "/api/ctf/challenges", "/favicon.ico", "/recruit"]
    agents = ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0", "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_1) Safari/605.1.15",
              "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) Mobile/15E148"]
    users = [f"198.51.100.{n}" for n in range(10, 40)]
    scanner = "203.0.113.77"
    probes = ["/wp-admin", "/admin", "/.env", "/backup.zip", "/phpmyadmin", "/internal", "/internal/status", "/internal/debug", "/server-status", "/.git/config"]
    lines, base = [], 1_700_000_000
    def line(ip, offset, method, path, status, size, agent):
        stamp = base + offset
        t = __import__("time").strftime("%d/%b/%Y:%H:%M:%S +0000", __import__("time").gmtime(stamp))
        lines.append((stamp, f'{ip} - - [{t}] "{method} {path} HTTP/1.1" {status} {size} "-" "{agent}"'))
    for i in range(1500):
        path = rng.choice(paths)
        if rng.random() < 0.02:
            path = "/help?ticket=" + base64.b64encode(f"guest-{rng.randint(1000, 9999)}".encode()).decode()
        line(rng.choice(users), i * 3 + rng.randint(0, 2), "GET", path, rng.choice([200] * 9 + [304, 404]), rng.randint(200, 40000), rng.choice(agents))
    when = 2200
    for probe in probes * 3:
        when += rng.randint(1, 3)
        line(scanner, when, "GET", probe, 404, 153, "python-requests/2.31.0")
    line(scanner, when + 2, "GET", "/internal/export?ticket=" + base64.b64encode(flag_text.encode()).decode(), 200, 912, "python-requests/2.31.0")
    line(scanner, when + 3, "GET", "/internal/export?ticket=" + base64.b64encode(b"denied").decode(), 403, 153, "python-requests/2.31.0")
    return ("\n".join(text for _, text in sorted(lines, key=lambda pair: pair[0])) + "\n").encode()


# ---- crypto: repeating-key XOR ---------------------------------------------
SCRIPT = '''import os, sys

key = os.urandom(4)  # 4 random bytes, different for every run and never saved
flag = sys.argv[1].encode()
cipher = bytes(byte ^ key[i % len(key)] for i, byte in enumerate(flag))
print(cipher.hex())
'''


def xor(flag_text):
    # The key is random and never stored; a rerun gets a new ciphertext unless CTF_XOR_KEY (8 hex chars) pins it.
    key = bytes.fromhex(os.environ["CTF_XOR_KEY"]) if os.environ.get("CTF_XOR_KEY") else os.urandom(4)
    assert len(key) == 4
    data = flag_text.encode()
    return bytes(byte ^ key[i % 4] for i, byte in enumerate(data)).hex().encode() + b"\n"


if __name__ == "__main__":
    write("forensics-pcap-notes", "capture.pcap", pcap(flag("CTF_FLAG_PCAP")))
    write("stego-red-lsb", "poster.png", png(flag("CTF_FLAG_PNG")))
    write("logs-internal-export", "access.log", access_log(flag("CTF_FLAG_LOG")))
    write("crypto-short-key-xor", "encrypt.py", SCRIPT.encode())
    write("crypto-short-key-xor", "ciphertext.hex", xor(flag("CTF_FLAG_XOR")))
    for challenge, env in [("forensics-pcap-notes", "CTF_FLAG_PCAP"), ("stego-red-lsb", "CTF_FLAG_PNG"),
                           ("logs-internal-export", "CTF_FLAG_LOG"), ("crypto-short-key-xor", "CTF_FLAG_XOR")]:
        print(challenge, "digest (server-only file)", hashlib.sha256(f"{challenge}\n{os.environ[env]}".encode()).hexdigest())
