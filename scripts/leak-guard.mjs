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
// Bundle only: COMS + an escaped `{` (\x7b, {, &#123;, &#x7b;) + inner + `}` or an escaped `}`.
const ESCAPED_FLAG = /COMS(?:\\x7b|\\u007b|&#0*123;|&#x0*7b;)([A-Za-z0-9_]+)(?:\}|\\x7d|\\u007d|&#0*125;|&#x0*7d;)/gi

export const SECRET_PATTERNS = [
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ['github-token', /(?<![A-Za-z0-9_-])gh[pousr]_[A-Za-z0-9]{36,}(?![A-Za-z0-9_-])/g],
  ['github-pat', /(?<![A-Za-z0-9_-])github_pat_[A-Za-z0-9_]{50,}(?![A-Za-z0-9_-])/g],
  ['aws-access-key', /(?<![A-Za-z0-9_-])AKIA[0-9A-Z]{16}(?![A-Za-z0-9_-])/g],
  ['slack-token', /(?<![A-Za-z0-9_-])xox[abprs]-[A-Za-z0-9-]{10,}(?![A-Za-z0-9_-])/g],
  ['google-api-key', /(?<![A-Za-z0-9_-])AIza[0-9A-Za-z_-]{35}(?![A-Za-z0-9_-])/g],
  ['anthropic-key', /(?<![A-Za-z0-9_-])sk-ant-[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g],
  ['openai-key', /(?<![A-Za-z0-9_-])sk-(?:(?:proj|svcacct|admin)-[A-Za-z0-9_-]{32,}|[A-Za-z0-9]{32,})(?![A-Za-z0-9_-])/g],
]

const FORBIDDEN_BASENAMES = new Set(['ctf-digests.json', 'ctf-lab-key', 'labd-secret', 'answers.json'])
const KEY_FILE = /(\.(pem|key|p12|pfx|jks|keystore)|^id_rsa.*|^id_ed25519.*)$/
const ENV_TEMPLATE = /^\.env\.(example|sample|template)$|\.d\.ts$/

// Secret token: at most 4 characters. Flag literal: shape and length only, never an inner character.
export const mask = (text) => `${text.slice(0, 4)}…`
export const maskFlag = (literal) => `COMS{…}(len ${literal.length})`

// A placeholder shows the shape of a flag (`COMS{...}`, `COMS{소문자_식별자}`); anything else is concrete.
export const isPlaceholder = (inner) => inner === '' || inner.includes('...') || inner.includes('…') || /[^\x00-\x7f]/.test(inner)

// Known-binary files are skipped; everything else is decoded (UTF-16 by BOM, otherwise UTF-8 with NUL bytes stripped).
export const isBinaryPath = (path) => BINARY_EXTENSIONS.test(path)
export function decodeText(buf) {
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

function scanText(file, text, { allowFlags, escaped = false, privateKeys = true }) {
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
    findings.push(...scanText(file, decodeText(readFileSync(file)), { allowFlags: false, escaped: true }))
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

function main([mode, arg]) {
  if (mode === 'repo') return report(scanRepo(trackedFiles()), 'repo')
  if (mode === 'bundle') {
    const dir = resolve(arg ?? join(repoRoot, 'dist'))
    if (dir !== repoRoot && !dir.startsWith(repoRoot + sep)) {
      console.error('leak-guard bundle: the directory must be inside the repository')
      return 1
    }
    if (!existsSync(dir)) {
      console.error(`leak-guard bundle: ${dir} is missing, build first`)
      return 1
    }
    return report(scanBundle(dir), 'bundle')
  }
  if (mode === 'digests' && arg) {
    let digests
    try {
      // codeql[js/path-injection] local CLI: the operator passes the server's COMS_ANSWERS_DIR file on purpose
      digests = JSON.parse(readFileSync(resolve(arg), 'utf8'))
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
  console.error('usage: leak-guard.mjs repo | bundle [dir] | digests <file>')
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
