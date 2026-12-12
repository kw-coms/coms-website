import base64

STD = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
CUSTOM = STD[::-1]
FLAG = open("flag.txt", "rb").read().strip()

encoded = base64.b64encode(FLAG).decode()
print(encoded.translate(str.maketrans(STD, CUSTOM)))
