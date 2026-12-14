import hashlib, os

# account database export: user:digest:salt
# digest = sha256(salt + password), password = two words from the club wordlist joined by "_"
for user, password in accounts.items():
    salt = os.urandom(4).hex()
    print(f"{user}:{hashlib.sha256((salt + password).encode()).hexdigest()}:{salt}")

# the flag is the admin password followed by "_" and the admin salt:  COMS{<password>_<salt>}
