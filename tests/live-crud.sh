#!/usr/bin/env bash
# Live round trip against the real collection: creates a "ZZ plugin test"
# task, edits, toggles, clears fields, checks input rejection, deletes it.
set -euo pipefail
cd "$(dirname "$0")/.."
helper=scripts/mbx-tasks

show() {
  jq -c '[.ok, .error, (.tasks[]? | select(.summary | startswith("ZZ")) | {summary, description, done, dueDate, dueTime, priority})]'
}

"$helper" create --summary 'ZZ plugin test; a,b' --description $'line1\nline2' --due tomorrow --priority 1 | show
href=$("$helper" list | jq -r '.tasks[] | select(.summary | startswith("ZZ")) | .href')
echo "href: $href"
"$helper" update --href "$href" --summary 'ZZ edited ñ' --due '2026-12-24 14:30' --priority '' | show
"$helper" toggle --href "$href" | show
"$helper" toggle --href "$href" | show
"$helper" update --href "$href" --due '' --description '' | show
"$helper" update --href "$href" --due 'garbage' | jq -c '{ok, kind, error}' || true
"$helper" delete --href '/caldav/OTHER/x.ics' | jq -c '{ok, kind, error}' || true
"$helper" delete --href "$href" | show
