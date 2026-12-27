import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ALLOWED_FLAG_LITERALS, ALLOWED_PERSONAL_DATA } from '../scripts/leak-guard-allow.mjs'
import { bundleFiles, contentFiles, decodeText, flagLiterals, forbiddenPathRule, hasPhotoMetadata, isPlaceholder, mask, maskFlag, matchDigests, membersOnlyFindings, newFiles, scanContent, scanBundle, scanNew, scanRepo, stagedFiles, trackedFiles } from '../scripts/leak-guard.mjs'

// Secrets below are built at runtime so this file does not trip the scan it tests.
const file = (path, text) => ({ path, content: Buffer.from(text) })
const rules = (findings) => findings.map((f) => f.rule)
const other = (findings) => rules(findings).filter((r) => r !== 'github-token')
const flag = (inner) => 'COMS' + '{' + inner + '}'

// Flag literals: placeholders pass, concrete ones fail, unterminated prose is no literal.
for (const inner of ['', '...', '…', '소문자_식별자', '값', 'a_...']) assert.ok(isPlaceholder(inner), `placeholder: ${inner}`)
for (const inner of ['x', 'base_zoo', 'abc_123']) assert.ok(!isPlaceholder(inner), `concrete: ${inner}`)
assert.deepEqual(rules(scanRepo([file('a.md', `${flag('...')} ${flag('소문자_식별자')}`)])), [])
assert.deepEqual(rules(scanRepo([file('a.md', flag('temp_leak_probe'))])), ['concrete-flag'])
assert.deepEqual(flagLiterals('COMS{ open prose and COMS{abc'), [])
assert.equal(flagLiterals(`ok\n${flag('abc')}`)[0].line, 2)
// Case-insensitive prefix; lowercase inner part is a real flag too.
for (const p of ['coms' + '{x_y}', 'Coms' + '{x_y}', 'COMS' + '{x_y}', flag('abc_DEF')]) assert.deepEqual(rules(scanRepo([file('a.md', p)])), ['concrete-flag'], `caught: ${p}`)
// No false positives: template literal, f-string, regex text, non-flag characters.
const quiet = ['`COMS' + '{${x}}`', 'f"COMS' + '{{{x}}}"', 'COMS' + '{[a-z0-9_]{3,80}}', 'COMS' + '{a-b}', 'COMS' + '{ x }']
for (const t of quiet) assert.deepEqual(scanRepo([file('a.md', t)]), [], `quiet: ${t}`)

// The allowlist applies to the repo only, never to the bundle.
const allowed = [...ALLOWED_FLAG_LITERALS][0]
assert.ok(allowed, 'allowlist is not empty')
assert.deepEqual(scanRepo([file('a.md', allowed)]), [])
const dist = mkdtempSync(join(tmpdir(), 'leak-guard-'))
try {
  writeFileSync(join(dist, 'a.js'), `var x="${allowed}"`)
  assert.deepEqual(rules(scanBundle(dist)), ['concrete-flag'])
  writeFileSync(join(dist, 'a.js'), `var x="${flag('...')}"`)
  assert.deepEqual(scanBundle(dist), [])
  mkdirSync(join(dist, 'assets'))
  writeFileSync(join(dist, 'assets', 'b.css'), '/* ' + 'gh' + 'p_' + 'a'.repeat(36) + ' */')
  writeFileSync(join(dist, 'assets', 'c.png'), 'AKIA' + 'A'.repeat(16)) // not a scanned extension
  assert.deepEqual(rules(scanBundle(dist)), ['github-token'])
  // Escaped braces are caught in the bundle; template literals are not.
  for (const t of ['COMS' + '\\x7b' + 'x_y}', 'COMS' + '\\x7B' + 'x_y}', 'COMS' + '&#123;x_y}', 'COMS' + '&#x7B;x_y}', 'coms' + '{x_y}']) {
    writeFileSync(join(dist, 'a.js'), `var x="${t}"`)
    assert.deepEqual(other(scanBundle(dist)), ['concrete-flag'], `bundle caught: ${t}`)
  }
  for (const t of quiet) {
    writeFileSync(join(dist, 'a.js'), t)
    assert.deepEqual(other(scanBundle(dist)), [], `bundle quiet: ${t}`)
  }
  // A secret file copied into the build fails by name alone; a symlink and a symlink cycle do not crash the walk.
  rmSync(join(dist, 'assets'), { recursive: true })
  writeFileSync(join(dist, 'a.js'), 'ok')
  for (const name of ['answers.json', '.env', 'sub/secrets/x.txt']) {
    mkdirSync(join(dist, name.includes('/') ? 'sub/secrets' : '.'), { recursive: true })
    writeFileSync(join(dist, name), '{}')
    assert.equal(scanBundle(dist).filter((f) => f.rule.startsWith('forbidden-path')).length, 1, `bundle path: ${name}`)
    rmSync(join(dist, name))
  }
  symlinkSync(dist, join(dist, 'loop'))
  symlinkSync(join(dist, 'missing'), join(dist, 'dangling'))
  assert.deepEqual(scanBundle(dist), [])
} finally {
  rmSync(dist, { recursive: true, force: true })
}

