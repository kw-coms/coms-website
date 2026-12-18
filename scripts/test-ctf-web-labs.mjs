// Checks every CTF web lab image (ctf-labs/): builds it, runs it under labd's real docker flags and probes it.
// Called by scripts/test-ctf-web-labs.sh. Needs Docker and node:24-alpine; there is no skip path.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { LABS, LAB_KINDS, MEMORY_MIB, buildImage, docker, imageOf, root, runInLabNetwork, withLab } from './ctf-lab-harness.mjs'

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

// Optional lab ids as arguments check only those labs (CI passes none: every lab).
const wanted = process.argv.slice(2)
for (const labId of wanted.length ? wanted : LABS) {
  if (!LABS.includes(labId)) { console.error(`FAILED: ${labId} is not a lab`); process.exit(1) }
  buildImage(labId)
  check(`${labId}: the image builds`, true)
  const inspected = JSON.parse(docker(['image', 'inspect', imageOf(labId)]))[0]
  check(`${labId}: the image declares no volume`, !inspected.Config.Volumes || Object.keys(inspected.Config.Volumes).length === 0)
  check(`${labId}: the image runs as 65532:65532`, inspected.Config.User === '65532:65532', inspected.Config.User)

  let shell = true
  try { docker(['run', '--rm', '--network', 'none', '--entrypoint', 'sh', imageOf(labId), '-c', 'true']) } catch { shell = false }
  check(`${labId}: the image has no shell`, !shell)

  const entrypoint = inspected.Config.Entrypoint ?? []
  check(`${labId}: the entrypoint uses --permission and grants no child process, worker, addon or WASI`,
    entrypoint.includes('--permission') && !entrypoint.some((arg) => /^--allow-(child-process|worker|addons|wasi)\b/.test(arg)), JSON.stringify(entrypoint))

  await withLab(labId, async ({ id, flag, volume }) => {
    // The image's files as a container sees them (`docker save` can hold gzip layers), and its metadata: no flag, no COMS{ at all.
    const holder = docker(['create', imageOf(labId)])
    try {
      const exported = spawnSync('docker', ['export', holder], { maxBuffer: 1 << 30 })
      check(`${labId}: docker export works`, exported.status === 0, String(exported.stderr))
      check(`${labId}: the image's files contain no COMS{ literal and no flag`, !exported.stdout.includes('COMS{') && !exported.stdout.includes(flag))
    } finally { docker(['rm', '-f', holder]) }
    check(`${labId}: the image's metadata contains no COMS{ literal and no flag`, !JSON.stringify(inspected).includes('COMS{') && !JSON.stringify(inspected).includes(flag))

    check(`${labId}: the lab runs and made /run/lab/lab.sock`, docker(['inspect', '-f', '{{.State.Running}}', id]) === 'true')
    const out = runInLabNetwork({ volume, mounts: [`${join(root, 'tests/docker/ctf-web-lab-probe.mjs')}:/probe.mjs:ro`], entry: '/probe.mjs', env: { LAB: labId, FAKE_FLAG: flag }, user: '65533:65532' })
    const result = JSON.parse(out.split('\n').at(-1))
    check(`${labId}: GET / answers 200 with the lab page, the honest requests never return the flag, 200 requests are answered`, result.ok, result.problems.join('; '))
    const state = JSON.parse(docker(['inspect', id]))[0].State
    check(`${labId}: still running, not killed for memory after the load`, state.Running && !state.OOMKilled, JSON.stringify({ running: state.Running, oom: state.OOMKilled }))
    const limit = MEMORY_MIB[LAB_KINDS[labId]]
    const used = mib(docker(['stats', '--no-stream', '--format', '{{.MemUsage}}', id]).split(' / ')[0])
    check(`${labId}: memory ${used.toFixed(1)} MiB is under ${limit} MiB (${LAB_KINDS[labId]} lab) after the load`, used < limit)
    const logs = spawnSync('docker', ['logs', id], { encoding: 'utf8' })
    check(`${labId}: docker logs read`, logs.status === 0, logs.stderr)
    check(`${labId}: the flag is not in the container's stdout or stderr`, !logs.stdout.includes(flag) && !logs.stderr.includes(flag))
  })
}
console.log(`${checks} checks passed`)
