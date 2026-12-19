# Tasks plugin – subtasks (via Radicale), rename to `jeridf.caldav-tasks`

## Context

Plugin: `~/.config/omarchy/plugins/jeridf.mailbox-tasks/` (v1.2.0, repo `francojc/omarchy-mailbox-tasks`). Goal: show the Tasks.org parent → subtask relationship in the bar panel and the mirador tile.

### Why the plugin alone can't do it

- Tasks.org stores a subtask as `RELATED-TO;RELTYPE=PARENT:<parent UID>` on the child VTODO (RFC 5545).
- Read-only REPORT on the live Mailbox.org collection (2026-12-18): 37 VTODOs, all `PRODID:Open-Xchange`, **0 with `RELATED-TO`**, no `X-` props at all. Open-Xchange rebuilds each task from its own model and drops what it doesn't store.
- Tasks.org maintainer, tasks/tasks#695: "OpenXchange (and by extension mailbox.org) does not support CalDAV subtasks". You've seen the same thing: subtasks come apart after a sync.
- So the link never reaches the server. Fix: move the task list to a server that keeps it.

### Decisions (from Q&A)

| Topic | Decision |
| --- | --- |
| Backend | Self-hosted Radicale, Docker Compose on Proxmox CT 111 |
| Access | Tailscale only; HTTPS via the existing TSDProxy on CT 111 (`core-services.gerbil-matrix.ts.net`), set up with Docker labels |
| Migration | Move tasks in Tasks.org on the phone (no script); Mailbox.org list stays as an archive until verified |
| Plugin identity | Full rename → `jeridf.caldav-tasks`, repo `francojc/omarchy-caldav-tasks` |
| Subtask scope | Indented display + progress, add subtask, collapse/expand, cascade delete/complete |
| Surfaces | Bar panel **and** mirador tile |

## Approach

Four phases, each one reversible and shippable on its own. Phase 1 is a go/no-go gate.

1. **Server** – Radicale on CT 111 behind TSDProxy, reachable at `https://radicale.gerbil-matrix.ts.net/`. WARN: TSDProxy gives each container its own tailnet node named after `tsdproxy.name`, so the URL is `radicale.…`, not `core-services.…`. Change the label if you want a different name.
2. **Gate** – check that `RELATED-TO` survives a round trip (Tasks.org → Radicale → plugin helper), then move the tasks.
3. **Rename + server-neutral** – `jeridf.caldav-tasks` v2.0.0 (breaking: new id/path). No subtask code yet, so the rename diff stays reviewable.
4. **Subtasks** – v2.1.0: parse → tree → render in both front ends, then add-subtask, collapse, cascade.

### Subtask design (Phase 4)

- **Helper (`scripts/mbx-tasks`)**
  - `task_from_ics()` uses `props.setdefault`, which keeps only the first instance of each property. Collect every `RELATED-TO` line separately: if `RELTYPE` is missing or `PARENT`, the value is `parentUid` (first one wins); if it's `CHILD`, record it as a reverse link (rare, but cheap to support).
  - Emit `parentUid` (≤200 chars). `uid` is already emitted.
  - `create --parent UID`: writes `RELATED-TO;RELTYPE=PARENT:` + `escape(uid)`. Before writing, check that UID is in the current list (one REPORT); otherwise `input` error.
  - `toggle --href H --children`: when completing, also complete the open descendants. Reopening never cascades.
  - `delete --href H --cascade`: work out the descendants from a fresh list (the helper does this, so the UI never passes a list of hrefs), then delete leaves first, each with `If-Match`. Stop at the first conflict and return the refreshed list with `kind: conflict`.
  - Edits and toggles already keep `RELATED-TO` (`edit_vtodo` only touches the properties it names). Covered by a new test.