// Escaped spellings of the prefix are caught in the repo too; regex text and plain words are not.
const esc = ['%7B', '%7b', '\\{', '\\x7B', '\\u007b', '\\u{7b}', '\\u{7B}']
for (const o of esc) assert.deepEqual(rules(scanRepo([file('a.js', 'COMS' + o + 'x_y}')])), ['concrete-flag'], `repo caught: ${o}`)
for (const t of ['\\u0043' + 'OMS{x_y}', '\\x43' + 'OMS{x_y}', '\\x43' + 'OMS%7Bx_y%7D', 'COMS' + '%7Bx_y\\}', 'COMS' + '\\{x_y\\}']) assert.deepEqual(rules(scanRepo([file('a.js', t)])), ['concrete-flag'], `repo caught: ${t}`)
for (const t of ['COMS' + '\\{[a-z]+\\}', 'COMS%7B', 'COMS' + '\\{ x }', '\\u0043OMS is a club', 'COMS' + '%7B%7D']) assert.deepEqual(scanRepo([file('a.js', t)]), [], `repo quiet: ${t}`)

// Every secret pattern is caught.
const secrets = {
  'private-key': '-----BEGIN ' + 'RSA PRIVATE KEY-----',
  'github-token': 'gh' + 'p_' + 'a'.repeat(36),
  'github-pat': 'github' + '_pat_' + 'A'.repeat(50),
  'aws-access-key': 'AK' + 'IA' + 'A'.repeat(16),
  'slack-token': 'xo' + 'xb-' + '1234567890',
  'google-api-key': 'AI' + 'za' + 'a'.repeat(35),
  'anthropic-key': 'sk' + '-ant-' + 'a'.repeat(20),
  'openai-key': 'sk' + '-proj-' + 'a'.repeat(32),
}
for (const [rule, secret] of Object.entries(secrets)) {
  assert.ok(rules(scanRepo([file('src/a.js', `const k = "${secret}"`)])).includes(rule), `secret caught: ${rule}`)
}
assert.deepEqual(scanRepo([file('src/a.js', 'const k = "sk-short"')]), [], 'short strings are not keys')

// Forbidden tracked paths: case-insensitive, nested secrets/, and the ctf/files exemption is the key-file rule only.
const PUZZLE = 'backend/src/main/resources/ctf/files/'
const bad = ['secrets/x.txt', 'backend/secrets/x', 'a/ctf-digests.json', 'ctf-lab-key', 'labd-secret', 'runner/answers.json', 'Answers.json', 'runner/1.ref.py', '.env', '.ENV', '.env.local', 'a/tls.pem', 'Cert.PEM', 'a/b.key', 'a.p12', 'a.pfx', 'a.jks', 'a.keystore', 'id_rsa', 'ID_RSA', 'id_rsa.pub', 'id_ed25519', 'id_ecdsa', 'id_ecdsa.pub', 'ID_DSA', 'a/id_dsa', 'putty.PPK', 'a.ppk', 'vault.kdbx', 'x/Vault.KDBX']
for (const p of bad) assert.ok(forbiddenPathRule(p), `forbidden path: ${p}`)
for (const name of ['answers.json', 'ctf-digests.json', 'ctf-lab-key', 'labd-secret', 'x.ref.py', '.env', 'secrets/x', 'Answers.json', '.ENV']) assert.ok(forbiddenPathRule(PUZZLE + name), `forbidden under ctf/files: ${name}`)
for (const p of ['.env.example', '.env.sample', '.env.template', '.env.d.ts', 'src/app.js', 'src/secretsx/a.js', PUZZLE + 'net/cert.pem', PUZZLE + 'a.key']) assert.equal(forbiddenPathRule(p), null, `allowed path: ${p}`)
assert.deepEqual(rules(scanRepo([file(PUZZLE + 'net/cert.pem', 'x')])), [], 'puzzle key files are exempt')

