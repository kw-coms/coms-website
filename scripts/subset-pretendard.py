"""Makes src/assets/fonts/pretendard-ks.woff2: Pretendard Variable cut down to the everyday characters, in one file.

    pip install fonttools brotli
    curl -LO https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/packages/pretendard/dist/web/variable/woff2/PretendardVariable.woff2
    python3 scripts/subset-pretendard.py PretendardVariable.woff2

Characters: the 2,350 Hangul syllables of KS X 1001, Latin, common punctuation, and everything written in src/ that the font has.
Anything else still comes from the CDN's pieces (src/services/fontPreferences.ts). The build gives the file a hashed name, so a new
version needs no other change. Weights: 400 to 930, the range the site uses.
"""
import hashlib
import pathlib
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

SOURCE_SHA256 = '9599f12fd42fc0bce1cd50b47a0c022e108d7aa64dd0d1bb0ed44f3282d900b4'  # v1.3.9
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'src/assets/fonts/pretendard-ks.woff2'

source = pathlib.Path(sys.argv[1])
if hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE_SHA256:
    sys.exit(f'{source} is not PretendardVariable.woff2 of v1.3.9')

chars = {bytes([a, b]).decode('euc-kr') for a in range(0xB0, 0xC9) for b in range(0xA1, 0xFF)}
for file in (ROOT / 'src').rglob('*'):
    if file.suffix in {'.ts', '.tsx', '.css', '.json'}:
        chars |= set(file.read_text(encoding='utf-8'))
codes = {ord(c) for c in chars} | set(range(0x20, 0x7F)) | set(range(0xA0, 0x100)) | set(range(0x2010, 0x2028)) | set(range(0x3131, 0x3164))

font = TTFont(source)
options = subset.Options()
options.layout_features = ['*']
options.name_IDs = ['*']
options.notdef_outline = True
cut = subset.Subsetter(options)
cut.populate(unicodes=codes & set(font.getBestCmap()))
cut.subset(font)
font = instancer.instantiateVariableFont(font, {'wght': (400, 930)})

# The license (src/assets/fonts/OFL.txt) keeps the name "Pretendard" for the original: a cut-down copy carries another one.
for record in font['name'].names:
    if record.nameID not in {0, 7, 13, 14}:
        record.string = record.toUnicode().replace('Pretendard', 'KWComsSans')

font.flavor = 'woff2'
font.save(OUT)
print(f'{OUT.relative_to(ROOT)}: {OUT.stat().st_size // 1024} KB, {len(font.getBestCmap())} characters')
