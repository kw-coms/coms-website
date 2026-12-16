// Checks every CTF web lab image (ctf-labs/): builds it, runs it under labd's real docker flags and probes it.
// Called by scripts/test-ctf-web-labs.sh. Needs Docker and node:24-alpine; there is no skip path.
import { join } from 'node:path'
import { LABS, buildImage, docker, imageOf, root, runInLabNetwork, withLab } from './ctf-lab-harness.mjs'

const MEMORY_LIMIT_MIB = 96
let checks = 0
function check(what, condition, detail = '') {
  if (!condition) { console.error(`FAILED: ${what} ${detail}`); process.exit(1) }
  checks += 1
  console.log(`ok ${checks} - ${what}`)
}

const mib = (text) => {
  const match = /^([\d.]+)(B|KiB|MiB|GiB)\b/.exec(text)
  return match ? Number(match[1]) * { B: 1 / 2 ** 20, KiB: 1 / 1024, MiB: 1, GiB: 1024 }[match[2]] : NaN
}

for (const labId of LABS) {
  buildImage(labId)
  check(`${labId}: the image builds`, true)
  const inspected = JSON.parse(docker(['image', 'inspect', imageOf(labId)]))[0]
  check(`${labId}: the image declares no volume`, !inspected.Config.Volumes || Object.keys(inspected.Config.Volumes).length === 0)
  check(`${labId}: the image runs as 65532:65532`, inspected.Config.User === '65532:65532', inspected.Config.User)

  let shell = true
  try { docker(['run', '--rm', '--network', 'none', '--entrypoint', 'sh', imageOf(labId), '-c', 'true']) } catch { shell = false }
  check(`${labId}: the image has no shell`, !shell)

  // The image holds no flag, not even a pattern that a flag could be (the repository and the image carry no COMS{ literal).
  const saved = docker(['save', imageOf(labId)], { encoding: 'buffer', maxBuffer: 1 << 30 })
  check(`${labId}: the image contains no COMS{ literal`, !saved.includes('COMS{'))

  await withLab(labId, async ({ id, flag, volume }) => {
    check(`${labId}: the lab runs and made /run/lab/lab.sock`, docker(['inspect', '-f', '{{.State.Running}}', id]) === 'true')
    const out = runInLabNetwork({ volume, mounts: [`${join(root, 'tests/docker/ctf-web-lab-probe.mjs')}:/probe.mjs:ro`], entry: '/probe.mjs', env: { LAB: labId, FAKE_FLAG: flag } })
    const result = JSON.parse(out.split('\n').at(-1))
    check(`${labId}: GET / answers 200 with the lab page, the honest requests never return the flag, 200 requests are answered`, result.ok, result.problems.join('; '))
    const state = JSON.parse(docker(['inspect', id]))[0].State
    check(`${labId}: still running, not killed for memory after the load`, state.Running && !state.OOMKilled, JSON.stringify({ running: state.Running, oom: state.OOMKilled }))
    const used = mib(docker(['stats', '--no-stream', '--format', '{{.MemUsage}}', id]).split(' / ')[0])
    check(`${labId}: memory ${used.toFixed(1)} MiB is under ${MEMORY_LIMIT_MIB} MiB after the load`, used < MEMORY_LIMIT_MIB)
    check(`${labId}: the flag is not in the container's logs`, !docker(['logs', id]).includes(flag))
  })
}
console.log(`${checks} checks passed`)