// ctf/files text is scanned for flags (allowlist applies) and secret tokens, but not for private-key blocks.
assert.deepEqual(scanRepo([file(PUZZLE + 'net/cert.pem', secrets['private-key'] + '\n' + flag('x'))]), [], 'PEM block and allowlisted flag pass')
assert.deepEqual(rules(scanRepo([file(PUZZLE + 'a/chal.py', flag('temp_leak_probe'))])), ['concrete-flag'])
assert.deepEqual(rules(scanRepo([file(PUZZLE + 'a/chal.py', secrets['github-token'])])), ['github-token'])
assert.deepEqual(scanRepo([file(PUZZLE + 'crypto-digest-candidates/chal.py', 'print("<password>_<salt>")')]), [])
// Secret boundaries: prefixed tokens are caught anywhere; only the generic sk- form needs a leading boundary; every hit on a minified line is reported.
assert.deepEqual(rules(scanRepo([file('a.js', 'data:image/png;base64,Zx' + secrets['github-token'] + 'Q')])), ['github-token'])
assert.deepEqual(scanRepo([file('a.js', 'task-' + 'a'.repeat(32))]), [])
assert.deepEqual(scanRepo([file('a.js', 'x' + 'sk' + '-' + 'a'.repeat(32))]), [], 'generic sk- inside a longer run')
for (const [rule, secret] of Object.entries(secrets).filter(([r]) => r !== 'private-key')) {
  for (const lead of ['foo-', 'x_', '\\n', '\\t']) assert.ok(rules(scanRepo([file('a.js', lead + secret)])).includes(rule), `${rule} after ${lead}`)
}
for (const key of ['sk' + '-proj-' + 'a_b-'.repeat(10), 'sk' + '-svcacct-' + 'a'.repeat(40), 'sk' + '-admin-' + 'a'.repeat(40)]) assert.deepEqual(rules(scanRepo([file('a.js', key)])), ['openai-key'], key.slice(0, 8))
// Generic sk- right after an escaped newline/tab is caught; ordinary words are not.
const generic = 'sk' + '-' + 'a'.repeat(32)
for (const lead of ['\\n', '\\r', '\\t', '\\b', '\\f', '\\v', '\\"']) assert.deepEqual(rules(scanRepo([file('a.js', lead + generic)])), ['openai-key'], `generic sk- after ${lead}`)
for (const t of ['\\ntask-' + 'a'.repeat(32), 'desk-' + 'a'.repeat(32), '\\nsk-short', 'mask-' + 'a'.repeat(32)]) assert.deepEqual(scanRepo([file('a.js', t)]), [], `generic quiet: ${t}`)
assert.equal(scanRepo([file('a.js', `${secrets['github-token']} ${secrets['aws-access-key']} ${secrets['github-token']}`)]).length, 3, 'all matches on a line')

// Binary files are skipped by extension; text is never hidden by a NUL byte or UTF-16.
assert.deepEqual(scanRepo([{ path: 'a.PNG', content: Buffer.from(flag('temp_leak_probe')) }]), [])
assert.deepEqual(rules(scanRepo([{ path: 'a.txt', content: Buffer.concat([Buffer.from([0]), Buffer.from(flag('temp_leak_probe'))]) }])), ['concrete-flag'], 'NUL prefix')
const utf16 = Buffer.from(flag('temp_leak_probe'), 'utf16le')
assert.deepEqual(rules(scanRepo([{ path: 'a.txt', content: Buffer.concat([Buffer.from([0xff, 0xfe]), utf16]) }])), ['concrete-flag'], 'UTF-16LE BOM')
assert.deepEqual(rules(scanRepo([{ path: 'a.txt', content: Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(utf16).swap16()]) }])), ['concrete-flag'], 'UTF-16BE BOM')
assert.deepEqual(rules(scanRepo([{ path: 'a.txt', content: utf16 }])), ['concrete-flag'], 'UTF-16 without BOM')
const utf32 = (text, be) => {
  const out = Buffer.alloc(text.length * 4)
  for (let i = 0; i < text.length; i++) (be ? out.writeUInt32BE : out.writeUInt32LE).call(out, text.charCodeAt(i), i * 4)
  return out
}
assert.deepEqual(rules(scanRepo([{ path: 'a.txt', content: Buffer.concat([Buffer.from([0xff, 0xfe, 0, 0]), utf32(flag('temp_leak_probe'), false)]) }])), ['concrete-flag'], 'UTF-32LE BOM')
assert.deepEqual(rules(scanRepo([{ path: 'a.txt', content: Buffer.concat([Buffer.from([0, 0, 0xfe, 0xff]), utf32(flag('temp_leak_probe'), true)]) }])), ['concrete-flag'], 'UTF-32BE BOM')
assert.deepEqual(scanRepo([{ path: 'a.txt', content: Buffer.from([0xff, 0xfe, 0, 0, 0xff, 0xff, 0xff, 0xff, 1]) }]), [], 'UTF-32 out-of-range code point and a trailing partial unit')
// Surrogates are not scalar values in UTF-32: each becomes U+FFFD and two never fuse into one non-BMP character.
assert.equal(decodeText(Buffer.concat([Buffer.from([0xff, 0xfe, 0, 0]), utf32('\ud83d\ude00', false)])), '\ufffd\ufffd')

// Masking never prints the whole match: flags show shape and length only, tokens at most 4 characters.
const finding = scanRepo([file('a.js', secrets['github-token'])])[0]
assert.equal(finding.match, mask(secrets['github-token']))
assert.ok(!finding.match.includes(secrets['github-token']) && finding.match.endsWith('…') && finding.match.length <= 5)
const flagFinding = scanRepo([file('a.md', flag('temp_leak_probe'))])[0]
assert.equal(flagFinding.match, `COMS{…}(len ${flag('temp_leak_probe').length})`)
assert.ok(!flagFinding.match.includes('temp'))
assert.equal(maskFlag(flag('x')), 'COMS{…}(len 7)')
assert.ok(!scanRepo([file('a.md', flag('x_secret'))])[0].match.includes('x'.repeat(1) + '_'), 'no inner character')
assert.ok(!maskFlag(flag('x')).includes('x'), 'COMS{x} never prints x')

