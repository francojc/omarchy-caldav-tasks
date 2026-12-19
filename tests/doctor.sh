#!/usr/bin/env bash
# Exercises `caldav-tasks doctor` against the real account: the happy path, then
# broken setups faked with flags/env so nothing on disk is changed.
set -uo pipefail
cd "$(dirname "$0")/.."
# Your list; override with TASKS_URL=… bash tests/doctor.sh
url=${TASKS_URL:-https://radicale.gerbil-matrix.ts.net/jerid/2658216984933289502/}
helper() { scripts/caldav-tasks "$@"; }

echo "== happy path =="
helper --url "$url" doctor </dev/null; echo "exit=$?"

echo; echo "== no collectionUrl =="
helper doctor </dev/null; echo "exit=$?"

echo; echo "== unknown collection, --json =="
helper --url "${url%/*/}/nope/" doctor --json \
  | jq -c '.ok, .suggestedUrl, (.checks[] | select(.status != "ok") | {id, detail, fix})'

echo; echo "== missing pass entry =="
helper --url "$url" --pass-entry SELFHOSTED/NOPE doctor </dev/null

echo; echo "== no password store =="
PASSWORD_STORE_DIR=/nonexistent helper --url "$url" doctor </dev/null
true
