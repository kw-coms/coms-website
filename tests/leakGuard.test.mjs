import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ALLOWED_FLAG_LITERALS } from '../scripts/leak-guard-allow.mjs'
import { flagLiterals, forbiddenPathRule, isPlaceholder, mask, matchDigests, scanBundle, scanRepo, trackedFiles } from '../scripts/leak-guard.mjs'

// Secrets below are built at runtime so this file does not trip the scan it tests.
const file = (path, text) => ({ path, content: Buffer.from(text) })
const rules = (findings) => findings.map((f) => f.rule)
const flag = (inner) => 'COMS' + '{' + inner + '}'

// Flag literals: placeholders pass, concrete ones fail, unterminated prose is no literal.
for (const inner of ['', '...', '…', '소문자_식별자', '값', 'a_...']) assert.ok(isPlaceholder(inner), `placeholder: ${inner}`)
for (const inner of ['x', 'base_zoo', 'abc_123']) assert.ok(!isPlaceholder(inner), `concrete: ${inner}`)
assert.deepEqual(rules(scanRepo([file('a.md', `${flag('...')} ${flag('소문자_식별자')}`)])), [])
assert.deepEqual(rules(scanRepo([file('a.md', flag('temp_leak_probe'))])), ['concrete-flag'])
assert.deepEqual(flagLiterals('COMS{ open prose and COMS{abc'), [])
assert.equal(flagLiterals(`ok\n${flag('abc')}`)[0].line, 2)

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
} finally {
  rmSync(dist, { recursive: true, force: true })
}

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

// Forbidden tracked paths, and the ctf/files exemption.
const bad = ['secrets/x.txt', 'a/ctf-digests.json', 'ctf-lab-key', 'labd-secret', 'runner/answers.json', 'runner/1.ref.py', '.env', '.env.local', 'a/tls.pem', 'a/b.key', 'a.p12', 'a.pfx', 'a.jks', 'a.keystore', 'id_rsa', 'id_rsa.pub', 'id_ed25519']
for (const p of bad) assert.ok(forbiddenPathRule(p), `forbidden path: ${p}`)
for (const p of ['.env.example', 'src/app.js', 'backend/src/main/resources/ctf/files/net/cert.pem', 'backend/src/main/resources/ctf/files/a.key']) assert.equal(forbiddenPathRule(p), null, `allowed path: ${p}`)
assert.deepEqual(scanRepo([file('backend/src/main/resources/ctf/files/net/cert.pem', secrets['private-key'] + '\n' + flag('x'))]), [], 'puzzle data is skipped')

// Binary files are skipped.
assert.deepEqual(scanRepo([{ path: 'a.bin', content: Buffer.concat([Buffer.from([0]), Buffer.from(flag('temp_leak_probe'))]) }]), [])

// Masking never prints the whole match.
const finding = scanRepo([file('a.js', secrets['github-token'])])[0]
assert.equal(finding.match, mask(secrets['github-token']))
assert.ok(!finding.match.includes(secrets['github-token']) && finding.match.endsWith('…'))
assert.ok(!scanRepo([file('a.md', flag('temp_leak_probe'))])[0].match.includes('temp_leak_probe'))

// digests mode on a temp fixture: a match prints the id and a masked literal, never the digest.
const tmp = mkdtempSync(join(tmpdir(), 'leak-guard-digests-'))
try {
  const git = (...args) => spawnSync('git', args, { cwd: tmp, encoding: 'utf8' })
  git('init', '-q')
  writeFileSync(join(tmp, 'doc.md'), `example ${flag('temp_leak_probe')} and ${flag('...')}`)
  git('add', 'doc.md')
  const digest = createHash('sha256').update('web-x\n' + flag('temp_leak_probe')).digest('hex')
  const hit = matchDigests({ 'web-x': digest }, trackedFiles(tmp))
  assert.deepEqual(hit.matches, [{ id: 'web-x', match: mask(flag('temp_leak_probe')) }])
  assert.equal(hit.literals, 2)
  assert.equal(matchDigests({ 'web-x': '0'.repeat(64) }, trackedFiles(tmp)).matches.length, 0)
  assert.equal(matchDigests({ 'other-id': digest }, trackedFiles(tmp)).matches.length, 0, 'the id is part of the hash')
  assert.ok(!JSON.stringify(hit).includes(digest), 'digests are never returned')
  // CLI on the real checkout: clean digests exit 0 with counts only, no digest or literal printed.
  writeFileSync(join(tmp, 'digests.json'), JSON.stringify({ 'web-x': digest }))
  const cli = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/leak-guard.mjs', import.meta.url)), 'digests', join(tmp, 'digests.json')], { encoding: 'utf8' })
  assert.equal(cli.status, 0)
  assert.match(cli.stdout, /^ids 1, literals \d+, matches 0$/m)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

// The real checks: every tracked file, then the build when there is one.
assert.deepEqual(scanRepo(trackedFiles()), [], 'tracked files hold no flag, key or secret path outside the allowlist')

const distDir = fileURLToPath(new URL('../dist/', import.meta.url))
// CI runs this again after the build with REQUIRE_DIST=1, so a missing build fails instead of skipping.
if (process.env.REQUIRE_DIST === '1') assert.ok(existsSync(distDir), 'REQUIRE_DIST=1 but dist/ is missing: build first')
if (existsSync(distDir)) assert.deepEqual(scanBundle(distDir), [], 'the built bundle holds placeholders only')

console.log('leak guard passed')
