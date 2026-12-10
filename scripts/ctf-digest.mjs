#!/usr/bin/env node
// Usage: node scripts/ctf-digest.mjs <challenge-id>
// Reads the flag from stdin (typed with no echo in a terminal, or piped) and prints the line to add to the
// server-only ctf-digests.json (docs/server-only-answers.md). The flag is never printed. The digest is
// SHA-256 of id + "\n" + flag, the same as CtfService.digest.
import { createHash } from 'node:crypto'

const id = process.argv[2]
if (!id || !/^[a-z][a-z0-9-]{2,79}$/.test(id)) { console.error('Usage: node scripts/ctf-digest.mjs <challenge-id>   (flag on stdin)'); process.exit(2) }

async function readFlag() {
  if (!process.stdin.isTTY) { let text = ''; for await (const chunk of process.stdin) text += chunk; return text }
  process.stderr.write('Flag (not shown): ')
  process.stdin.setRawMode(true); process.stdin.setEncoding('utf8'); process.stdin.resume()
  return await new Promise((resolve) => {
    let text = ''
    process.stdin.on('data', (data) => {
      for (const char of data) {
        if (char === '\r' || char === '\n' || char === '\u0004') { process.stdin.setRawMode(false); process.stdin.pause(); process.stderr.write('\n'); return resolve(text) }
        if (char === '\u0003') process.exit(130)
        if (char === '\u007f') text = text.slice(0, -1); else text += char
      }
    })
  })
}

const flag = (await readFlag()).trim()
if (!flag) { console.error('Empty flag'); process.exit(1) }
console.log(`  "${id}": "${createHash('sha256').update(`${id}\n${flag}`).digest('hex')}"`)
