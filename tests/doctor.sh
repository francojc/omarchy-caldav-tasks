#!/usr/bin/env bash
# Exercises `mbx-tasks doctor` against the real account: the happy path, then
# broken setups faked with flags/env so nothing on disk is changed.
set -uo pipefail
cd "$(dirname "$0")/.."
helper=scripts/mbx-tasks

echo "== happy path =="
"$helper" doctor </dev/null; echo "exit=$?"

echo; echo "== calendar instead of tasks (suggests the Tasks list) =="
"$helper" --url https://dav.mailbox.org/caldav/Y2FsOi8vMC8zMg/ doctor </dev/null; echo "exit=$?"

echo; echo "== unknown collection, --json =="
"$helper" --url https://dav.mailbox.org/caldav/nope/ doctor --json \
  | jq -c '.ok, .suggestedUrl, (.checks[] | select(.status != "ok") | {id, detail, fix})'

echo; echo "== missing pass entry =="
"$helper" --pass-entry MAILBOX/NOPE doctor </dev/null

echo; echo "== no password store =="
PASSWORD_STORE_DIR=/nonexistent "$helper" doctor </dev/null
true