// digests mode on a temp fixture: a match prints the id and a masked literal, never the digest.
const tmp = mkdtempSync(join(tmpdir(), 'leak-guard-digests-'))
try {
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: tmp, encoding: 'utf8' })
    assert.equal(r.status, 0, `git ${args[0]}: ${r.stderr}`)
    return r
  }
  git('init', '-q')
  writeFileSync(join(tmp, 'doc.md'), `example ${flag('temp_leak_probe')} and ${flag('...')}`)
  git('add', 'doc.md')
  const digest = createHash('sha256').update('web-x\n' + flag('temp_leak_probe')).digest('hex')
  const hit = matchDigests({ 'web-x': digest }, trackedFiles(tmp))
  assert.deepEqual(hit.matches, [{ id: 'web-x', match: maskFlag(flag('temp_leak_probe')) }])
  assert.equal(hit.literals, 1)
  assert.equal(matchDigests({ 'web-x': digest.toUpperCase() }, trackedFiles(tmp)).matches.length, 1, 'uppercase hex matches')
  assert.equal(matchDigests({ 'web-x': '0'.repeat(64) }, trackedFiles(tmp)).matches.length, 0)
  assert.equal(matchDigests({ 'other-id': digest }, trackedFiles(tmp)).matches.length, 0, 'the id is part of the hash')
  assert.ok(!JSON.stringify(hit).includes(digest), 'digests are never returned')
  // The digests JSON goes in on stdin: the CLI takes no file path.
  const cli = (content) => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/leak-guard.mjs', import.meta.url)), 'digests'], { encoding: 'utf8', cwd: tmp, input: content })
  // The CLI scans the real checkout: it must hold COMS{sample} (allowlisted). Counts, ids and masks only; never a digest or literal.
  const real = createHash('sha256').update('web-x\n' + flag('sample')).digest('hex')
  const noHex = (r) => assert.doesNotMatch(r.stdout + r.stderr, /[0-9a-f]{16}|sample/i, 'no hex or literal printed')
  let r = cli(JSON.stringify({ 'web-x': '0'.repeat(64) }))
  assert.equal(r.status, 0)
  assert.match(r.stdout, /^ids 1, literals \d+, matches 0\n$/)
  noHex(r)
  r = cli(JSON.stringify({ 'web-x': real }))
  assert.equal(r.status, 1)
  assert.equal(r.stderr, `web-x: public text equals the real answer: ${maskFlag(flag('sample'))}\n`)
  assert.match(r.stdout, /^ids 1, literals \d+, matches 1\n$/)
  noHex(r)
  for (const bad of ['{"web-x": "' + digest.slice(0, 20) + '"', '{}', '[]', '{"web-x": 5}', '{"web-x": "not hex"}', 'null']) {
    r = cli(bad)
    assert.equal(r.status, 1, `bad digests file: ${bad}`)
    assert.equal(r.stdout, '')
    assert.doesNotMatch(r.stderr, new RegExp(digest.slice(0, 20)), 'input is never echoed')
  }
  // Nothing on stdin (the old "missing file" case): a clear failure, not a silent pass.
  r = cli('')
  assert.equal(r.status, 1)
  assert.equal(r.stdout, '')
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

// ---- Modes `new` and `staged`: content that is not public yet. Values are joined at runtime, like the secrets above.
const scan = (path, text = 'x') => scanNew({ files: [file(path, text)], known: [] })
const phone = ['010', '8372', '5914'].join('-')
const student = '2021' + '305' + '147'
const email = 'minsu.kim' + '@' + 'naver.com'

// Photos, media and documents are refused outside the reviewed artwork folders, whatever the letter case.
for (const p of ['public/cms/open/0-09.webp', 'public/cms/open/3-01.webp', 'public/cms/open/team.webp', 'public/activities/2026/a.webp', 'public/hackathon-2026/x/demo.mp4', 'src/assets/team.jpg', 'public/team.png', 'a.JPG', 'docs/명단.xlsx', 'docs/a.hwp', 'b.HEIC', 'x/c.pdf', 'tests/fixtures/members.csv', 'my/docs/images/a.png']) assert.deepEqual(rules(scan(p)), ['private-file'], `refused: ${p}`)
for (const p of ['public/cms/open/0-01.webp', 'public/cms/open/2-08.webp', 'docs/images/home.png', 'public/og-image.jpg', 'public/icon-192.png', 'public/study-media/android/a.webp', 'src/assets/rewards/badges/a.webp', 'lab/public/parts/a.webp', 'tests/e2e/visual.spec.js-snapshots/a.png', 'public/icons.svg', 'src/pages/memberCsv.ts']) assert.deepEqual(scan(p), [], `allowed: ${p}`)

