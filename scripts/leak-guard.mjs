#!/usr/bin/env node
// Keeps flags, answer digests and keys out of the public repository and the shipped bundle.
// See docs/server-only-answers.md.
//
//   node scripts/leak-guard.mjs repo            tracked files (git ls-files)
//   node scripts/leak-guard.mjs bundle [dir]    built files in dist/ (default ./dist)
//   node scripts/leak-guard.mjs digests <file>  server admin: no public flag-shaped text equals a real answer
//
// Findings are masked (first 6 characters + an ellipsis) so CI logs never carry a whole secret.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ALLOWED_FLAG_LITERALS } from './leak-guard-allow.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// Downloadable puzzle data: binary, holds COMS{ and PEM files on purpose.
const PUZZLE_DATA_PREFIX = 'backend/src/main/resources/ctf/files/'
const BUNDLE_EXTENSIONS = /\.(js|mjs|css|html|json|txt|webmanifest|svg|xml)$/

const FLAG_LITERAL = /COMS\{([^}\s<>"'`]*)\}/g

export const SECRET_PATTERNS = [
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['github-token', /gh[pousr]_[A-Za-z0-9]{36,}/],
  ['github-pat', /github_pat_[A-Za-z0-9_]{50,}/],
  ['aws-access-key', /AKIA[0-9A-Z]{16}/],
  ['slack-token', /xox[abprs]-[A-Za-z0-9-]{10,}/],
  ['google-api-key', /AIza[0-9A-Za-z_-]{35}/],
  ['anthropic-key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['openai-key', /sk-(?:proj-)?[A-Za-z0-9]{32,}/],
]

const FORBIDDEN_BASENAMES = new Set(['ctf-digests.json', 'ctf-lab-key', 'labd-secret', 'answers.json'])
const KEY_FILE = /(\.(pem|key|p12|pfx|jks|keystore)|^id_rsa.*|^id_ed25519.*)$/

export const mask = (text) => `${text.slice(0, 6)}…`

// A placeholder shows the shape of a flag (`COMS{...}`, `COMS{소문자_식별자}`); anything else is concrete.
export const isPlaceholder = (inner) => inner === '' || inner.includes('...') || inner.includes('…') || /[^\x00-\x7f]/.test(inner)

// Every `COMS{...}` literal in a text, with its 1-based line.
export function flagLiterals(text) {
  const found = []
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(FLAG_LITERAL)) found.push({ line: i + 1, literal: m[0], placeholder: isPlaceholder(m[1]) })
  })
  return found
}

export function forbiddenPathRule(path) {
  const name = basename(path)
  if (path.startsWith(PUZZLE_DATA_PREFIX)) return null
  if (path.startsWith('secrets/')) return 'forbidden-path:secrets'
  if (FORBIDDEN_BASENAMES.has(name)) return `forbidden-path:${name}`
  if (name.endsWith('.ref.py')) return 'forbidden-path:ref.py'
  if (name.startsWith('.env') && name !== '.env.example') return 'forbidden-path:.env'
  if (KEY_FILE.test(name)) return 'forbidden-path:key-file'
  return null
}

const isBinary = (buf) => buf.subarray(0, 8192).includes(0)

function scanText(file, text, { allowFlags }) {
  const findings = []
  text.split('\n').forEach((line, i) => {
    for (const [rule, re] of SECRET_PATTERNS) {
      const m = line.match(re)
      if (m) findings.push({ file, line: i + 1, rule, match: mask(m[0]) })
    }
  })
  for (const { line, literal, placeholder } of flagLiterals(text)) {
    if (placeholder || (allowFlags && ALLOWED_FLAG_LITERALS.has(literal))) continue
    findings.push({ file, line, rule: 'concrete-flag', match: mask(literal) })
  }
  return findings
}

// files: [{ path, content: Buffer }]
export function scanRepo(files) {
  const findings = []
  for (const { path, content } of files) {
    const rule = forbiddenPathRule(path)
    if (rule) findings.push({ file: path, line: 0, rule, match: mask(basename(path)) })
    if (path.startsWith(PUZZLE_DATA_PREFIX) || isBinary(content)) continue
    findings.push(...scanText(path, content.toString('utf8'), { allowFlags: true }))
  }
  return findings
}

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })

// The shipped bundle may hold placeholders only: the allowlist does not apply.
export function scanBundle(dir) {
  const findings = []
  for (const file of walk(dir).filter((p) => BUNDLE_EXTENSIONS.test(p))) {
    const content = readFileSync(file)
    if (isBinary(content)) continue
    findings.push(...scanText(file, content.toString('utf8'), { allowFlags: false }))
  }
  return findings
}

export function trackedFiles(cwd = repoRoot) {
  return execFileSync('git', ['ls-files', '-z'], { cwd, maxBuffer: 1 << 28 })
    .toString('utf8')
    .split('\0')
    .filter((p) => p && existsSync(join(cwd, p)) && statSync(join(cwd, p)).isFile())
    .map((path) => ({ path, content: readFileSync(join(cwd, path)) }))
}

// Server admin check: does any public flag-shaped literal hash to a real answer digest?
// digests: { id: hex }. Returns matches with the id and a masked literal; digests are never returned.
export function matchDigests(digests, files) {
  const literals = new Set()
  for (const { content } of files) {
    if (isBinary(content)) continue
    for (const { literal } of flagLiterals(content.toString('utf8'))) literals.add(literal)
  }
  const matches = []
  for (const [id, digest] of Object.entries(digests)) {
    for (const literal of literals) {
      if (createHash('sha256').update(`${id}\n${literal}`).digest('hex') === digest) matches.push({ id, match: mask(literal) })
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
    if (!existsSync(dir)) {
      console.error(`leak-guard bundle: ${dir} is missing, build first`)
      return 1
    }
    return report(scanBundle(dir), 'bundle')
  }
  if (mode === 'digests' && arg) {
    const { ids, literals, matches } = matchDigests(JSON.parse(readFileSync(arg, 'utf8')), trackedFiles())
    for (const m of matches) console.error(`${m.id}: public text equals the real answer: ${m.match}`)
    console.log(`ids ${ids}, literals ${literals}, matches ${matches.length}`)
    return matches.length ? 1 : 0
  }
  console.error('usage: leak-guard.mjs repo | bundle [dir] | digests <file>')
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)))
