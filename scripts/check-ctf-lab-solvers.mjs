#!/usr/bin/env node
// Runs each web lab's private solver (secrets/answers/ctf-lab-solvers/<labId>.mjs, never in git) against the real image
// under labd's flags with a random fake flag. A solver talks to /run/lab/lab.sock and prints "solved" when the answer
// held EXPECT_FLAG (the fake flag), else "not solved"; it never prints a flag. Not part of CI: the solvers live on the
// maintainer's machine. Exit code 1 when a present solver does not say solved; missing solvers are reported and skipped.
// Usage: node scripts/check-ctf-lab-solvers.mjs [labId ...]
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { LABS, buildImage, root, runInLabNetwork, withLab } from './ctf-lab-harness.mjs'

const wanted = process.argv.slice(2)
const labs = wanted.length ? wanted : LABS
const directory = join(root, 'secrets/answers/ctf-lab-solvers')
let failed = false
let missing = 0

for (const labId of labs) {
  const solver = join(directory, `${labId}.mjs`)
  if (!LABS.includes(labId)) { console.log(`${labId}: not a web lab of this repository`); failed = true; continue }
  if (!existsSync(solver)) { console.log(`${labId}: no solver at ${solver}; skipped`); missing += 1; continue }
  // Cases the lab's judge must award or refuse (kept private with the solver), checked on the host without a container.
  const cases = join(directory, `${labId}.judge-cases.mjs`)
  if (existsSync(cases)) {
    const run = spawnSync(process.execPath, [cases], { encoding: 'utf8' })
    console.log(`${labId}: judge cases ${run.status === 0 ? 'ok' : 'FAILED'}`)
    if (run.status !== 0) { failed = true; console.log(run.stderr) }
  }
  buildImage(labId)
  await withLab(labId, async ({ flag, volume }) => {
    // The solver's helper module sits next to it: mount the directory and run the solver from there.
    const out = runInLabNetwork({ volume, mounts: [`${directory}:/solvers:ro`], entry: `/solvers/${labId}.mjs`, env: { EXPECT_FLAG: flag } })
    const said = out.split('\n').at(-1)
    console.log(`${labId}: ${said}`)
    if (said !== 'solved') failed = true
  })
}
if (missing) console.log(`${missing} solver(s) missing: the solvers are private (secrets/answers/ctf-lab-solvers/); this check ran without them`)
process.exit(failed ? 1 : 0)