// Fail closed: whatever the guard does not read as text is refused, by name or by content, unless its exact kind of file is allowed there.
const binary = (path, bytes = [0x53, 0, 0x51]) => scanNew({ files: [{ path, content: Buffer.from(bytes) }], known: [] })
for (const p of ['backend/members.db', 'dump.gz', 'roster.dat', 'backup.tar', 'members', 'docs/notes.bak', 'a.md', 'lib/x.jar', 'public/font.woff2']) assert.deepEqual(rules(binary(p)), ['private-file'], `unread: ${p}`)
for (const p of ['backend/members.db', 'dump.gz', 'roster.dat']) assert.deepEqual(rules(scan(p, '')), ['private-file'], `skipped by name: ${p}`)
assert.deepEqual(rules(binary('members', [0xc8, 0xab, 0xb1, 0xe6])), ['private-file'], 'not UTF-8, without a NUL byte')
assert.deepEqual(scan('members', '홍길동'), [], 'readable text needs no extension')
// An artwork folder takes its own image types only.
for (const p of ['docs/images/roster.xlsx', 'docs/images/a.pdf', 'docs/images/a.zip', 'lab/public/parts/a.mp4', 'public/study-media/android/a.pdf', 'public/og-team.pdf', 'src/assets/rewards/badges/a.csv', 'src/assets/fonts/a.zip', 'tests/e2e/visual.spec.js-snapshots/a.webm']) assert.deepEqual(rules(binary(p)), ['private-file'], `wrong type: ${p}`)
for (const p of ['public/cms/open/0-01.webp', 'public/cms/open/2-08.webp', 'docs/images/home.png', 'src/assets/fonts/a.woff2', 'lab/public/blockly-media/handopen.cur', 'backend/gradle/wrapper/gradle-wrapper.jar']) assert.deepEqual(binary(p), [], `needed: ${p}`)
assert.equal(binary(`제출.${student}`)[0].match, '(binary)', 'an odd extension is not echoed')

// Members-only material is refused whatever it holds: it belongs in the private repository. Its tests' own samples are not it.
for (const p of ['runner/algorithms/catalog.json', PUZZLE + 'x/a.db', PUZZLE + 'x/a.txt', 'backend/src/main/resources/ctf/web.json', 'backend/src/main/resources/study-lessons/c.html', 'backend/src/main/resources/Study-Lessons/new.html']) assert.deepEqual(rules(binary(p)), ['members-only'], `members only: ${p}`)
assert.deepEqual(membersOnlyFindings([file('backend/src/test/resources/ctf/files/web-other-record/other.bin', 'x'), file('src/pages/ctf/a.tsx', 'x')]), [])

// Exif: camera, location or an unreadable block is refused; the picture's own size and resolution are not.
const exif = (tag, sub) => {
  const table = (t, value) => Buffer.from([1, 0, t & 255, t >> 8, 4, 0, 1, 0, 0, 0, value, 0, 0, 0])
  return Buffer.concat([Buffer.from('II*\0\x08\0\0\0', 'latin1'), table(tag, 22), ...(sub ? [table(sub, 1)] : [])])
}
const jpeg = (tiff) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 0]), Buffer.from('Exif\0\0', 'latin1'), tiff])
const chunk = (name, tiff) => Buffer.concat([Buffer.from(name, 'latin1'), tiff])
for (const [name, image] of [['compressed XMP', Buffer.from('iTXtXML:com.adobe.xmp\0\x01\0', 'latin1')], ['camera', jpeg(exif(0x10f))], ['location', jpeg(exif(0x8825))], ['second table', jpeg(exif(0x8769, 0xa431))], ['PNG', chunk('eXIf', exif(0x110))], ['WebP', chunk('EXIF\x20\0\0\0', exif(0x110))], ['cut off', jpeg(Buffer.from('II*\0'))], ['not TIFF', jpeg(Buffer.from('????????'))]]) {
  assert.ok(hasPhotoMetadata(image), `Exif caught: ${name}`)
  assert.deepEqual(rules(scanNew({ files: [{ path: 'public/og-image.jpg', content: image }], known: [] })), ['photo-metadata'], name)
}
for (const image of [jpeg(exif(0x112)), jpeg(exif(0x8769, 0xa002)), Buffer.from([0xff, 0xd8, 0xff, 0xdb])]) assert.ok(!hasPhotoMetadata(image), 'no origin in the picture')

