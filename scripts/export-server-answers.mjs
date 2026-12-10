#!/usr/bin/env node
// Usage: node scripts/export-server-answers.mjs <output-dir> [git-ref=origin/main]
// One-time move of the answer material that used to be committed to the server-only directory (docs/server-only-answers.md).
// Reads the files out of <git-ref> with `git show`, so it works after the commits that removed them. Writes
// ctf-digests.json, answers.json and case-gens-ref/ (files 0600, directories 0700) and prints counts only.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, chmodSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

const [outArg, ref = 'origin/main'] = process.argv.slice(2)
if (!outArg) { console.error('Usage: node scripts/export-server-answers.mjs <output-dir> [git-ref=origin/main]'); process.exit(2) }
const out = resolve(outArg)
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
const tree = (path) => git('ls-tree', '-r', '--name-only', ref, '--', path).split('\n').filter(Boolean)
const write = (file, text) => { writeFileSync(file, text, { mode: 0o600 }); chmodSync(file, 0o600) }
const directory = (path) => { mkdirSync(path, { recursive: true, mode: 0o700 }); chmodSync(path, 0o700) }

// Collect everything first: a ref without the material (e.g. origin/main after the removal was merged) writes nothing.
const digests = {}
for (const file of tree('backend/src/main/resources/ctf/').filter((name) => name.endsWith('.json'))) {
  const items = JSON.parse(git('show', `${ref}:${file}`))
  for (const item of Array.isArray(items) ? items : []) if (item.answerDigest) digests[item.id] = item.answerDigest
}
let answers = null
try { answers = execFileSync('git', ['show', `${ref}:runner/answers.json`], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }) } catch { /* not in this ref */ }
const refs = tree('runner/case-gens/').filter((name) => /\.ref\.[^/]+$/.test(name))
if (!Object.keys(digests).length || answers === null || !refs.length) {
  console.error(`Nothing exported: ${ref} has ${Object.keys(digests).length} digests, ${answers === null ? 'no' : 'an'} answers.json, ${refs.length} reference solutions. ` +
    'Give a commit from before the removal (after the merge: the first parent of the merge commit, e.g. <merge>^1).')
  process.exit(1)
}

directory(out)
write(join(out, 'ctf-digests.json'), `${JSON.stringify(digests, null, 1)}\n`)
write(join(out, 'answers.json'), answers)
directory(join(out, 'case-gens-ref'))
for (const file of refs) write(join(out, 'case-gens-ref', basename(file)), git('show', `${ref}:${file}`))

console.log(`ctf-digests: ${Object.keys(digests).length}, answers: ${Object.keys(JSON.parse(answers).answers).length}, reference solutions: ${refs.length}`)
