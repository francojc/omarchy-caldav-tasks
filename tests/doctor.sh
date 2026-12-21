#!/usr/bin/env bash
# Exercises `caldav-tasks doctor` and `config` read-only: the pass path, a
# settings file, and broken setups faked so nothing on disk is changed (the
# only file written is a throwaway one under $tmp).
set -uo pipefail
cd "$(dirname "$0")/.."
# Your list, e.g. TASKS_URL=https://server.example/user/tasks/ bash tests/doctor.sh
url=${TASKS_URL:-}
if [[ -z $url ]]; then
  echo "Set TASKS_URL (and TASKS_USER / TASKS_PASS if you read the login from pass); skipping."
  exit 0
fi
helper() { scripts/caldav-tasks "$@"; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

echo "== happy path (pass entries from the flags) =="
helper --url "$url" --user-entry "${TASKS_USER:-caldav/user}" \
  --pass-entry "${TASKS_PASS:-caldav/password}" doctor </dev/null; echo "exit=$?"

echo; echo "== nothing saved =="
CALDAV_TASKS_CONFIG="$tmp/none.json" helper doctor </dev/null; echo "exit=$?"

echo; echo "== settings file with no password =="
printf '%s\n' "{\"version\":1,\"url\":\"$url\",\"username\":\"me\",\"auth\":\"file\"}" > "$tmp/bare.json"
chmod 600 "$tmp/bare.json"
CALDAV_TASKS_CONFIG="$tmp/bare.json" helper doctor --json </dev/null \
  | jq -c '.ok, (.checks[] | select(.status != "ok") | {id, detail, fix})'

echo; echo "== unknown collection, --json =="
helper --url "${url%/*/}/nope/" --user-entry "${TASKS_USER:-caldav/user}" \
  --pass-entry "${TASKS_PASS:-caldav/password}" doctor --json </dev/null \
  | jq -c '.ok, .suggestedUrl, (.checks[] | select(.status != "ok") | {id, detail, fix})'

echo; echo "== a config file holds no secret for a pass setup =="
printf '%s\n' "{\"version\":1,\"url\":\"$url\",\"auth\":\"pass\",\"pass\":{\"user\":\"${TASKS_USER:-caldav/user}\",\"password\":\"${TASKS_PASS:-caldav/password}\"}}" > "$tmp/pass.json"
chmod 600 "$tmp/pass.json"
CALDAV_TASKS_CONFIG="$tmp/pass.json" helper config show | jq -c '{ok, auth, url, keyringAvailable}'

echo; echo "== no password store =="
PASSWORD_STORE_DIR=/nonexistent helper --url "$url" --user-entry caldav/nope \
  --pass-entry caldav/nope doctor </dev/null; echo "exit=$?"

true