// Real-looking values are caught in text and in file names, in every usual spelling.
for (const v of [phone.replace('-', ') '), `(${phone.replace('-', ')')}`, phone.replaceAll('-', ' - '), phone.replaceAll('-', '\u2013')]) assert.deepEqual(rules(scan('a.md', v)), ['personal-data:phone'], v)
for (const v of [`011) ${phone}`, `016. ${phone}`, `011 ${phone}`]) assert.deepEqual(rules(scan('a.md', v)), ['personal-data:phone'], v)
for (const v of [phone, phone.replaceAll('-', ''), phone.replaceAll('-', ' '), phone.replaceAll('-', '.'), '+82 ' + phone.slice(1), ['011', '372', '5914'].join('-')]) assert.deepEqual(rules(scan('a.md', `전화 ${v}입니다`)), ['personal-data:phone'], `phone: ${v.length}`)
for (const t of [student, `"${student}"`, `_${student}_`, `홍길동,3,${student},60기`]) assert.deepEqual(rules(scan('a.java', t)), ['personal-data:student-number'])
for (const v of [email, email.toUpperCase(), 'contest99' + '@' + 'gmail.com', 'minsu' + '@' + 'kw.ac.kr']) assert.deepEqual(rules(scan('a.ts', `mailto:${v}.`)), ['personal-data:email'])
for (const v of ['minsu' + '@' + 'some-company.co.kr', 'minsu' + '@' + 'proton.me', 'minsu' + '@' + 'notexample.com', 'minsu' + '@' + 'example.com.evil.kr', 'minsu' + '@' + 'example.io', 'minsu' + '@' + '2x.com', 'me' + '@' + 'minsu.dev']) assert.deepEqual(rules(scan('a.ts', v)), ['personal-data:email'], `any provider: ${v.length}`)
for (const v of ['minsu@example.com', 'minsu@mail.example.org', 'minsu@example.test', 'noreply@coms.kw.ac.kr', 'git@github.com:a/b.git', '1+a@users.noreply.github.com', 'logo@2x.png', 'react@19.2.0', '@types/node']) assert.deepEqual(rules(scan('a.ts', v)), [], `not a person: ${v}`)
assert.deepEqual(rules(scan(`docs/제출_${student}.txt`)), ['personal-data:student-number'], 'file name')
for (const v of ['2026121514', '2026110501']) assert.deepEqual(rules(scan('src/a.ts', v)), [], `${v} is a date`)
assert.deepEqual(rules(scan('src/a.ts', '2021' + '121514')), ['personal-data:student-number'], 'an older year is no date')
assert.deepEqual(rules(scan('src/a.ts', '2026' + '121514' + '@' + 'kw.ac.kr')), ['personal-data:email'], 'nor is the name in an address')
// The log is public: a file name is masked even where its shape hides the value from the rules.
for (const name of [`${student}.7z`, `01.${student}.pdf`, `1.${phone}.jpg`, `${phone.replaceAll('-', '\u2013')}.jpg`, `minsu.kim.${student}@naver.com.pdf`]) {
  const shown = JSON.stringify(scan(`docs/${name}`))
  for (const v of [student, phone, phone.slice(-4), 'minsu.kim', 'naver']) assert.ok(!shown.includes(v), `${name} is shown as ${shown}`)
}
assert.deepEqual(rules(scan('docs/meeting.rtf', 'text')), ['private-file'])
for (const path of ['tests/a.test.mjs', 'tests/e2e/a.spec.js', 'backend/src/test/java/A.java']) {
  assert.deepEqual(rules(scan(path, student)), [], `${path}: student numbers are allowed in tests`)
  assert.deepEqual(rules(scan(path, phone)), ['personal-data:phone'], `${path}: phone numbers are not`)
}
for (const path of ['src/latest/a.ts', 'tests/fixtures/members.json', 'backend/src/test/resources/members.sql']) assert.deepEqual(rules(scan(path, student)), ['personal-data:student-number'], `${path}: not test code`)

// Made-up values and long numbers pass.
const madeUp = ['010-0000-0000', '010-1234-5678', '01012345678', '010-1111-2222', '010-9999-8888', '010-2345-6789', '011-123-4567', '2026000001', '2099100001', '2026123456', '2026999999', '2026990101', '2020100001', 'user1' + '@' + 'gmail.com', '2026000001' + '@' + 'kw.ac.kr', 'kim' + '@' + 'example.com']
const numbers = [student + '7', '9' + student, student + 'ab', 'f3' + student, `37.${student}`, `${student}.5`, '1' + phone.replaceAll('-', ''), phone.replaceAll('-', '') + '3301', 'a' + phone.replaceAll('-', ''), '010 0110 1101', '4f2a ' + student.slice(0, 4) + ' ' + student.slice(4, 8)]
for (const t of [...madeUp, ...numbers]) assert.deepEqual(scan('a.md', `값 ${t} 끝`), [], `quiet: ${t}`)
assert.deepEqual(scan('a.txt', `${student}${phone.replaceAll('-', '')}`.repeat(4000)), [], 'one long digit string')
ALLOWED_PERSONAL_DATA.add(email)
assert.deepEqual(scan('a.md', email), [], 'reviewed public address')
ALLOWED_PERSONAL_DATA.delete(email)

