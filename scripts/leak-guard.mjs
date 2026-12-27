#!/usr/bin/env node
// Keeps flags, answer digests and keys out of the public repository and the shipped bundle.
// See docs/server-only-answers.md.
//
//   node scripts/leak-guard.mjs repo            tracked files (git ls-files)
//   node scripts/leak-guard.mjs content         the members-only material placed by scripts/private-content.sh
//   node scripts/leak-guard.mjs bundle [dir]    built files in dist/ (default ./dist)
//   node scripts/leak-guard.mjs digests <file>  server admin: no public flag-shaped text equals a real answer
//   node scripts/leak-guard.mjs new [base] [tip...]  every file in the commits of tip (default HEAD) that base does not have
//                                               (default: no branch of origin, or of the remote LEAK_GUARD_REMOTE names, has); also refuses photos, documents, other binaries and personal data
//   node scripts/leak-guard.mjs staged          the same rules for what `git commit` is about to record
//
// Findings are masked (flag literals: shape and length only; tokens: 4 characters + an ellipsis; personal data: 1 character
// and the length) so CI logs never carry a whole secret.

import { execFileSync, spawnSync } from 'node:child_process'
import { isUtf8 } from 'node:buffer'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ALLOWED_FLAG_LITERALS, ALLOWED_PERSONAL_DATA } from './leak-guard-allow.mjs'

// Scope: this guard catches accidental commits, not a determined author. Deliberate obfuscation
// (string concatenation such as "COMS{"+"x"+"}", base64 or hex encoding) is out of scope.

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// Downloadable puzzle data: holds intended PEM blocks, so only the private-key-block and key-file rules skip it.
const PUZZLE_DATA_PREFIX = 'backend/src/main/resources/ctf/files/'
// Members-only material: it lives in the private repository kw-coms/coms-content and is git-ignored here (docs/private-content.md).
const MEMBERS_ONLY_FOLDERS = ['backend/src/main/resources/study-lessons', 'backend/src/main/resources/ctf', 'runner/algorithms']
export const isMembersOnly = (path) => MEMBERS_ONLY_FOLDERS.some((folder) => path.toLowerCase().startsWith(`${folder}/`))
export const membersOnlyFindings = (files) => files.filter(({ path }) => isMembersOnly(path)).map(({ path }) => ({ file: path, line: 0, rule: 'members-only', match: '(members only)' }))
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

// ---- Modes `new` and `staged`: content that is not public yet. A push to this public repository publishes every commit
// in it, so these rules run before the push (.githooks) and again on the pull request. CONTRIBUTING.md explains them to members.

const PRIVATE_FILE = /\.(jpe?g|jfif|png|webp|gif|avif|hei[cf]|bmp|tiff?|mp4|mov|m4v|webm|avi|mp3|m4a|wav|pdf|docx?|rtf|pptx?|hwpx?|xlsx?|csv|tsv|key|pages|numbers|zip|7z|rar)$/i
// The only files the guard lets in without reading them as text: each place with the file types it needs. Reviewed list, keep it narrow.
const ALLOWED_FILES = [
  /^backend\/gradle\/wrapper\/gradle-wrapper\.jar$/,
  /^backend\/src\/test\/resources\/ctf\/files\/web-(other|sample)-record\/(other|sample)\.bin$/,
  /^docs\/images\/[^/]+\.png$/,
  /^lab\/public\/blockly-media\/[^/]+\.(cur|gif)$/,
  /^lab\/public\/parts\/[^/]+\.webp$/,
  // Three reviewed interactive faces of the same mark, eight opening frames per face.
  /^public\/cms\/open\/[0-2]-0[1-8]\.webp$/,
  // Reviewed renders of the COM’s mark: cube frames 000–047 and three plates 00–18.
  /^public\/cms\/(?:0(?:[0-3]\d|4[0-7])|[0-2]-(?:0\d|1[0-8]))\.webp$/,
  /^public\/(apple-touch-icon|coms-logo|icon-[^/]+)\.png$/,
  /^public\/(og-[^/]+|site-layout-lab)\.(jpg|png)$/,
  /^public\/study-media\/[^/]+\/[^/]+\.webp$/,
  /^src\/assets\/(circuit-lab-led-example\.jpg|hero\.png)$/,
  /^src\/assets\/fonts\/[^/]+\.woff2$/,
  /^src\/assets\/rewards\/[^/]+\/[^/]+\.webp$/,
  /^tests\/e2e\/[^/]+-snapshots\/[^/]+\.png$/,
  /^tests\/fixtures\/study-playground-blocks\.tsv$/,
]
// Anything else must be readable text: a name the text rules skip, a NUL byte or bytes that are not UTF-8 mean it is not.
const isUnread = (path, content) => isBinaryPath(path) || content.includes(0) || !isUtf8(content)

