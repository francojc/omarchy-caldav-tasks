#!/usr/bin/env bash
# Live round trip against the real collection: creates a "ZZ plugin test"
# task, edits, toggles, clears fields, checks input rejection, deletes it.
set -euo pipefail
cd "$(dirname "$0")/.."
# Your own list: TASKS_URL=https://server.example/user/tasks/ bash tests/live-crud.sh
url=${TASKS_URL:-}
if [[ -z $url ]]; then
  echo "Set TASKS_URL (and TASKS_USER / TASKS_PASS if you read the login from pass); skipping."
  exit 0
fi
userentry=${TASKS_USER:-caldav/user}
pentry=${TASKS_PASS:-caldav/password}
helper() { scripts/caldav-tasks --url "$url" --user-entry "$userentry" --pass-entry "$pentry" "$@"; }

show() {
  jq -c '[.ok, .error, (.tasks[]? | select(.summary | startswith("ZZ")) | {summary, description, done, dueDate, dueTime, priority})]'
}

helper create --summary 'ZZ plugin test; a,b' --description $'line1\nline2' --due tomorrow --priority 1 | show
href=$(helper list | jq -r '.tasks[] | select(.summary | startswith("ZZ")) | .href')
echo "href: $href"
mutate() {
  local cmd=$1 target=$2 json tag
  shift 2
  json=$(helper list)
  tag=$(jq -er --arg h "$target" '.tasks[] | select(.href == $h) | .etag' <<<"$json")
  jq -c --arg p "${puid:-}" --arg c "${cuid:-}" '
    [.tasks[] | select(.parentUid == $p or .parentUid == $c) | {key:.href,value:.etag}] | from_entries
  ' <<<"$json" | helper "$cmd" --href "$target" --etag "$tag" "$@"
}
mutate update "$href" --summary 'ZZ edited ñ' --due '2026-12-24 14:30' --priority '' | show
mutate toggle "$href" | show
mutate toggle "$href" | show
mutate update "$href" --due '' --description '' | show
mutate update "$href" --due 'garbage' | jq -c '{ok, kind, error}' || true
helper delete --etag '"invalid"' --href '/other/list/x.ics' | jq -c '{ok, kind, error}' || true
mutate delete "$href" | show

# Subtasks: parent + child + grandchild, complete with --children, cascade delete.
tree() { jq -c '[.ok, .error, (.tasks[]? | select(.summary | startswith("ZZ")) | {summary, done, parent: .parentUid})]'; }
helper create --summary 'ZZ parent' | tree
puid=$(helper list | jq -r '.tasks[] | select(.summary == "ZZ parent") | .uid')
phref=$(helper list | jq -r '.tasks[] | select(.summary == "ZZ parent") | .href')
helper create --summary 'ZZ child' --parent "$puid" | tree
cuid=$(helper list | jq -r '.tasks[] | select(.summary == "ZZ child") | .uid')
helper create --summary 'ZZ grandchild' --parent "$cuid" | tree
helper create --summary 'ZZ orphan' --parent 'no-such-uid' | jq -c '{ok, kind, error}' || true
mutate toggle "$phref" --children | tree
mutate delete "$phref" --cascade | tree
