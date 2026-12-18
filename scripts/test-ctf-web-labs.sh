#!/usr/bin/env bash
# CI check of the CTF web labs (ctf-labs/, docs/ctf-live-labs.md section 9, PR 8): for each lab image, build it, run it under
# labd's real docker flags (runArgs in labd/labd.mjs) and probe it with honest requests. Holds no solution.
# Lab ids as arguments check only those labs. Needs Docker, node and node:24-alpine. There is no skip path: without them it fails.
set -euo pipefail
cd "$(dirname "$0")/.."
docker info >/dev/null
exec node scripts/test-ctf-web-labs.mjs "$@"
