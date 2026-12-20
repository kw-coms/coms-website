// Builds and runs the CTF web labs the way coms-labd does: `docker run` with the arguments of labd's own runArgs
// (labd/labd.mjs), so a flag labd adds or drops reaches this harness too. Used by scripts/test-ctf-web-labs.mjs (CI) and
// scripts/check-ctf-lab-solvers.mjs (private solvers). Only containers and volumes created here are removed, by id or name.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runArgs } from '../labd/labd.mjs'

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
// Each lab's kind (labd's images.json "kind": it sets the memory limit) is the one source for the lab list and the limits.
export const LAB_KINDS = {
  'web-search-output': 'web', 'web-login-query': 'web', 'web-object-ref': 'web', 'web-session': 'web', 'web-file-download': 'web', 'web-csrf': 'web',
  'web-ssrf': 'web', 'web-error-debug': 'web', 'crypto-padding-oracle': 'oracle', 'crypto-prefix-hash': 'oracle', 'crypto-predictable-token': 'oracle',
  'web-jwt-claim': 'web', 'web-idor-api': 'web', 'web-sqli-double-decode': 'web', 'web-jwt-none': 'web', 'web-sourcemap': 'web', 'web-cors': 'web', 'web-open-redirect': 'web',
}
export const LABS = Object.keys(LAB_KINDS)
export const MEMORY_MIB = { web: 96, oracle: 128 }
export const NODE_IMAGE = 'node:24-alpine'
export const imageOf = (labId) => `coms-ctflab-${labId}:1`

export function docker(args, options = {}) {
  const out = execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options })
  return typeof out === 'string' ? out.trim() : out
}

export function buildImage(labId) {
  docker(['build', '--quiet', '--build-arg', `LAB=${labId}`, '-f', join(root, 'ctf-labs/Dockerfile.web'), '-t', imageOf(labId), join(root, 'ctf-labs')])
}

/**
 * Starts the lab under labd's real flags with a random fake flag, runs `fn({ id, flag, volume })`, and removes what it
 * made. The socket directory is a Docker volume instead of labd's host directory (the host path may not be bindable on
 * a development machine); every other argument is runArgs' output.
 */
export async function withLab(labId, fn) {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'ctflab-')))
  const flag = `COMS{${randomBytes(16).toString('hex')}}`
  const flagFile = join(work, 'flag')
  const volume = `ctflab-${randomBytes(6).toString('hex')}`
  let id = null
  try {
    writeFileSync(flagFile, flag, { mode: 0o444 })
    docker(['volume', 'create', volume])
    // The lab (65532) makes its socket here, as in labd's instance directory while it is open.
    docker(['run', '--rm', '-v', `${volume}:/d`, NODE_IMAGE, 'sh', '-c', 'chown 65532:65532 /d && chmod 770 /d'])
    const socketDir = join(work, 'sock')
    const args = runArgs({ labId, instanceId: randomBytes(8).toString('hex'), image: imageOf(labId), kind: LAB_KINDS[labId], expiresAt: Date.now() + 3_600_000,
      seccompFile: join(root, 'labd/seccomp.json'), flagFile, socketDir })
    const mount = args.indexOf(`type=bind,source=${socketDir},target=/run/lab`)
    if (mount < 0) throw new Error('runArgs no longer mounts the socket directory as expected')
    args[mount] = `type=volume,source=${volume},target=/run/lab,volume-nocopy=true` // no copy-up of the image's /run/lab owner
    // Without --rm a lab that dies keeps its logs for the error below; the finally block removes it by id.
    id = docker(args.filter((arg) => arg !== '--rm'))
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (docker(['run', '--rm', '-v', `${volume}:/run/lab`, NODE_IMAGE, 'sh', '-c', 'test -S /run/lab/lab.sock && echo yes || true']) === 'yes') break
      if (docker(['inspect', '-f', '{{.State.Running}}', id]) !== 'true') throw new Error(`the ${labId} container stopped:\n${docker(['logs', id], { stdio: ['ignore', 'pipe', 'inherit'] })}`)
      if (attempt === 49) throw new Error(`the ${labId} container made no socket:\n${docker(['logs', id], { stdio: ['ignore', 'pipe', 'inherit'] })}`)
      await new Promise((done) => setTimeout(done, 200))
    }
    return await fn({ id, flag, volume })
  } finally {
    if (id) try { docker(['rm', '-f', id]) } catch { /* already gone (--rm) */ }
    try { docker(['volume', 'rm', '-f', volume]) } catch { /* nothing to remove */ }
    rmSync(work, { recursive: true, force: true })
  }
}

/** Runs `node <entry>` in a node container as the lab's uid, with the lab's socket volume at /run/lab. Returns stdout. */
export function runInLabNetwork({ volume, mounts, entry, env, user = '65532:65532' }) {
  const envArgs = Object.entries(env).flatMap(([name, value]) => ['-e', `${name}=${value}`])
  return docker(['run', '--rm', '--network', 'none', '--user', user, '-v', `${volume}:/run/lab`, ...mounts.flatMap((mount) => ['-v', mount]), ...envArgs, NODE_IMAGE, 'node', entry])
}