// The rest runs in a throwaway repository that holds a copy of the guard and its hooks.
const box = mkdtempSync(join(tmpdir(), 'leak-guard-new-'))
try {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))), GIT_CONFIG_GLOBAL: join(box, 'none'), GIT_CONFIG_NOSYSTEM: '1' }
  const repo = join(box, 'repo')
  const run = (cmd, args, { cwd = repo, input } = {}) => spawnSync(cmd, args, { cwd, env, input, encoding: 'utf8' })
  const git = (...args) => {
    const r = run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args])
    assert.equal(r.status, 0, `git ${args[0]}: ${r.stderr}`)
    return r.stdout.trim()
  }
  const put = (path, content) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), content)
  }
  const commit = (message) => {
    git('add', '-A')
    git('commit', '-q', '-m', message)
    return git('rev-parse', 'HEAD')
  }
  const fresh = (base, ...tips) => scanNew(newFiles({ cwd: repo, base, tips: tips.length ? tips : ['HEAD'] }), repo)
  const staged = () => scanNew(stagedFiles(repo), repo)

  mkdirSync(repo)
  git('init', '-q', '-b', 'main')
  put('.gitignore', 'guard-ignored\n')
  for (const p of ['scripts/leak-guard.mjs', 'scripts/leak-guard-allow.mjs', '.githooks/pre-commit', '.githooks/pre-push']) cpSync(join(root, p), join(repo, p))
  put('old.md', `연락처 ${phone}\n`)
  put('public/activities/old.jpg', 'already public')
  const base = commit('base')
  git('update-ref', 'refs/remotes/origin/main', base)
  assert.deepEqual(fresh(''), [], 'nothing new')

  // A file that a later commit deletes is still published by the push.
  put('public/activities/new.jpg', 'photo')
  commit('add')
  rmSync(join(repo, 'public/activities/new.jpg'))
  const gone = commit('delete')
  for (const f of [fresh(''), fresh(base), fresh('origin/main', gone)]) assert.deepEqual(f, [{ file: 'public/activities/new.jpg', line: 0, rule: 'private-file', match: '.jpg' }])
  git('reset', '-q', '--hard', base)

  // The same content under several paths: each path is judged, also when a later commit renames it, and a name may hold a newline.
  put('aaa.txt', 'one')
  for (const p of ['z/roster.csv', 'z/member\nlist.csv', 'secrets/db.txt']) put(p, 'one')
  put('docs/images/a.png', 'two')
  put('photos/me.png', 'two')
  put('backend/src/test/T.java', student)
  put('docs/list.md', student)
  put('r.csv', 'three')
  git('add', '-Af')
  git('commit', '-q', '-m', 'copies')
  renameSync(join(repo, 'r.csv'), join(repo, 'r.txt'))
  commit('rename a new file')
  const copies = ['docs/list.md', 'photos/me.png', 'r.csv', 'secrets/db.txt', 'z/member\nlist.csv', 'z/roster.csv']
  assert.deepEqual([...new Set(fresh('').map((f) => f.file))].sort(), copies)
  git('reset', '-q', '--hard', base)

  // Part of a public address is a new address; a public value next to an underscore is still public.
  put('public.md', `foo.${email} user_${student}_a\n`)
  git('update-ref', 'refs/remotes/origin/main', commit('public values'))
  put('b.md', `user_${student}_b ${email}\n`)
  commit('part of an address')
  assert.deepEqual(rules(fresh('')), ['personal-data:email'])
  git('update-ref', 'refs/remotes/origin/main', base)
  git('reset', '-q', '--hard', base)

  // Renaming a public file and moving a public value publish nothing new; a new value next to it does.
  renameSync(join(repo, 'public/activities/old.jpg'), join(repo, 'public/activities/renamed.jpg'))
  put('moved.md', `옮긴 연락처 ${phone}\n`)
  git('add', '-A')
  assert.deepEqual(staged(), [], 'staged rename')
  commit('rename')
  assert.deepEqual(fresh(''), [], 'committed rename')
  put('moved.md', `옮긴 연락처 ${phone}, ${student}\n`)
  commit('new value')
  assert.deepEqual(fresh('').map((f) => [f.file, f.line, f.rule]), [['moved.md', 1, 'personal-data:student-number']])
  git('reset', '-q', '--hard', base)

  // The index is judged, not the working tree, in both directions.
  put('a.md', email)
  git('add', 'a.md')
  put('a.md', 'cleaned, but not staged')
  assert.deepEqual(rules(staged()), ['personal-data:email'])
  git('add', 'a.md')
  put('a.md', email)
  assert.deepEqual(staged(), [])
  git('reset', '-q', '--hard', base)

  // The same rules hold for what is staged, from the blob in the index.
  const nul = Buffer.from([0x53, 0, 0x51])
  for (const p of ['members.db', 'dump.gz', 'members', 'docs/images/roster.xlsx', 'docs/images/a.pdf', 'docs/images/ok.png', 'src/assets/fonts/ok.woff2', PUZZLE + 'x/ok.db']) put(p, nul)
  git('add', '-A')
  assert.deepEqual(staged().map((f) => `${f.rule} ${f.file}`), [`members-only ${PUZZLE}x/ok.db`, ...['docs/images/a.pdf', 'docs/images/roster.xlsx', 'dump.gz', 'members', 'members.db'].map((p) => `private-file ${p}`)])
  git('reset', '-q', '--hard', base)

  // What a merge brings in from main is public already.
  git('checkout', '-q', '-b', 'side')
  put('old.md', 'side\n')
  commit('side')
  git('checkout', '-q', 'main')
  put('old.md', `main ${student}\n`)
  put('public/activities/main.jpg', 'from main')
  git('update-ref', 'refs/remotes/origin/main', commit('main'))
  git('checkout', '-q', 'side')
  assert.equal(run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'merge', '-q', 'main']).status, 1, 'the merge conflicts')
  put('old.md', `side and main ${student}\n`)
  git('add', '-A')
  assert.deepEqual(staged(), [], 'conflicted merge')
  commit('merge')
  assert.deepEqual(fresh(''), [], 'merge commit')
  git('checkout', '-q', 'main')

  // CLI and hooks: exit codes, advice, and output that never holds a value, not even through a file name.
  const quietOutput = (r) => [phone, student, email, 'minsu'].forEach((v) => assert.ok(!(r.stdout + r.stderr).includes(v), 'value printed'))
  git('config', 'core.hooksPath', '.githooks')
  put(`docs/${student}.md`, `${phone.replace('8372', '8373')} ${student.replace('147', '148')} ${email}`)
  put('docs/a.pdf', 'x')
  git('add', '-A')
  let r = run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-m', 'x'])
  assert.equal(r.status, 1, 'pre-commit stops the commit')
  assert.match(r.stderr, /docs\/a\.pdf:0: private-file: \.pdf\n/)
  assert.match(r.stderr, /personal-data:phone: 0…\(len 13\)[^]*personal-data:email: m…\(len 19\)/)
  assert.match(r.stderr, /활동 기록, 사진첩, 자료실, 스터디 모임/)
  quietOutput(r)
  git('commit', '-q', '--no-verify', '-m', 'x')
  const leak = git('rev-parse', 'HEAD')
  r = run(process.execPath, ['scripts/leak-guard.mjs', 'new'])
  assert.equal(r.status, 1)
  quietOutput(r)
  // Pushing: every pushed ref counts, whatever is checked out; deleting a remote branch is not a push of content.
  const remote = join(box, 'remote.git')
  git('init', '-q', '--bare', remote)
  git('checkout', '-q', '-b', 'clean', 'origin/main')
  r = run('git', ['push', remote, `${leak}:refs/heads/leak`])
  assert.notEqual(r.status, 0, 'pre-push stops the push')
  quietOutput(r)
  assert.equal(git('ls-remote', remote), '')
  git('push', '-q', remote, 'clean:refs/heads/clean')
  git('push', '-q', remote, ':refs/heads/clean')
  // What the remote already has is not checked again, whatever the remote is called.
  git('remote', 'add', 'club', remote)
  git('update-ref', 'refs/remotes/club/old', leak)
  git('push', '-q', 'club', `${leak}:refs/heads/leak`)

  // One config for all worktrees: the hooks work in a linked one, and a branch without .githooks commits as before.
  const linked = join(box, 'linked')
  git('worktree', 'add', '-q', '-b', 'linked', linked, 'clean')
  writeFileSync(join(linked, 'b.png'), 'x')
  const inLinked = (...args) => run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: linked })
  inLinked('add', '-A')
  r = inLinked('commit', '-m', 'x')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /b\.png:0: private-file/)
  inLinked('reset', '-q', '--hard')
  assert.equal(inLinked('rm', '-rq', '.githooks').status, 0)
  assert.equal(inLinked('commit', '-qm', 'branch without hooks').status, 0, 'a missing hooks folder is harmless')
} finally {
  rmSync(box, { recursive: true, force: true })
}

