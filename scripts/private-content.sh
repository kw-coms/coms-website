#!/usr/bin/env bash
# Puts the members-only material (study lessons, CTF problems) where the build and the tests read it. It lives in the
# private repository kw-coms/coms-content, because everything committed here is public. docs/private-content.md explains it.
#
#   scripts/private-content.sh                   place the version named in private-content.lock (npm run content)
#   scripts/private-content.sh save "<message>"  push local edits to the private repository and move the lock to them
#                                                (COMS_CONTENT_DELETE=1 when files are meant to be deleted)
#
# COMS_CONTENT_KEY_FILE  read-only deploy key (CI, server); without it git uses your own GitHub sign-in
# COMS_CONTENT_CACHE     bare copy of the private repository (default ~/.cache/coms-content.git)
set -euo pipefail
export LC_ALL=C # edited() reads the words of diff
cd "$(dirname "${BASH_SOURCE[0]}")/.."

folders=(study-lessons ctf algorithms)
destination() {
  if [ "$1" = algorithms ]; then echo runner/algorithms; else echo "$target/$1"; fi
}
target=backend/src/main/resources
placed="$target/.private-content" # the version that was placed here last
cache="${COMS_CONTENT_CACHE:-$HOME/.cache/coms-content.git}"
url=https://github.com/kw-coms/coms-content.git
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail() { echo "private-content: $*" >&2; exit 1; }

if [ -n "${COMS_CONTENT_KEY_FILE:-}" ]; then
  # git hands the ssh command to a shell and runs it in another folder.
  [[ "$COMS_CONTENT_KEY_FILE" =~ ^/[A-Za-z0-9._/-]+$ ]] || fail "COMS_CONTENT_KEY_FILE must be a full path of plain characters"
  [ -r "$COMS_CONTENT_KEY_FILE" ] || fail "cannot read the key file $COMS_CONTENT_KEY_FILE"
  url=git@github.com:kw-coms/coms-content.git
  # GitHub's own host key (https://api.github.com/meta), so the first connection is checked too.
  echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' > "$work/known_hosts"
  export GIT_SSH_COMMAND="ssh -F /dev/null -i '$COMS_CONTENT_KEY_FILE' -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -o StrictHostKeyChecking=yes -o UserKnownHostsFile='$work/known_hosts'"
fi
export GIT_TERMINAL_PROMPT="${GIT_TERMINAL_PROMPT:-0}"

# A link could bring a file from outside the content folders into the site or into the private repository.
no_links() {
  local folder links
  for folder in "${folders[@]}"; do
    local path="$1/$folder"
    if [ "$1" = "$target" ]; then path="$(destination "$folder")"; fi
    links="$(find "$path" -type l)"
    [ -z "$links" ] || fail "symbolic links are not allowed: $links"
  done
}

on_main() { git -C "$cache" merge-base --is-ancestor "$1" refs/heads/main 2>/dev/null; }

# Unpacks one version of the private repository into a folder. Downloads only when the cache does not have it. Only what is on
# its main branch counts: GitHub also hands out commits that were pushed somewhere else.
unpack() {
  local folder
  [[ "$1" =~ ^[0-9a-f]{40}$ ]] || fail "not a full commit id: $1"
  git init -q --bare "$cache" # also completes one that was interrupted
  if ! on_main "$1"; then
    git -C "$cache" fetch -q "$url" +refs/heads/main:refs/heads/main ||
      fail "cannot read kw-coms/coms-content. Members of the kw-coms organization can: run 'gh auth login' and 'gh auth setup-git' once. A pull request from a fork has no access; ask an officer to push the branch."
    on_main "$1" || fail "$1 is not on the main branch of kw-coms/coms-content"
  fi
  mkdir -p "$2"
  local paths=("${folders[@]}")
  # The previous installation can predate the algorithms directory.
  if [ "$2" = "$work/last" ] && ! git -C "$cache" cat-file -e "$1:algorithms" 2>/dev/null; then
    paths=(study-lessons ctf)
    mkdir "$2/algorithms"
  fi
  git -C "$cache" archive "$1" "${paths[@]}" | tar -x -C "$2"
  no_links "$2"
  for folder in "${paths[@]}"; do [ -n "$(ls "$2/$folder")" ] || fail "$folder is empty in $1"; done
}