// Exif that only describes the picture itself (orientation, resolution, colour space, pixel size, format versions, the
// "Screenshot" comment) passes: macOS writes it into every exported icon and screenshot. Any other tag (camera, GPS,
// owner, date) or an unreadable block is refused.
const HARMLESS_EXIF_TAGS = new Set([0x112, 0x11a, 0x11b, 0x128, 0x213, 0x9000, 0x9101, 0x9286, 0xa000, 0xa001, 0xa002, 0xa003, 0xa406])
const EXIF_START = /Exif\0\0|(?:eXIf|EXIF[^]{4})(?=II\*\0|MM\0\*)/g
// The last one is a PNG's compressed XMP block: what it says cannot be read here.
const OTHER_PHOTO_METADATA = /exif:GPS|tiff:M(?:ake|odel)|Raw profile type (?:exif|APP1)|iTXtXML:com\.adobe\.xmp\0\x01/
export function hasPhotoMetadata(image) {
  const text = image.toString('latin1')
  if (OTHER_PHOTO_METADATA.test(text)) return true
  for (const m of text.matchAll(EXIF_START)) {
    const tiff = image.subarray(m.index + m[0].length)
    const little = tiff[0] === 0x49
    if (!/^(II\*\0|MM\0\*)/.test(tiff.toString('latin1', 0, 4))) return true
    const u16 = (at) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at))
    const u32 = (at) => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at))
    // 0x8769 points to the second tag table.
    const tags = (table) => Array.from({ length: u16(table) }, (_, i) => table + 2 + i * 12).flatMap((at) => (u16(at) === 0x8769 ? tags(u32(at + 8)) : [u16(at)]))
    try {
      if (tags(u32(4)).some((tag) => !HARMLESS_EXIF_TAGS.has(tag))) return true
    } catch {
      return true
    }
  }
  return false
}

