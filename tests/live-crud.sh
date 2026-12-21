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
helper update --href "$href" --summary 'ZZ edited ñ' --due '2026-12-24 14:30' --priority '' | show
helper toggle --href "$href" | show
helper toggle --href "$href" | show
helper update --href "$href" --due '' --description '' | show
helper update --href "$href" --due 'garbage' | jq -c '{ok, kind, error}' || true
helper delete --href '/other/list/x.ics' | jq -c '{ok, kind, error}' || true
helper delete --href "$href" | show

# Subtasks: parent + child + grandchild, complete with --children, cascade delete.
tree() { jq -c '[.ok, .error, (.tasks[]? | select(.summary | startswith("ZZ")) | {summary, done, parent: .parentUid})]'; }
helper create --summary 'ZZ parent' | tree
puid=$(helper list | jq -r '.tasks[] | select(.summary == "ZZ parent") | .uid')
phref=$(helper list | jq -r '.tasks[] | select(.summary == "ZZ parent") | .href')
helper create --summary 'ZZ child' --parent "$puid" | tree
cuid=$(helper list | jq -r '.tasks[] | select(.summary == "ZZ child") | .uid')
helper create --summary 'ZZ grandchild' --parent "$cuid" | tree
helper create --summary 'ZZ orphan' --parent 'no-such-uid' | jq -c '{ok, kind, error}' || true
helper toggle --href "$phref" --children | tree
helper delete --href "$phref" --cascade | tree