// The real checks: every tracked file, then the build when there is one.
const tracked = trackedFiles()
assert.ok(tracked.length > 0, 'git ls-files returned tracked files')
assert.deepEqual(scanRepo(tracked), [], 'tracked files hold no flag, key or secret path outside the allowlist')
assert.deepEqual(membersOnlyFindings(tracked), [], 'members-only material is not tracked')
const content = contentFiles()
assert.throws(() => contentFiles(fileURLToPath(new URL('.', import.meta.url))), /is not here/, 'a missing folder is not a clean result')
assert.deepEqual(scanContent(content), [], 'the members-only material holds no real flag, key or personal data')
assert.deepEqual(rules(scanContent([file('backend/src/main/resources/ctf/a.json', phone)])), ['personal-data:phone'])

const distDir = fileURLToPath(new URL('../dist/', import.meta.url))
// CI runs this again after the build with REQUIRE_DIST=1, so a missing build fails instead of skipping.
if (process.env.REQUIRE_DIST === '1') {
  assert.ok(existsSync(distDir), 'REQUIRE_DIST=1 but dist/ is missing: build first')
  assert.ok(bundleFiles(distDir).length > 0, 'the build holds at least one file to scan')
}
if (existsSync(distDir)) assert.deepEqual(scanBundle(distDir), [], 'the built bundle holds placeholders only')

console.log('leak guard passed')