- **Model (`Model.js`)**
  - `sanitizeTasks`: keep `uid` and `parentUid`, both strings capped at 200 characters.
  - New `treeRows(tasks, showDone, collapsed)` → `[{task, depth, childCount, childDone, hasChildren, collapsed}]`:
    - Roots use the existing `sortTasks` comparator, and each parent's children use it too.
    - Orphans (parent missing or in another list) become roots. A visited set guards against cycles. Indentation stops growing past depth 4.
    - When completed tasks are hidden, a done parent that still has open children stays in the list as dimmed context, so the subtasks aren't orphaned visually.
  - `counts()` doesn't change: every task counts, including subtasks.
  - `saveArgs(href, form, parentUid)` adds `--parent` when creating a subtask.
- **Panel (`Panel.qml`)**
  - `visible_` becomes `Model.treeRows(...)`. The delegate reads `modelData.task`, indents by `depth * Style.space(18)`, puts a chevron (󰅂/󰅀) before the checkbox on parents, and shows a `2/5` badge in `meta`.
  - `property var collapsed: ({})`, keyed by UID, kept in memory only. `h`/`←` collapses or jumps to the parent, `l`/`→` expands. `onMoveRequested` already passes `dx`.
  - `s`, or a new row button, opens the form with a "Subtask of: …" line.
  - Completing a parent that has open subtasks asks inline (same pattern as the delete confirmation): `y` completes them all, `n` completes only the parent, `Esc` cancels.
  - The delete confirmation reads "Delete “X” and N subtasks?" and runs `--cascade`. This matches how Tasks.org deletes.
- **Mirador (`scripts/mirador-panel`)**
  - The same steps in Python: `sanitize` keeps `uid`/`parentUid`, `tree_rows()` mirrors `treeRows`, and `render_list` indents with `"  " * depth` plus a `▸`/`▾` marker and an `n/m` count.
  - Keys: `h`/`l`/`Left`/`Right` and `s`. List mode doesn't use any of them yet. Same confirmations, and the frame `bindings` gain the new keys.
  - Parity: a shared fixture `tests/fixtures/tree.json` with an expected order, checked by both `model.test.mjs` and `mirador_panel_test.py`.

### Rename design (Phase 3)

- `manifest.json` id/name, `moduleName`/`ipcTarget` in `BarWidget.qml` and `Panel.qml`, plus i18n strings ("Syncing with mailbox.org…" → "Syncing tasks…", and the same for errors). The doctor's wording and `fix` hints (`omarchy bar set jeridf.caldav-tasks …`, and "mailbox.org" → "the server").
- Defaults: `collectionUrl` drops the Mailbox.org default (empty, so the doctor guides setup). The `pass` entries default to `SELFHOSTED/RADICALE_USER` / `SELFHOSTED/RADICALE_PASS`, matching the existing `SELFHOSTED/NAVIDROME_*` pattern.
- Doctor collection discovery: the parent-path search already works for Radicale (`/<user>/<uuid>/` → `/<user>/`), so the hard-coded `/caldav/` fallback can go. Optional: `/.well-known/caldav` → `current-user-principal` → `calendar-home-set`.
- Helper filename `mbx-tasks` → `caldav-tasks`. The User-Agent string changes too.
- Repo: `gh repo rename omarchy-caldav-tasks` (GitHub keeps a redirect). Locally: `omarchy plugin remove jeridf.mailbox-tasks`, then `omarchy plugin add git@github.com:francojc/omarchy-caldav-tasks.git --section right`.
- Outside the repo: the `~/.config/omarchy/shell.json` entry (lines 56–57), `~/.config/mirador/config.toml` (lines 76, 131–136: id, command path, comment), and the hypr binding if you add one (none found).

## Files to modify

| File | Phase | Change |
| --- | --- | --- |
| CT 111: `radicale/compose.yaml`, `radicale/config/config`, `radicale/config/users` | 0 | New (Proxmox agent, via the prompt) |
| `manifest.json`, `BarWidget.qml`, `i18n/en.json`, `i18n/es.json` | 3, 4 | Id/strings; new subtask strings |
| `scripts/mbx-tasks` → `scripts/caldav-tasks` | 3, 4 | Rename/neutral doctor; `parentUid`, `--parent`, `--children`, `--cascade` |
| `Model.js` | 4 | `sanitizeTasks`, `treeRows`, `saveArgs` |
| `Panel.qml` | 3, 4 | Id; tree delegate, collapse, `s`, confirmations |
| `scripts/mirador-panel` | 3, 4 | Helper path/strings; tree, keys, confirmations |
| `tests/*` (+ `tests/fixtures/tree.json`) | 3, 4 | Renamed paths; tree/RELATED-TO/cascade tests |
| `README.md`, `CHANGELOG.md`, `specs/*.md` | 3, 4 | Docs; remove "Subtasks … not shown" limit and the "Deferred or Cut" entry |
| `~/.config/omarchy/shell.json`, `~/.config/mirador/config.toml` | 3 | New id/path/settings |

