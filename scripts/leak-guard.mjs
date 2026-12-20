#!/usr/bin/env node
// Keeps flags, answer digests and keys out of the public repository and the shipped bundle.
// See docs/server-only-answers.md.
//
//   node scripts/leak-guard.mjs repo            tracked files (git ls-files)
//   node scripts/leak-guard.mjs bundle [dir]    built files in dist/ (default ./dist)
//   node scripts/leak-guard.mjs digests <file>  server admin: no public flag-shaped text equals a real answer
//
// Findings are masked (flag literals: shape and length only; tokens: 4 characters + an ellipsis) so CI logs never carry a whole secret.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ALLOWED_FLAG_LITERALS } from './leak-guard-allow.mjs'

// Scope: this guard catches accidental commits, not a determined author. Deliberate obfuscation
// (string concatenation such as "COMS{"+"x"+"}", base64 or hex encoding) is out of scope.

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// Downloadable puzzle data: holds intended PEM blocks, so only the private-key-block and key-file rules skip it.
const PUZZLE_DATA_PREFIX = 'backend/src/main/resources/ctf/files/'
const BINARY_EXTENSIONS =
  /\.(png|jpe?g|gif|webp|avif|bmp|tiff?|ico|icns|woff2?|ttf|otf|eot|mp[34]|m4a|webm|mov|ogg|wav|flac|zip|gz|tgz|bz2|xz|7z|rar|pcap|pcapng|apk|jar|class|so|dylib|dll|exe|bin|wasm|o|a|pyc|pdf|db|sqlite|iso|img|dat)$/i

// Real flag charset only: template literals, f-strings and regex text never match.
const FLAG_LITERAL = /COMS\{([A-Za-z0-9_]*)\}/gi
// Escaped spellings, checked in the repo and the bundle: an escaped `C` (\x43, \u0043) or an escaped `{`
// (\x7b, \u007b, \u{7b}, %7B, \{, &#123;, &#x7b;), then inner, then `}` or an escaped `}`. Hex digits are case-insensitive.
const ESC_OPEN = String.raw`\\x7b|\\u007b|\\u\{0*7b\}|%7b|\\\{|&#0*123;|&#x0*7b;`
const ESC_CLOSE = String.raw`\}|\\x7d|\\u007d|\\u\{0*7d\}|%7d|\\\}|&#0*125;|&#x0*7d;`
const ESCAPED_FLAG = new RegExp(`(?:(?:\\\\x43|\\\\u0043)OMS(?:${ESC_OPEN}|\\{)|COMS(?:${ESC_OPEN}))([A-Za-z0-9_]+)(?:${ESC_CLOSE})`, 'gi')

