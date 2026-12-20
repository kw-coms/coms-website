import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ALLOWED_FLAG_LITERALS } from '../scripts/leak-guard-allow.mjs'
import { bundleFiles, decodeText, flagLiterals, forbiddenPathRule, isPlaceholder, mask, maskFlag, matchDigests, scanBundle, scanRepo, trackedFiles } from '../scripts/leak-guard.mjs'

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

// The real checks: every tracked file, then the build when there is one.
const tracked = trackedFiles()
assert.ok(tracked.length > 0, 'git ls-files returned tracked files')
assert.deepEqual(scanRepo(tracked), [], 'tracked files hold no flag, key or secret path outside the allowlist')

const distDir = fileURLToPath(new URL('../dist/', import.meta.url))
// CI runs this again after the build with REQUIRE_DIST=1, so a missing build fails instead of skipping.
if (process.env.REQUIRE_DIST === '1') {
  assert.ok(existsSync(distDir), 'REQUIRE_DIST=1 but dist/ is missing: build first')
  assert.ok(bundleFiles(distDir).length > 0, 'the build holds at least one file to scan')
}
if (existsSync(distDir)) assert.deepEqual(scanBundle(distDir), [], 'the built bundle holds placeholders only')

console.log('leak guard passed')