const sameDigit = (digits) => /^(\d)\1+$/.test(digits)
const countingRun = (digits) => '0123456789'.includes(digits) || '9876543210'.includes(digits)
// The made-up student numbers this repository's tests use: an impossible admission year (2099...), a department block of
// 0xx, 123 or 99x, four zeros in a row, or one digit repeated.
const madeUpStudentNumber = (year, rest) => year < 1960 || year > 2039 || /^(?:0|123|99)|0000/.test(rest) || sameDigit(rest)
// 2026121514: a date with an hour or a counter. Only for a bare number, never for the name in an address.
const recentDate = (year, rest) => year >= 2025 && /^1[0-2](?:0[1-9]|[12]\d|3[01])/.test(rest)
// [kind, pattern, is it obviously made up?]. Neighbouring letters or digits (hex dumps, hashes, long numbers) and decimals never match.
const PERSONAL_DATA = [
  // No Korean mobile number has a middle block that starts with 0 or 1. The pattern says so, not the check, so a false start cannot swallow a real number.
  ['phone', /(?<![0-9A-Za-z]|\d\.)(?:\+82[-. ]?0?|0)1[016789][-. )\u2013]{0,3}([2-9]\d{2,3})[-. \u2013]{0,3}(\d{4})(?![0-9A-Za-z]|\.\d)/g, ([, middle, last]) => (sameDigit(middle) && sameDigit(last)) || countingRun(middle + last)],
  // Admission year, 3-digit department, 3-digit serial.
  ['student-number', /(?<![0-9A-Za-z]|\d\.)((?:19|20)\d\d)(\d{6})(?![0-9A-Za-z]|\.\d)/g, ([, year, rest]) => madeUpStudentNumber(year, rest) || recentDate(year, rest)],
  // Any address, except at the names reserved for examples, at the site's own host, at GitHub (git@, noreply) and icon@2x.png.
  ['email', /(?<![\w.%+-])([\w.%+-]{1,64})@(?!(?:[\w-]+\.)*(?:example(?:\.(?:com|net|org))?|invalid|test|localhost|coms\.kw\.ac\.kr|github\.com)(?![\w-]|\.\w)|\d+x\.(?:png|jpe?g|webp|avif|gif|svg)(?![\w-]))(?:[\w-]+\.)+[a-z]{2,}(?![\w-])/gi, ([, local]) =>
    /^(?:example|sample|test|tester|user|your|you|name|id|email|mail|member|student|sponsor|admin|abc|foo|bar)[\d._-]*$/i.test(local) || (/^\d{10}$/.test(local) && madeUpStudentNumber(local.slice(0, 4), local.slice(4)))],
]
const maskPersonal = (value) => `${value[0]}…(len ${value.length})`

function personalData(text) {
  return text.split('\n').flatMap((line, i) =>
    PERSONAL_DATA.flatMap(([kind, re, madeUp]) =>
      [...line.matchAll(re)].filter((m) => !madeUp(m) && !ALLOWED_PERSONAL_DATA.has(m[0])).map((m) => ({ line: i + 1, kind, value: m[0] })),
    ),
  )
}

const git = (cwd, args, input) => execFileSync('git', args, { cwd, input, maxBuffer: 1 << 30 })
const lines = (out) => out.toString('utf8').split('\n').filter(Boolean)

function readBlobs(cwd, entries) {
  const out = git(cwd, ['cat-file', '--batch'], entries.map(({ sha }) => `${sha}\n`).join(''))
  let at = 0
  return entries.map(({ path }) => {
    const start = out.indexOf(10, at) + 1
    const size = Number(out.toString('latin1', at, start).split(' ')[2])
    if (!(size >= 0)) throw new Error(`leak-guard: git cannot read ${path}`)
    at = start + size + 1
    return { path, content: out.subarray(start, start + size) }
  })
}

// Every file version the push would publish, so one that was added and deleted again is still listed.
// known: public commits, the ones the new commits start from and base itself.
export function newFiles({ cwd = repoRoot, base = '', tips = ['HEAD'], remote = process.env.LEAK_GUARD_REMOTE } = {}) {
  const range = [...tips, '--not', ...(base ? [base] : ['--remotes=origin', ...(remote ? [`--remotes=${remote}`] : [])])]
  const fresh = new Map(lines(git(cwd, ['rev-list', '--objects', '--filter=object:type=blob', '--filter-provided-objects', ...range])).map((line) => [line.split(' ', 1)[0], line.slice(line.indexOf(' ') + 1)]))
  // rev-list names each content once. The log names every path it was committed under, and the rules depend on the path.
  const raw = git(cwd, ['log', '--format=', '--root', '--raw', '--no-abbrev', '--no-renames', '--diff-merges=separate', '--diff-filter=d', '-z', ...range]).toString('utf8').split('\0')
  const entries = new Map()
  for (let i = 0; i < raw.length; i++) {
    const sha = /^\s*:\d{6} \d{6} [0-9a-f]+ ([0-9a-f]+) [A-Z]/.exec(raw[i])?.[1]
    if (!sha) continue
    const path = raw[++i]
    if (fresh.has(sha)) entries.set(`${sha} ${path}`, { sha, path })
  }
  const named = new Set([...entries.values()].map(({ sha }) => sha))
  // What is left hangs on a tag, outside every commit.
  for (const [sha, path] of fresh) if (!named.has(sha)) entries.set(sha, { sha, path })
  const known = lines(git(cwd, ['rev-list', '--boundary', ...range])).filter((line) => line.startsWith('-')).map((line) => line.slice(1))
  return { files: readBlobs(cwd, [...entries.values()]), known: base ? [...known, base] : known }
}