// Prefix-specific patterns carry no boundary: a token is caught wherever it appears (after `_`, `-`, `\n`).
// Only the generic `sk-` form needs a leading boundary, so it does not match inside longer identifiers.
export const SECRET_PATTERNS = [
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ['github-token', /gh[pousr]_[A-Za-z0-9]{36,}/g],
  ['github-pat', /github_pat_[A-Za-z0-9_]{50,}/g],
  ['aws-access-key', /AKIA[0-9A-Z]{16}/g],
  ['slack-token', /xox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['google-api-key', /AIza[0-9A-Za-z_-]{35}/g],
  ['anthropic-key', /sk-ant-[A-Za-z0-9_-]{20,}/g],
  ['openai-key', /sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{32,}|(?:(?<![A-Za-z0-9_-])|(?<=\\[nrtbfv]))sk-[A-Za-z0-9]{32,}/g],
]

const FORBIDDEN_BASENAMES = new Set(['ctf-digests.json', 'ctf-lab-key', 'labd-secret', 'answers.json'])
const KEY_FILE = /(\.(pem|key|p12|pfx|jks|keystore|ppk|kdbx)|^id_(rsa|ed25519|ecdsa|dsa).*)$/
const ENV_TEMPLATE = /^\.env\.(example|sample|template)$|\.d\.ts$/

// Secret token: at most 4 characters. Flag literal: shape and length only, never an inner character.
export const mask = (text) => `${text.slice(0, 4)}…`
export const maskFlag = (literal) => `COMS{…}(len ${literal.length})`

// A placeholder shows the shape of a flag (`COMS{...}`, `COMS{소문자_식별자}`); anything else is concrete.
export const isPlaceholder = (inner) => inner === '' || inner.includes('...') || inner.includes('…') || /[^\x00-\x7f]/.test(inner)

// Known-binary files are skipped; everything else is decoded (UTF-16 by BOM, otherwise UTF-8 with NUL bytes stripped).
export const isBinaryPath = (path) => BINARY_EXTENSIONS.test(path)
// UTF-32 (BOM FF FE 00 00 / 00 00 FE FF) is decoded by hand; the check runs before UTF-16LE, whose BOM is a prefix of it.
function utf32(buf, read) {
  const parts = []
  for (let i = 4; i + 4 <= buf.length; i += 4) {
    const cp = read.call(buf, i)
    // A surrogate (D800-DFFF) is not a Unicode scalar value in UTF-32: replace it like an out-of-range one.
    parts.push(cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff) ? String.fromCodePoint(cp) : '\ufffd')
  }
  return parts.join('')
}
export function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe && buf[2] === 0 && buf[3] === 0) return utf32(buf, Buffer.prototype.readUInt32LE)
  if (buf[0] === 0 && buf[1] === 0 && buf[2] === 0xfe && buf[3] === 0xff) return utf32(buf, Buffer.prototype.readUInt32BE)
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le')
  if (buf[0] === 0xfe && buf[1] === 0xff) return Buffer.from(buf.subarray(2, 2 + ((buf.length - 2) & ~1))).swap16().toString('utf16le')
  return buf.toString('utf8').replaceAll('\0', '')
}

// Every `COMS{...}` literal in a text, with its 1-based line. escaped: also the bundle's escaped-brace forms.
export function flagLiterals(text, { escaped = false } = {}) {
  const found = []
  text.split('\n').forEach((line, i) => {
    for (const re of escaped ? [FLAG_LITERAL, ESCAPED_FLAG] : [FLAG_LITERAL]) {
      for (const m of line.matchAll(re)) found.push({ line: i + 1, literal: m[0], placeholder: isPlaceholder(m[1]) })
    }
  })
  return found
}

export function forbiddenPathRule(path) {
  const lower = path.toLowerCase()
  const name = basename(lower)
  if (/(^|\/)secrets\//.test(lower)) return 'forbidden-path:secrets'
  if (FORBIDDEN_BASENAMES.has(name)) return `forbidden-path:${name}`
  if (name.endsWith('.ref.py')) return 'forbidden-path:ref.py'
  if (name.startsWith('.env') && !ENV_TEMPLATE.test(name)) return 'forbidden-path:.env'
  if (!lower.startsWith(PUZZLE_DATA_PREFIX) && KEY_FILE.test(name)) return 'forbidden-path:key-file'
  return null
}

function scanText(file, text, { allowFlags, escaped = true, privateKeys = true }) {
  const findings = []
  text.split('\n').forEach((line, i) => {
    for (const [rule, re] of SECRET_PATTERNS) {
      if (rule === 'private-key' && !privateKeys) continue
      for (const m of line.matchAll(re)) findings.push({ file, line: i + 1, rule, match: mask(m[0]) })
    }
  })
  for (const { line, literal, placeholder } of flagLiterals(text, { escaped })) {
    if (placeholder || (allowFlags && ALLOWED_FLAG_LITERALS.has(literal))) continue
    findings.push({ file, line, rule: 'concrete-flag', match: maskFlag(literal) })
  }
  return findings
}

// files: [{ path, content: Buffer }]
export function scanRepo(files) {
  const findings = []
  for (const { path, content } of files) {
    const rule = forbiddenPathRule(path)
    if (rule) findings.push({ file: path, line: 0, rule, match: mask(basename(path)) })
    if (isBinaryPath(path) || !content.length) continue
    findings.push(...scanText(path, decodeText(content), { allowFlags: true, privateKeys: !path.toLowerCase().startsWith(PUZZLE_DATA_PREFIX) }))
  }
  return findings
}

// Regular files only: symlinks are skipped, so cycles and dangling links cannot crash the walk.
export const bundleFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isSymbolicLink() ? [] : e.isDirectory() ? bundleFiles(join(dir, e.name)) : e.isFile() ? [join(dir, e.name)] : []))

