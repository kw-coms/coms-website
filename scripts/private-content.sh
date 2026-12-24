#!/usr/bin/env bash
# Puts the members-only material (study lessons, CTF problems) where the build and the tests read it. It lives in the
# private repository kw-coms/coms-content, because everything committed here is public. docs/private-content.md explains it.
#
#   scripts/private-content.sh                   place the version named in private-content.lock (npm run content)
#   scripts/private-content.sh save "<message>"  push local edits to the private repository and move the lock to them
#
# COMS_CONTENT_KEY_FILE  read-only deploy key (CI, server); without it git uses your own GitHub sign-in
# COMS_CONTENT_CACHE     bare copy of the private repository (default ~/.cache/coms-content.git)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

folders=(study-lessons ctf)
target=backend/src/main/resources
placed="$target/.private-content" # the version that was placed here last
cache="${COMS_CONTENT_CACHE:-$HOME/.cache/coms-content.git}"
url=https://github.com/kw-coms/coms-content.git
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail() { echo "private-content: $*" >&2; exit 1; }

if [ -n "${COMS_CONTENT_KEY_FILE:-}" ]; then
  [ -r "$COMS_CONTENT_KEY_FILE" ] || fail "cannot read the key file $COMS_CONTENT_KEY_FILE"
  url=git@github.com:kw-coms/coms-content.git
  # GitHub's own host key (https://api.github.com/meta), so the first connection is checked too.
  echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' > "$work/known_hosts"
  export GIT_SSH_COMMAND="ssh -i '$COMS_CONTENT_KEY_FILE' -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=20 -o StrictHostKeyChecking=yes -o UserKnownHostsFile='$work/known_hosts'"
fi
export GIT_TERMINAL_PROMPT="${GIT_TERMINAL_PROMPT:-0}"

# Unpacks one version of the private repository into a folder. Downloads it only when the cache does not have it.
unpack() {
  local folder
  [[ "$1" =~ ^[0-9a-f]{40}$ ]] || fail "not a full commit id: $1"
  [ -d "$cache" ] || git init -q --bare "$cache"
  if ! git -C "$cache" cat-file -e "$1^{commit}" 2>/dev/null; then
    git -C "$cache" fetch -q --depth 1 "$url" "$1" ||
      fail "cannot read kw-coms/coms-content. Members of the kw-coms organization can: run 'gh auth login' and 'gh auth setup-git' once. A pull request from a fork has no access; ask an officer to push the branch."
  fi
  mkdir -p "$2"
  git -C "$cache" archive "$1" "${folders[@]}" | tar -x -C "$2"
  for folder in "${folders[@]}"; do [ -n "$(ls "$2/$folder")" ] || fail "$folder is empty in $1"; done
}

# Local edits that were never saved: a folder that differs from the version placed last.
edited() {
  local folder
  for folder in "${folders[@]}"; do
    [ -d "$target/$folder" ] || continue
    [ -f "$placed" ] || return 0
    [ -d "$work/last" ] || unpack "$(cat "$placed")" "$work/last"
    diff -rq "$work/last/$folder" "$target/$folder" >/dev/null || return 0
  done
  return 1
}

case "${1:-place}" in
  place)
    sha="$(tr -d '[:space:]' < private-content.lock)"
    unpack "$sha" "$work/new"
    if edited; then
      same=1
      for folder in "${folders[@]}"; do diff -rq "$work/new/$folder" "$target/$folder" >/dev/null 2>&1 || same=0; done
      [ "$same" = 1 ] || fail "$target/{study-lessons,ctf} hold edits that were not saved. Save them (scripts/private-content.sh save \"<message>\") or delete both folders and run this again."
    fi
    for folder in "${folders[@]}"; do rm -rf "${target:?}/$folder"; mv "$work/new/$folder" "$target/$folder"; done
    echo "$sha" > "$placed"
    echo "private-content: placed ${sha:0:12}"
    ;;
  save)
    [ -n "${2:-}" ] || fail 'say what changed: scripts/private-content.sh save "<message>"'
    # Other members can read the private repository too: real answers and keys stay on the server.
    node scripts/leak-guard.mjs content
    git clone -q "$url" "$work/repo"
    base="$(cat "$placed" 2>/dev/null || true)"
    [ "$(git -C "$work/repo" rev-parse HEAD)" = "$base" ] ||
      fail "someone saved a newer version. Put its id ($(git -C "$work/repo" rev-parse HEAD)) in private-content.lock, keep a copy of your files, run this script without arguments, and make your edits again."
    for folder in "${folders[@]}"; do rm -rf "${work:?}/repo/$folder"; cp -R "$target/$folder" "$work/repo/$folder"; done
    git -C "$work/repo" add -A
    git -C "$work/repo" diff --cached --quiet && fail 'nothing changed'
    git -C "$work/repo" commit -q -m "$2"
    git -C "$work/repo" push -q origin HEAD:main
    git -C "$work/repo" rev-parse HEAD | tee "$placed" > private-content.lock
    echo "private-content: saved. Commit private-content.lock; the site changes when that commit is deployed."
    ;;
  *) fail 'usage: scripts/private-content.sh [save "<message>"]' ;;
esac