// Staged content comes from the index, not from the working tree. During a merge the other side counts as known too.
export function stagedFiles(cwd = repoRoot) {
  const known = ['HEAD', 'MERGE_HEAD'].filter((ref) => spawnSync('git', ['rev-parse', '-q', '--verify', `${ref}^{commit}`], { cwd }).status === 0)
  const kept = new Set(known.flatMap((ref) => lines(git(cwd, ['ls-tree', '-r', ref])).map((line) => line.split(/\s/, 3)[2])))
  const raw = git(cwd, ['diff', '--cached', '--raw', '--no-abbrev', '--no-renames', '--diff-filter=d', '-z']).toString('utf8').split('\0')
  const entries = []
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const [, mode, , sha] = raw[i].split(' ')
    if (mode !== '160000' && !kept.has(sha)) entries.push({ sha, path: raw[i + 1] })
  }
  return { files: readBlobs(cwd, entries), known }
}

// The repo rules, plus the rules for content that is not public yet.
export function scanNew({ files: all, known }, cwd = repoRoot) {
  const files = all.filter(({ path }) => !isMembersOnly(path))
  const findings = [...membersOnlyFindings(all), ...scanRepo(files)]
  const personal = []
  for (const { path, content } of files) {
    if (PRIVATE_FILE.test(path) || isUnread(path, content)) {
      const match = (PRIVATE_FILE.exec(path) ?? BINARY_EXTENSIONS.exec(path))?.[0] ?? '(binary)'
      if (!ALLOWED_FILES.some((re) => re.test(path))) findings.push({ file: path, line: 0, rule: 'private-file', match })
      else if (hasPhotoMetadata(content)) findings.push({ file: path, line: 0, rule: 'photo-metadata', match })
    }
    personal.push(...personalData(path).map((p) => ({ ...p, file: path, line: 0 })))
    // Test code needs many student numbers, and the club does not mind one on its own. Data files (JSON, SQL, text) are still checked: a roster could be one.
    const inTests = /(?:^|\/)tests?\/.*\.(?:[cm]?js|tsx?|java)$/.test(path)
    if (!isBinaryPath(path)) personal.push(...personalData(decodeText(content)).filter((p) => !(inTests && p.kind === 'student-number')).map((p) => ({ ...p, file: path })))
  }
  let publicLines = ''
  if (personal.length && known.length) {
    const grep = spawnSync('git', ['grep', '--no-color', '-I', '-h', '-F', '-f', '-', ...known], { cwd, input: [...new Set(personal.map((p) => p.value))].join('\n'), encoding: 'utf8', maxBuffer: 1 << 30 })
    if (grep.status !== 0 && grep.status !== 1) throw new Error(`leak-guard: git grep failed: ${grep.stderr}`)
    publicLines = grep.stdout
  }
  // Compared as whole values: bar@… is new even when foo.bar@… is public.
  const publicValues = new Set(personalData(publicLines).map((p) => p.value))
  const reported = personal.filter((p) => !publicValues.has(p.value))
  findings.push(...reported.map(({ file, line, kind, value }) => ({ file, line, rule: `personal-data:${kind}`, match: maskPersonal(value) })))
  // A file name can hold such a value itself. The log is public, so anything there that looks like a number or an address is masked, public already or not.
  return findings.map((f) => ({ ...f, file: f.file.replace(/[\w.%+-]+@[\w.-]+|\d[\d ().\u2013-]{6,}\d/g, maskPersonal) }))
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

// The members-only material as it lies in this checkout. Not public, but no real answer or key belongs in it either.
// A missing folder is an error: a check of nothing must not look like a clean one.
export const contentFiles = (root = repoRoot) =>
  MEMBERS_ONLY_FOLDERS.flatMap((folder) => {
    const files = existsSync(join(root, folder)) ? bundleFiles(join(root, folder)) : []
    if (!files.length) throw new Error(`leak-guard: ${folder} is not here, run scripts/private-content.sh first`)
    return files.map((file) => ({ path: relative(root, file).split(sep).join('/'), content: readFileSync(file) }))
  })

// Flags and keys, and personal data too: every member of the organization can read the private repository.
export const scanContent = (files) => [
  ...scanRepo(files),
  ...files.filter(({ path }) => !isBinaryPath(path)).flatMap(({ path, content }) =>
    personalData(decodeText(content)).map(({ line, kind, value }) => ({ file: path, line, rule: `personal-data:${kind}`, match: maskPersonal(value) }))),
]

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

// What the author should do instead, in the members' language.
const HINTS = {
  'members-only': '스터디 자료와 CTF 문제는 비공개 저장소(kw-coms/coms-content)에 있습니다. 여기 커밋하지 말고 `scripts/private-content.sh save "바꾼 내용"`으로 저장해 주세요. 안내: docs/private-content.md',
  'private-file': '사진, 영상, 문서, 압축·데이터 파일은 저장소에 커밋하지 않습니다. 사이트의 활동 기록, 사진첩, 자료실, 스터디 모임에 올려 주세요.',
  'photo-metadata': '사진에 촬영 기기나 위치 같은 정보(Exif)가 남아 있습니다. 정보를 지운 파일로 바꿔 주세요.',
  'personal-data': '전화번호, 학번, 개인 이메일로 보입니다. 예시가 필요하면 010-0000-0000, 2099000001, name@example.com처럼 지어낸 값을 써 주세요.',
}

function report(findings, what) {
  for (const f of findings) console.error(`${f.file}:${f.line}: ${f.rule}: ${f.match}`)
  if (findings.length) {
    console.error(`leak-guard ${what}: ${findings.length} finding(s)`)
    for (const rule of new Set(findings.map((f) => f.rule.split(':')[0]))) if (HINTS[rule]) console.error(`- ${HINTS[rule]}`)
    if (what === 'new') console.error('- 파일을 지우는 커밋을 더해도 기록에 남습니다. 문제가 든 커밋 자체를 고쳐 주세요. 이미 push했다면 바로 운영진에게 알려 주세요.')
    if (what === 'new' || what === 'staged') console.error('- 자세한 안내: CONTRIBUTING.md의 "올리면 안 되는 자료"')
    return 1
  }
  console.log(`leak-guard ${what}: 0 findings`)
  return 0
}

// The CLI takes no paths: `bundle` always scans this checkout's dist/, `digests` reads the JSON from stdin, and `new`
// takes git revisions, so no command-line value ever names a file to read.
function main([mode, base, ...tips]) {
  if (mode === 'repo') {
    const files = trackedFiles()
    return report([...membersOnlyFindings(files), ...scanRepo(files)], 'repo')
  }
  if (mode === 'content') return report(scanContent(contentFiles()), 'content')
  if (mode === 'new') return report(scanNew(newFiles({ base, tips: tips.length ? tips : ['HEAD'] })), 'new')
  if (mode === 'staged') return report(scanNew(stagedFiles()), 'staged')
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
    const { ids, literals, matches } = matchDigests(digests, [...trackedFiles(), ...contentFiles()])
    for (const m of matches) console.error(`${m.id}: public text equals the real answer: ${m.match}`)
    console.log(`ids ${ids}, literals ${literals}, matches ${matches.length}`)
    return matches.length ? 1 : 0
  }
  console.error('usage: leak-guard.mjs repo | content | bundle | new [base] [tip...] | staged | digests < ctf-digests.json')
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