## Reuse

- `scripts/mbx-tasks`: `edit_vtodo()` (keeps `RELATED-TO` on edit/toggle), `split_prop()`/`param()` (parse `RELTYPE`), `escape()`, `fetch()`/`put()`/`quoted()` (ETag writes), `list_tasks()` (fresh list for cascade/descendants), `Fail` kinds.
- `Model.js`: `sortTasks` comparator (reuse it per sibling group rather than re-implementing), `clampIndex`, `counts`.
- `Panel.qml`: the delete-confirmation block and `confirmHref` key flow (pattern for the complete-children prompt), `meta` Row (progress badge), `onMoveRequested(dx, dy)`.
- `scripts/mirador-panel`: `sort_tasks`, `fit`/`pad`/`span`, `mode == "confirm"` flow.
- Tests: `tests/fake-mbx-tasks` (fake helper for mirador tests), the due-input parity pattern in `model.test.mjs`.

## Steps

Effort is sized in agent work: **S** is one short session of a few edits plus a test run, **M** is one focused session with a full test pass, and **L** is several sessions with checkpoints. Steps marked *(you)* need your hands: the server, the phone, or credentials.

### Phase 0 – Radicale on CT 111 (you; agent: S, prompt in `plans/radicale-ct111-prompt.md`)

- [ ] *(you)* Give `plans/radicale-ct111-prompt.md` to the Proxmox-host agent; create the `users` line with the bcrypt command it hands you.
- [ ] *(you)* Attach the service to the Docker network your other TSDProxy-fronted services use, if they share one (the prompt tells the agent to detect this).
- [ ] *(you)* Check `https://radicale.gerbil-matrix.ts.net/` from the laptop and the phone: the Radicale login page should load over valid TLS.
- [ ] *(you)* `pass insert SELFHOSTED/RADICALE_USER` and `SELFHOSTED/RADICALE_PASS`.
- [ ] *(you)* Backups: make sure CT 111's `vzdump` schedule covers `radicale/data` (plain `.ics` files).

### Phase 1 – Gate: RELATED-TO round trip (you + agent: S)

- [ ] Tasks.org: add a CalDAV account at the tailnet URL and create a list "Tasks".
- [ ] Create a parent with 2 subtasks, sync, pull to refresh, and confirm they **stay nested**.
- [ ] Laptop: `scripts/mbx-tasks --url <radicale list url> --user-entry SELFHOSTED/RADICALE_USER --pass-entry SELFHOSTED/RADICALE_PASS list`, then a raw GET of a child `.ics` to confirm `RELATED-TO;RELTYPE=PARENT:<uid>`.
- [ ] Edit and toggle a child with the current helper, then confirm `RELATED-TO` is still there and Tasks.org still nests it.
- [ ] **No-go:** if the link is lost, stop and revisit the backend choice.
- [ ] Migrate: in Tasks.org, move the open tasks (and the done ones you want) from the Mailbox.org list to the Radicale list. Leave the Mailbox.org account untouched as an archive for a few weeks.

### Phase 3 – Rename to `jeridf.caldav-tasks`, v2.0.0 (agent: M; local swap: you)