// The shipped bundle may hold placeholders only: the allowlist does not apply. Forbidden file names fail too.
export function scanBundle(dir) {
  const root = resolve(dir)
  const findings = []
  for (const file of bundleFiles(root)) {
    const path = relative(root, file).split(sep).join('/')
    const rule = forbiddenPathRule(path)
    if (rule) findings.push({ file, line: 0, rule, match: mask(basename(file)) })
    if (isBinaryPath(file)) continue
    findings.push(...scanText(file, decodeText(readFileSync(file)), { allowFlags: false }))
  }
  return findings
}

// Every tracked path is returned, symlinks and broken links included, so the path rule sees them.
// Content is read for regular files only (lstat, never following links).
export function trackedFiles(cwd = repoRoot) {
  return execFileSync('git', ['ls-files', '-z'], { cwd, maxBuffer: 1 << 28 })
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .map((path) => {
      let content = Buffer.alloc(0)
      try {
        if (lstatSync(join(cwd, path)).isFile()) content = readFileSync(join(cwd, path))
      } catch {
        // deleted in the working tree: the path rule still runs
      }
      return { path, content }
    })
}

// Server admin check: does any public flag-shaped literal hash to a real answer digest?
// digests: { id: hex }. Returns matches with the id and a masked literal; digests are never returned.
export function matchDigests(digests, files) {
  const literals = new Set()
  for (const { path, content } of files) {
    if (isBinaryPath(path ?? '')) continue
    for (const { literal } of flagLiterals(decodeText(content))) literals.add(literal)
  }
  const matches = []
  for (const [id, digest] of Object.entries(digests)) {
    for (const literal of literals) {
      if (createHash('sha256').update(`${id}\n${literal}`).digest('hex') === digest.toLowerCase()) matches.push({ id, match: maskFlag(literal) })
    }
  }
  return { ids: Object.keys(digests).length, literals: literals.size, matches }
}

function report(findings, what) {
  for (const f of findings) console.error(`${f.file}:${f.line}: ${f.rule}: ${f.match}`)
  if (findings.length) {
    console.error(`leak-guard ${what}: ${findings.length} finding(s)`)
    return 1
  }
  console.log(`leak-guard ${what}: 0 findings`)
  return 0
}

// The CLI takes no paths: `bundle` always scans this checkout's dist/, and `digests` reads the JSON from stdin,
// so no command-line value ever names a file to read.
function main([mode]) {
  if (mode === 'repo') return report(scanRepo(trackedFiles()), 'repo')
  if (mode === 'bundle') {
    const dir = join(repoRoot, 'dist')
    if (!existsSync(dir)) {
      console.error('leak-guard bundle: dist/ is missing, build first')
      return 1
    }
    return report(scanBundle(dir), 'bundle')
  }
  if (mode === 'digests') {
    let digests
    try {
      digests = JSON.parse(readFileSync(0, 'utf8'))
    } catch {
      console.error('leak-guard digests: cannot read the file or it is not valid JSON')
      return 1
    }
    const values = digests && typeof digests === 'object' && !Array.isArray(digests) ? Object.values(digests) : []
    if (!values.length || !values.every((v) => typeof v === 'string' && /^[0-9a-f]+$/i.test(v))) {
      console.error('leak-guard digests: expected a non-empty JSON object of id -> hex digest')
      return 1
    }
    const { ids, literals, matches } = matchDigests(digests, trackedFiles())
    for (const m of matches) console.error(`${m.id}: public text equals the real answer: ${m.match}`)
    console.log(`ids ${ids}, literals ${literals}, matches ${matches.length}`)
    return matches.length ? 1 : 0
  }
  console.error('usage: leak-guard.mjs repo | bundle | digests < ctf-digests.json')
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
