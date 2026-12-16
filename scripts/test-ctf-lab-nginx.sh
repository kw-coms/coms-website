#!/usr/bin/env bash
# Integration test of the CTF live-lab location (nginx.frontend.conf `location ^~ /ctf-lab/`, docs/ctf-live-labs.md
# sections 3 and 4) on the real frontend image: its nginx and config, a stand-in backend authz and stand-in labs on
# unix sockets (tests/docker/ctf-lab-fake.mjs) laid out the way labd lays them out. Every request goes through nginx
# from outside, like the host nginx sends them.
# Needs Docker, the frontend image, node:24-alpine and nginx:1.28-alpine. There is no skip path: without them it fails.
#
# Usage: scripts/test-ctf-lab-nginx.sh [frontend image]   (default coms-frontend:latest, what `docker compose build` makes)
set -euo pipefail

image="${1:-coms-frontend:latest}"
node_image=node:24-alpine
root="$(cd "$(dirname "$0")/.." && pwd)"
tag="coms-ctflab-test-$$"
work="$(mktemp -d)"
containers=()
cleanup() {
  if [ ${#containers[@]} -gt 0 ]; then docker rm -f "${containers[@]}" >/dev/null 2>&1 || true; fi
  docker network rm "$tag" >/dev/null 2>&1 || true
  docker volume rm "$tag" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

checks=0
check() {
  local what="$1"; shift
  if "$@"; then checks=$((checks + 1)); echo "ok $checks - $what"; else echo "FAILED: $what" >&2; exit 1; fi
}
not() { ! "$@"; }
worker_groups() { docker exec "$1" sh -c 'grep ^Groups /proc/$(pgrep -f "nginx: worker" | head -n 1)/status'; }

A=0123456789abcdef  # the visitor's running instance
F=0123456789abcde0  # also the visitor's, but its socket is in group 65533, which nginx is not in
member='Cookie: token=member'

docker image inspect "$image" >/dev/null
docker network create "$tag" >/dev/null
docker volume create "$tag" >/dev/null

# The socket tree as on the host: /run/coms-ctflab and each instance directory are group 65532 (coms-ctflab) and 0750
# once labd has closed them. Open (owned by the lab) while the lab makes its socket, then closed below.
docker run --rm -v "$tag:/run/coms-ctflab" "$node_image" sh -ec "
  chown 0:65532 /run/coms-ctflab && chmod 0750 /run/coms-ctflab
  for id in $A $F; do mkdir /run/coms-ctflab/\$id && chown 65532:65532 /run/coms-ctflab/\$id && chmod 0700 /run/coms-ctflab/\$id; done"
fake="$(docker run -d --network "$tag" --network-alias coms-backend --user 65532:65532 --group-add 65533 \
  -e LAB_IDS="$A $F" -e FOREIGN_GROUP_ID="$F" -v "$tag:/run/coms-ctflab" \
  -v "$root/tests/docker/ctf-lab-fake.mjs:/fake.mjs:ro" "$node_image" node /fake.mjs)"
containers+=("$fake")
for attempt in $(seq 1 50); do
  [ "$(docker logs "$fake" 2>&1 | grep -c '^listening' || true)" = 2 ] && break
  if [ "$attempt" = 50 ]; then docker logs "$fake"; exit 1; fi
  sleep 0.2
done
docker run --rm -v "$tag:/run/coms-ctflab" "$node_image" sh -ec "
  for id in $A $F; do chown 0:65532 /run/coms-ctflab/\$id && chmod 0750 /run/coms-ctflab/\$id; done
  ls -lan /run/coms-ctflab /run/coms-ctflab/$A /run/coms-ctflab/$F"

check "nginx -t accepts the image's config" docker run --rm "$image" nginx -t

ngx="$(docker run -d --network "$tag" -p 127.0.0.1::80 -v "$tag:/run/coms-ctflab:ro" "$image")"
containers+=("$ngx")
site="http://127.0.0.1:$(docker port "$ngx" 80/tcp | head -n 1 | sed 's/.*://')"
for attempt in $(seq 1 50); do
  curl -fsS -o /dev/null "$site/" 2>/dev/null && break
  if [ "$attempt" = 50 ]; then docker logs "$ngx"; exit 1; fi
  sleep 0.2
done

# ---- Groups: the image puts the workers in 65532; compose's group_add alone would not ----
check "the frontend image's nginx workers are in group 65532" grep -qw 65532 <<< "$(worker_groups "$ngx")"
stock="$(docker run -d --group-add 65532 nginx:1.28-alpine)"
containers+=("$stock")
for attempt in $(seq 1 50); do
  docker exec "$stock" pgrep -f 'nginx: worker' >/dev/null 2>&1 && break
  if [ "$attempt" = 50 ]; then docker logs "$stock"; exit 1; fi
  sleep 0.2
done
check "stock nginx with group_add 65532: the master has it" grep -qw 65532 <<< "$(docker exec "$stock" grep ^Groups /proc/1/status)"
check "stock nginx with group_add 65532: the workers do not (initgroups)" not grep -qw 65532 <<< "$(worker_groups "$stock")"

authz_lines() { docker logs "$fake" 2>/dev/null | grep '^authz' || true; }
lab_lines() { docker logs "$fake" 2>/dev/null | grep '^lab ' || true; }
# docker logs can trail a request by a moment: wait for the lab line of a request that was answered.
wait_lab() {
  for attempt in $(seq 1 50); do
    lab_lines | grep -qF "lab $A $1" && return 0
    sleep 0.1
  done
  return 1
}
code() { curl -s -o "$work/body" -D "$work/headers" -w '%{http_code}' "$@"; }
header() { tr -d '\r' < "$work/headers" | grep -i "^$1:" || true; }

# ---- The owner's request: nothing of the site reaches the lab, nothing of the lab's reaches the site ----
status="$(code -H "$member; other=site-cookie" -H 'Authorization: Bearer site-secret' -H "X-Lab-Id: $F" \
  -H 'X-Member-Id: 7' -H 'X-Member-Role: ADMIN' -H 'X-Real-IP: 203.0.113.10' -H 'X-Forwarded-For: 198.51.100.1' \
  -H 'X-Forwarded-Proto: https' -H 'Origin: null' -H 'Accept: text/html' "$site/ctf-lab/i/$A/echo/a.txt?q=1&up=..%2f")"
check "the owner gets the lab (200)" test "$status" = 200
check "the lab gets the path after the id and the query as sent" test "$(head -n 1 "$work/body")" = 'GET /echo/a.txt?q=1&up=..%2f'
check "the lab sees Host: lab" grep -qx 'host: lab' "$work/body"
check "the lab gets the allowed headers (Origin, Accept)" grep -qx 'origin: null' "$work/body"
check "the lab gets Accept" grep -qx 'accept: text/html' "$work/body"
check "no Cookie, Authorization, X-Lab-Id, X-Member-*, X-Real-IP or X-Forwarded-* reaches the lab" \
  not grep -Eiq '^(cookie|authorization|x-lab-id|x-member-[a-z-]*|x-real-ip|x-forwarded-[a-z-]*):' "$work/body"
check "no site cookie or credential value reaches the lab" not grep -Eq 'site-cookie|site-secret|token=' "$work/body"
wait_lab 'GET /echo/a.txt'
last_authz="$(authz_lines | tail -n 1)"
check "authz got X-Lab-Id from the path, not the client's" grep -q " id=$A " <<< "$last_authz"
check "authz got the session cookie" grep -q 'cookie="token=member; other=site-cookie"' <<< "$last_authz"
check "authz is GET /api/ctf/labs/authz" grep -q '^authz method=GET url=/api/ctf/labs/authz ' <<< "$last_authz"

csp="$(sed -n 's/^add_header Content-Security-Policy "\(.*\)" always;$/\1/p' "$root/ctf-lab-headers.conf")"
sandboxed() { test "$(header content-security-policy)" = "Content-Security-Policy: $csp"; }
check "exactly one CSP, the sandbox of ctf-lab-headers.conf (the lab's own is replaced)" sandboxed
check "the sandbox CSP never allows the site origin" not grep -q allow-same-origin <<< "$csp"
for name in set-cookie access-control-allow-origin access-control-allow-credentials clear-site-data link refresh \
  strict-transport-security nel x-frame-options accept-ch critical-ch set-login service-worker-allowed \
  content-security-policy-report-only reporting-endpoints; do
  check "no $name from the lab or the site's headers" test -z "$(header "$name")"
done
check "Cache-Control is nginx's no-store only" test "$(header cache-control)" = 'Cache-Control: no-store'
check "Referrer-Policy is nginx's no-referrer only" test "$(header referrer-policy)" = 'Referrer-Policy: no-referrer'
check "X-Content-Type-Options: nosniff once" test "$(header x-content-type-options)" = 'X-Content-Type-Options: nosniff'
check "other lab headers pass (the list hides, it does not block all)" test "$(header x-lab-kept)" = 'X-Lab-Kept: yes'

# ---- A body goes to the lab only; the authz subrequest is a bodiless GET ----
status="$(code -X POST -H "$member" --data 'a=1&b=2' "$site/ctf-lab/i/$A/form")"
check "POST reaches the lab" test "$status" = 200 -a "$(head -n 1 "$work/body")" = 'POST /form'
check "the lab gets the body and its type" grep -qx 'body-bytes: 7' "$work/body"
check "the lab gets Content-Type" grep -qx 'content-type: application/x-www-form-urlencoded' "$work/body"
wait_lab 'POST /form'
check "the authz subrequest of a POST is a GET without a body" grep -q 'method=GET .* length=- body=0$' <<< "$(authz_lines | tail -n 1)"

# ---- The lab cannot steer nginx ----
status="$(code -H "$member" "$site/ctf-lab/i/$A/accel")"
check "X-Accel-Redirect from a lab is ignored" test "$status" = 200 -a "$(head -n 1 "$work/body")" = 'GET /accel'
# A 1xx status line, then a second response of the lab's own (ctflab.js): only nginx's 502 with nginx's headers.
for interim in 100 101 102 103 199; do
  check "a lab's $interim is a 502" test "$(code -H "$member" "$site/ctf-lab/i/$A/raw1xx/$interim")" = 502
  check "... with no Set-Cookie or HSTS from the bytes after the $interim" \
    test -z "$(header set-cookie)$(header strict-transport-security)"
  check "... and with the sandbox CSP" sandboxed
done

# ---- authz answers come through as they are ----
check "authz 401 -> 401" test "$(code -H "$member" "$site/ctf-lab/i/4010000000000000/")" = 401
check "the 401 carries the sandbox CSP" sandboxed
check "authz 403 -> 403" test "$(code -H "$member" "$site/ctf-lab/i/4030000000000000/")" = 403
check "the 403 carries the sandbox CSP" sandboxed
check "authz 404 -> 404, not 500" test "$(code -H "$member" "$site/ctf-lab/i/4040000000000000/")" = 404
check "the authz 404 carries the sandbox CSP" sandboxed
check "no session -> 401" test "$(code "$site/ctf-lab/i/$A/")" = 401

# ---- Anything but /ctf-lab/i/<16 lowercase hex>/<clean path> is 404, an Upgrade 400, before any upstream call ----
count() { "$@" | wc -l | tr -d ' '; }
authz_before="$(count authz_lines)"
lab_before="$(count lab_lines)"
for path in /ctf-lab/_authz /ctf-lab/ /ctf-lab/x /ctf-lab/i/ /ctf-lab/i/0123/ /ctf-lab/i/0123456789ABCDEF/ "/ctf-lab/i/${A}0/" \
  "/ctf-lab/i/$A" "/ctf-lab/i/$A%2f" "/ctf-lab/i/$A%2Fx" "/ctf-lab/i/$A/a%2fb" "/ctf-lab/i/$A/%2e%2e/" \
  "/ctf-lab/i/$A/../$A/" "/ctf-lab/i/$A/a/../b" "/ctf-lab/i/x/../$A/" "/ctf-lab/i/$F/../$A/" "/ctf-lab/i/$A/%2E./x"; do
  check "404 for $path" test "$(code --path-as-is -H "$member" "$site$path")" = 404
  check "... not the SPA shell" not grep -q 'id="root"' "$work/body"
  check "... with the sandbox CSP" sandboxed
done
check "a body over 64k is 413" test "$(head -c 70000 /dev/zero | code -H "$member" --data-binary @- "$site/ctf-lab/i/$A/big")" = 413
check "the 413 carries the sandbox CSP" sandboxed
# Until PR 12: a lab answering 101 to an upgrade would get a tunnel past authz and the limits. Any Upgrade header counts,
# also `0` and an empty one (nginx's `if` takes both as false, but the proxy still tunnels after a 101). On a raw
# connection: the request, then `ping` once nginx has answered, then all that comes back within 2 seconds.
raw_upgrade() (
  trap '' PIPE
  exec 3<>"/dev/tcp/127.0.0.1/${site##*:}"
  printf 'GET /ctf-lab/i/%s/upgrade HTTP/1.1\r\nHost: x\r\n%s\r\nConnection: Upgrade\r\n%s\r\n\r\n' "$A" "$member" "$1" >&3
  sleep 0.5
  printf 'ping\n' >&3 2>/dev/null || true
  while IFS= read -r -t 2 line <&3; do printf '%s\n' "${line%$'\r'}"; done
)
for upgrade in 'Upgrade: websocket' 'Upgrade: h2c' 'Upgrade: 0' 'Upgrade:'; do
  answer="$(raw_upgrade "$upgrade")"
  check "[$upgrade] is 400" test "$(head -n 1 <<< "$answer")" = 'HTTP/1.1 400 Bad Request'
  check "... with the sandbox CSP" grep -qxF "Content-Security-Policy: $csp" <<< "$answer"
  check "... and no tunnel (nothing of the lab's comes back, the client's ping is not echoed)" \
    not grep -qe TUNNEL-OPEN -e echo: <<< "$answer"
done
code -H "$member" "$site/ctf-lab/i/$A/marker" >/dev/null
wait_lab 'GET /marker'
check "none of them reached authz (only the marker after them did)" test "$(count authz_lines)" -eq $((authz_before + 1))
check "none of them reached a lab (only the marker after them did)" test "$(count lab_lines)" -eq $((lab_before + 1))

# ---- The socket's group is what lets nginx in ----
check "a 0660 socket in a group nginx is not in: 502" test "$(code -H "$member" "$site/ctf-lab/i/$F/")" = 502
check "the 502 carries the sandbox CSP" sandboxed
check "... refused by the kernel, not by nginx" grep -q "connect() to unix:/run/coms-ctflab/$F/lab.sock failed (13: Permission denied)" <<< "$(docker logs "$ngx" 2>&1)"
# The 200s above already went through the 0660 socket in group 65532.

# ---- Rate limit per instance (20 r/s, burst 40): 100 back-to-back requests on one connection ----
args=()
for i in $(seq 1 100); do args+=(-o /dev/null "$site/ctf-lab/i/$A/rate$i"); done
codes="$(curl -s -H "$member" -w '%{http_code} %header{content-security-policy}\n' "${args[@]}")"
check "the instance limit answers 429 past its burst" grep -q '^429 ' <<< "$codes"
check "... after letting the burst through" test "$(grep -c '^200 ' <<< "$codes")" -ge 40
check "every 200 and 429 carries the sandbox CSP" test -z "$(grep -vxF -e "200 $csp" -e "429 $csp" <<< "$codes")"

# ---- Loading njs and the lab location leave the site as it was ----
check "the site still answers with its shell" test "$(code "$site/")" = 200
check "... the SPA shell" grep -q 'id="root"' "$work/body"
check "... and its own CSP, not the sandbox" grep -q "^Content-Security-Policy: default-src 'self';" <<< "$(header content-security-policy)"

echo "all $checks checks passed"