- [ ] Branch `feat/rename-caldav`. Rename the id, module/IPC names, helper file, User-Agent, and strings, and make the doctor wording/hints server-neutral. Drop the `/caldav/` fallback.
- [ ] New defaults: empty `collectionUrl`, `SELFHOSTED/RADICALE_*` entries.
- [ ] Update the tests' paths and strings. Run all three offline test files.
- [ ] README/specs/CHANGELOG (`2.0.0`, with a **BREAKING** note on the id/path and migration steps).
- [ ] `gh repo rename omarchy-caldav-tasks`, then `scripts/release 2.0.0 --push`.
- [ ] Local swap: remove the old plugin, add the new one, set `collectionUrl` and the entries with `omarchy bar set jeridf.caldav-tasks …`, update `config.toml` for mirador, `omarchy restart shell`, and run `doctor` until everything shows ✓.

### Phase 4 – Subtasks, v2.1.0 (agent: L, checkpoints after the helper, Model.js, Panel.qml, and mirador steps)

- [ ] Helper: parse `RELATED-TO` and emit `parentUid`. Tests in `ics_test.py`: PARENT, no RELTYPE, CHILD, several RELATED-TO lines, SIBLING ignored, and the link surviving `edit_vtodo`.
- [ ] Helper: `create --parent`, `toggle --children`, `delete --cascade`. Tests use a fake `Dav` (the pattern in `ics_test.py`): leaves deleted first, stop on conflict, unknown parent → `input`.
- [ ] `Model.js`: `sanitizeTasks` fields, `treeRows`, `saveArgs` parent. Tests: nesting, sibling order, orphans, cycles, depth cap, hidden-done context parent, collapse.
- [ ] `tests/fixtures/tree.json` and parity checks in both test files.
- [ ] `Panel.qml`: tree delegate (indent, chevron, badge), `collapsed` state + `h`/`l`/arrows, `s` + "Subtask of" form line, complete-children prompt, cascade delete text. Update the hints strings (en/es).
- [ ] `scripts/mirador-panel`: `sanitize`, `tree_rows`, indent rendering, keys, confirmations, bindings. Tests in `mirador_panel_test.py`.
- [ ] `omarchy agent look plugin ~/.config/omarchy/plugins/jeridf.caldav-tasks`: no QML errors.
- [ ] Docs: README keys tables (panel and mirador), remove the subtasks limit, update specs. CHANGELOG `2.1.0`, then `scripts/release 2.1.0 --push`.

## Verification

- Offline: `node tests/model.test.mjs`, `python3 -I tests/ics_test.py`, `python3 -I tests/mirador_panel_test.py`, all green (the release script runs the first two).
- `bash tests/doctor.sh` against Radicale (happy path plus faked failures). Adapt `tests/live-crud.sh` to create a parent and a subtask, check `parentUid` in `list`, cascade-delete, and check that both are gone.
- End to end with the phone:
  - [ ] A subtask made in Tasks.org shows indented under its parent in the panel and in mirador, with the right `n/m` count.
  - [ ] A subtask made with `s` in the panel shows nested in Tasks.org after a sync.
  - [ ] Completing the parent → `y` completes its children everywhere; `n` completes only the parent.
  - [ ] Deleting the parent removes its children on the phone as well.
  - [ ] Collapse/expand works and survives a refresh during the session.
  - [ ] Editing a child's title/due date in the panel keeps it nested in Tasks.org.
- Rollback: Phase 3/4 → `omarchy plugin add` the old repo tag `v1.2.0` (old id). Data → the Mailbox.org list is still intact.

## Risks and tradeoffs

- **Tailscale-only:** the phone syncs only when Tailscale is connected. Tasks.org queues changes offline, so this is fine with always-on Tailscale.
- **Self-hosting:** uptime and backups are now yours. Radicale stores plain `.ics` files, so a restore is just copying files.
- **Rename:** it's a one-time breaking change (bar entry, mirador config). Doing it before Phase 4 keeps that diff separate.
- **Cascade semantics:** delete cascades without a choice (it matches Tasks.org); complete asks first. WARN: assumption, tell me if you want a choice for delete too.
- **Done-parent context row:** shown dimmed when completed tasks are hidden. Alternative: promote the open children to roots. Easy to flip later.

## Appendix A – Radicale stack for CT 111

Moved to a ready-to-paste prompt for the Proxmox-host agent: `plans/radicale-ct111-prompt.md`.