# Local edits that were never saved: a folder that differs from the version placed last. Missing files do not count: nothing is
# lost when they come back, and git removes some itself when you visit a branch from before the move.
edited() {
  local folder changes
  for folder in "${folders[@]}"; do
    [ -d "$(destination "$folder")" ] || continue
    [ -f "$placed" ] || return 0
    [ -d "$work/last" ] || unpack "$(cat "$placed")" "$work/last"
    changes="$(diff -rq -x .DS_Store "$work/last/$folder" "$(destination "$folder")" | grep -v "^Only in $work/last/" || true)"
    [ -z "$changes" ] || return 0
  done
  return 1
}

case "${1:-place}" in
  place)
    sha="$(tr -d '[:space:]' < private-content.lock)"
    unpack "$sha" "$work/new"
    if edited; then
      same=1
      for folder in "${folders[@]}"; do diff -rq -x .DS_Store "$work/new/$folder" "$(destination "$folder")" >/dev/null 2>&1 || same=0; done
      [ "$same" = 1 ] || fail "private content folders hold edits that were not saved. If you did, save them: scripts/private-content.sh save \"<message>\""
    fi
    for folder in "${folders[@]}"; do
      path="$(destination "$folder")"
      rm -rf "${path:?}"
      mv "$work/new/$folder" "$path"
    done
    echo "$sha" > "$placed"
    echo "private-content: placed ${sha:0:12}"
    ;;
  save)
    [ -n "${2:-}" ] || fail 'say what changed: scripts/private-content.sh save "<message>"'
    # Other members can read the private repository too: real answers and keys stay on the server.
    no_links "$target"
    node scripts/leak-guard.mjs content
    node tests/serverOnlyAnswers.test.mjs > /dev/null || fail 'an answer or its digest is in the CTF files: node tests/serverOnlyAnswers.test.mjs shows where'
    git clone -q "$url" "$work/repo"
    base="$(cat "$placed" 2>/dev/null || true)"
    [ "$(git -C "$work/repo" rev-parse HEAD)" = "$base" ] ||
      fail "someone saved a newer version: $(git -C "$work/repo" rev-parse HEAD). Wait until its pull request here is merged, so nothing unreviewed goes out with yours. Then keep a copy of the files you changed, pull, remove the placed folders, run this script without arguments, and make only your own edits again."
    for folder in "${folders[@]}"; do rm -rf "${work:?}/repo/$folder"; cp -R "$(destination "$folder")" "$work/repo/$folder"; done
    find "$work/repo" -name .DS_Store -delete
    git -C "$work/repo" add -A -f # -f: a CTF attachment may have a name your own git ignores, such as *.log
    gone="$(git -C "$work/repo" diff --cached --name-only --no-renames --diff-filter=D)"
    [ -z "$gone" ] || [ "${COMS_CONTENT_DELETE:-}" = 1 ] ||
      fail "these files would be deleted for everyone:
$gone
If that is not what you want, run this script without arguments to bring them back. If it is, set COMS_CONTENT_DELETE=1 and save again."
    git -C "$work/repo" diff --cached --quiet && fail 'nothing changed'
    git -C "$work/repo" commit -q -m "$2"
    git -C "$work/repo" push -q origin HEAD:main
    git -C "$work/repo" rev-parse HEAD | tee "$placed" > private-content.lock
    echo "private-content: saved. Commit private-content.lock; the site changes when that commit is deployed."
    ;;
  *) fail 'usage: scripts/private-content.sh [save "<message>"]' ;;
esac
