# CalDAV Tasks – reliability patch and workflow roadmap

## Context

Starting from 3.0.1, protect edits shared between Omarchy, Mirador and Tasks.org before adding workflow features. Preserve the previous release plan in `PLAN.md`.

## Approach

Separate a proposed 3.0.2 patch from later feature work. After approval implement and test only the patch, leaving local changes uncommitted and untagged. Both editors retain conflicting drafts for explicit review, without automatic merging. Later phases are plan-only, Omarchy first, with Mirador feature parity deferred. Keep the Python helper dependency-free.

## Files to modify

Patch: `scripts/caldav-tasks` (conditional operations and JSON results), `Model.js`, `Panel.qml`, `scripts/mirador-panel` (snapshots, review and recovery), `i18n/en.json`, `i18n/es.json`, `tests/{ics_test.py,model.test.mjs,mirador_panel_test.py,fake-caldav-tasks,live-crud.sh}`, `README.md` and `CHANGELOG.md` (unreleased). Update test callers for the new version checks. Keep `manifest.json` at 3.0.1 until release.

## Reuse

Use `fetch`, `put`, `edit_vtodo`, `descendants` and `main` in `scripts/caldav-tasks`. `Model.js` already has `sanitizeTasks`, mutation argument builders and `parseResult`. Extend `Panel.qml`’s `openForm`, `finish`, `applyToggle`, watchdog and `runMirror`, plus Mirador’s `sanitize`, `open_form`, `save_form` and result handling. Reuse `FakeServer` and `Store` in `tests/ics_test.py`.

## Steps

### 3.0.2 – reliability patch

- [x] Preserve the original strong ETag and editable field snapshot when opening a form in both clients. Pass the expected version through the helper, reject mismatches before writing and use `If-Match` to catch races after GET. Never silently fall back to unconditional writes for missing or weak validators. Keep create-only protection.
- [x] Compare against initial form values, send only changed fields, distinguish clearing from omission and skip unchanged saves. Preserve raw priority, time zone, alarms and long text on unrelated edits. Flag clipped text and prevent accidental replacement.
- [x] Retain drafts on conflict in both clients. Show draft vs fresh values; allow discard or explicit reapplication of selected changes to the reviewed version. If deleted or refresh fails, retain text for copying, not a blind retry.
- [x] Guard single toggles and deletes with the displayed version too. Freeze cascade membership and versions at confirmation, pass a bounded snapshot via stdin, and preflight against a fresh list. Detect overflow beyond the 1,000-task cap rather than treating a truncated tree as complete. Reject changed scope before starting; keep deepest-first deletion and complete children before parent so unfinished work stays visible.
- [x] Extend JSON results with confirmed progress, failure and refresh status. Stop on first failed operation; preserve the original error if reloading also fails. Replace optimistic UI state with fresh data or mark it stale and disable retries until refreshed. Treat watchdog timeouts as unknown outcomes. Reconfirm remaining work from fresh state, never replay a toggle. CalDAV cannot guarantee atomic multi-task writes.
- [x] Queue a debounced Calinator run after successful panel changes or partial writes, preserving list refresh and manual triggers. If `mirrorProc` is busy, retain one pending run. Respect opt-out and report mirror failures separately.

### Later phases
Ship each independently after the patch. Each phase includes English and Spanish UI strings, keyboard help, docs and regression tests. Phase 1 gates later writes; phase 4 extends phase 3’s parser.

- [x] **1 – Reliable synchronization.** Add a local scripted DAV test server in `tests/` and wire it into `.github/workflows/ci.yml`. Exercise `scripts/caldav-tasks` over HTTP, including 412s, timeouts and lost responses after writes. Surface last successful sync and stale status in `Panel.qml` and `BarWidget.qml`. Gate: a second client’s edit survives, drafts remain recoverable and reconnect reconciles without duplicate creates. No offline write queue.
- [x] **2 – Today.** Add a Today/All switch in `Panel.qml` using `Model.js`’s `dueState`, `treeRows` and `counts`. Keep All as default. Group open overdue and due-today tasks, showing parent context without counting it twice. Gate: matches badge counts across midnight, timed deadlines, folded branches and completed parents.
- [x] **3 – Quick capture.** Add a dedicated capture IPC action in `BarWidget.qml` without changing `add`. Build a one-line entry and preview in `Panel.qml`; parse trailing English/Spanish date, time and priority tokens in `Model.js` using existing due validation and helper creation. Gate: `Grade papers tomorrow 14:00 !high` and `Revisar mañana 14:00 !alta` preview correctly; ambiguous text stays literal and Esc writes nothing.
- [x] **4 – Search and categories.** Add `/` search over title, notes and categories within the active view. Extend `scripts/caldav-tasks` for escaped, repeated `CATEGORIES` values, `Model.js` for `#tag` filters and capture tokens, and `Panel.qml` for editing. Gate: category round-trips preserve unrelated fields, accented searches work and clearing search restores selection.
- [x] **5 – One-keystroke rescheduling.** Bind an unused list-only key such as `t` to set the selected open task due tomorrow in local time. Reuse `Model.js` and the patch’s guarded due-only update in `Panel.qml` and `scripts/caldav-tasks`. Keep local time for timed tasks; undated tasks become all-day. Skip recurring tasks until recurrence is supported. Gate: test DST, month boundaries, conflicts and selection when the row leaves Today.

## Verification

- [x] Run `node tests/model.test.mjs`, all four `python3 -IB tests/*_test.py` suites individually, `omarchy plugin validate .` and `git diff --check`. Check translation key parity.
- [x] Add tests for stale and missing ETags, 412 after GET, remote deletion, repeated conflict on retry, no-op saves, explicit clears, clipped notes, nonstandard priority and unchanged TZID. Assert no unintended PUT or DELETE.
- [x] Simulate membership changes, cap overflow, partial completion/deletion, failed refresh and timeouts. Verify accurate progress or unknown status and safe recovery in both editors.
- [x] Use the fake helper in an isolated plugin preview and Mirador fixtures to review draft recovery, keyboard navigation and error states. With a stub mirror, check create/edit/toggle/delete, rapid writes during a running export, opt-out and failure. No live CRUD, personal calendar exports, commits or releases.
