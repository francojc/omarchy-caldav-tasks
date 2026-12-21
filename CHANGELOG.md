# Changelog

## 3.1.0 – 2026-12-21

### Added

- Switch between All and Today with `v`. See the last successful sync and stale status in the panel and bar tooltip.
- Open bilingual quick capture with `q` or the `capture` IPC action. Preview due dates, priorities and tags before saving. Recognize “today at 16:30” and “hoy a las 16:30” and flag unparsed scheduling phrases.
- Search with `/`, filter by `#category`, and edit CalDAV categories in Omarchy. Press `t` to move an open, non-recurring task to tomorrow while keeping its local time.
- Exercise conflicts, timeouts and lost write responses against a local DAV server in CI.

### Fixed

- Check the displayed task version in Omarchy and Mirador. Keep conflicting drafts for field-by-field review, omit unchanged fields and protect clipped text.
- Preflight cascade membership, write children first, report partial progress and require a refresh after uncertain failures without fresh data. Reject oversized collections.
- Coalesce Calinator exports after panel changes, including partial writes.

### Compatibility

- Helper updates, toggles and deletes require a strong `--etag`. Cascades also require a descendant version map on stdin.

## 3.0.1 – 2026-12-21

### Fixed

- A widget with no connection saved showed the *server unreachable* glyph and a tooltip claiming "0 open tasks", which read as "nothing installed". It now shows the settings glyph (󰒓) and says "Not connected yet — click to set up your task list"; an unreachable server gets its own tooltip.
- Opening the panel on a fresh install (no settings file, no `collectionUrl`) opens the connection form instead of an empty list, once per session.

### Docs

- README: the bar-icon legend and troubleshooting now cover a fresh install.

## 3.0.0 – 2026-12-21

Public release. The plugin is now installable and configurable by anyone with a CalDAV server, without a password store and without a command line.

### Added

- **Settings view**, opened from the gear in the panel or `,`: connection (where the password lives, server address, username, masked password with reveal, **Find my task lists**, **Save and test**), bar preferences (count, refresh, completed), terminal-app setup, and the setup check — in the panel, in place of `omarchy bar set` and hand-editing `pass`.
- **Credential sources**: the system keyring (`secret-tool`), the plugin's own settings file (mode 600), or `pass` entries. The password reaches the helper on **stdin** (`--password-stdin`), is tested before anything is written, and a failed test writes nothing. `tests/config_test.py` fails if a secret ever appears on argv.
- Helper: `config show` (secret redacted), `config set --url --username [--password-stdin] [--auth …] [--test]`, `config test`, `lists` (finds the server's VTODO collections), `export --to DIR`. The connection lives in `~/.config/omarchy/caldav-tasks.json` (atomic write, mode 600).
- `scripts/calinator-mirror`: writes open, dated tasks as all-day events into a vdir folder calinator reads as a read-only calendar. Opt-in (`calinatorMirror`, off by default), set up from the settings view.
- `LICENSE` (MIT), `CONTRIBUTING.md`, a CI workflow (offline tests on Python 3.9 and 3.12, helper compilation, manifest and translation checks), and `docs/dev/` for the design notes.

### Changed

- **Connection** moved out of `shell.json` into the settings file; `shell.json` keeps only what the bar shows (`badge`, `refreshMinutes`, `showCompleted`, `calinatorMirror`).
- `doctor` is **source-aware**: keyring checks for a keyring setup, a permissions check for a file setup, the `pass`/GPG battery only when `pass` is the source. Its fixes point at the settings view instead of printing `omarchy bar set …` and `pass insert …`.
- The mirador tile reads the same settings file: no address, username or pass entry in mirador's config any more (overrides still work, and `config` names another settings file).
- "Use this list" from the setup card opens the settings on the suggested list instead of writing `collectionUrl`.
- README rewritten for a public install; errors and tooltips no longer mention `pass` on every path.
- Spanish and English strings for everything new.

### Removed (BREAKING)

- The two hard-coded default `pass` entries. `userPassEntry` / `passwordPassEntry` now default to empty.
- `omarchy bar set … collectionUrl` as the only way to connect (it still works, as an override, for scripts and 2.x installs).

### Notes

- **2.x installs keep working**: with no settings file, the helper still reads `collectionUrl` and the two pass entries from `shell.json`, and the settings view pre-fills the form from them. Opening the settings once and pressing **Save and test** migrates the connection.
- Network behaviour is unchanged: HTTPS to the configured collection only, 20 s timeout, 8 MiB cap, ≤1000 tasks.

## 2.1.0 – 2026-12-19

### Added

- **Subtasks**, in the bar panel and the mirador tile. Tasks linked with `RELATED-TO` (as Tasks.org writes them) show indented under their parent with a `done/total` count; `h`/`←` folds (or jumps to the parent), `l`/`→` unfolds, `s` adds a subtask. Completing a parent with open subtasks asks whether to complete them too; deleting a parent deletes its subtasks.
- Helper: `parentUid` on every task (`RELATED-TO` bare or `RELTYPE=PARENT`; `RELTYPE=CHILD` applied to the child), `create --parent UID`, `toggle --children`, `delete --cascade` (deepest first, stops at the first conflict).
- `Model.treeRows` and `tree_rows` (mirador) with a shared fixture, `tests/fixtures/tree.json`, so both front ends order the tree the same way.

### Changed

- Panel hints wrap instead of being cut off. mirador rows reserve a two-column fold gutter.

## 2.0.0 – 2026-12-19

### Changed (BREAKING)

- Renamed to **CalDAV Tasks**: plugin id `jeridf.mailbox-tasks` → `jeridf.caldav-tasks`, repo `omarchy-mailbox-tasks` → `omarchy-caldav-tasks`, helper `scripts/mbx-tasks` → `scripts/caldav-tasks`. It installs as a new plugin; see *Upgrading from 1.x* in the README for the steps (bar entry, IPC target, mirador config).
- No default `collectionUrl` (it was a Mailbox.org URL). Unset, the helper returns a `setup` error and `doctor` says what to set.
- Default `pass` entries are now the author's own store paths (`SELFHOSTED/RADICALE_*`).
- mirador: `url` in `[plugins.config]` is required; suggested plugin id `tasks`; the test helper's env var is `MIRADOR_TASKS_HELPER`.

### Why

Mailbox.org (Open-Xchange) rewrites every task from its own model and drops `RELATED-TO`, so subtasks made in Tasks.org come apart. Self-hosted Radicale keeps them. This release is server-neutral groundwork; subtask display follows in 2.1.0.

### Changed

- `doctor` wording and fixes no longer mention Mailbox.org. The `/caldav/` fallback in collection discovery is gone (the parent-path search covers Radicale's `/<user>/<list>/`).
- `tests/doctor.sh` and `tests/live-crud.sh` take `TASKS_URL`; the mirador fake helper is `tests/fake-caldav-tasks`.

## 1.2.0 – 2026-12-10

### Added

- `scripts/mirador-panel`: the same tasks as a tile in the [mirador](https://github.com/jchultarsky/mirador) terminal dashboard (external panel protocol v1). Lists, adds, edits, completes, and deletes through `mbx-tasks`; never prompts for a GPG passphrase (`D` opens the setup check in a terminal instead); reports tasks turning overdue or arriving from elsewhere to mirador's Watch Log.
- `tests/mirador_panel_test.py` and `tests/fake-mbx-tasks`: offline protocol tests that drive the panel as mirador would and check every frame against the host's rules.

### Changed

- `scripts/release` also runs `tests/mirador_panel_test.py`.

## 1.1.1 – 2026-12-06

### Added

- `tests/ics_test.py`: offline tests for the helper's iCalendar code – folding (including multi-byte text), escaping, date and due-input parsing, `edit_vtodo` keeping alarms and unknown properties, `If-Match`/`If-None-Match` writes, and update/toggle/create against a fake server.
- `tests/model.test.mjs`: due-state edges (midnight, the 3-day window, year rollover), same-day sorting, and a check that the form's due validation accepts exactly what the helper accepts.
- `specs/install-checklist.md` for validating a fresh-machine install.

### Changed

- `scripts/release` also runs `tests/ics_test.py`.

## 1.1.0 – 2026-12-06

### Added

- `mbx-tasks doctor`: checks Python, `pass`, GnuPG, the password store, both `pass` entries, the GPG secret key, decryption, the Mailbox.org login, and the Tasks collection, in that order. Stops at the first failure with a specific fix; with a wrong collection URL it lists your task lists and prints the `omarchy bar set` command. `--json` for the panel.
- Setup checklist in the panel when a sync fails for an environment reason, with **Use this list** (`u`), **Check in terminal** (`t`), and **Check again** (`r`).
- New error kind `setup` when the configured collection doesn't exist.
- README: install-on-a-new-machine steps, setup-check table, error kinds, bar icons, development notes.
- `tests/doctor.sh`: read-only run of the happy path plus faked failures.
- English and Spanish strings for the setup checklist.

## 1.0.0 – 2026-12-06

### Added

- Bar widget with due/open count and overdue highlight.
- Keyboard panel: list, add, edit, complete, delete Mailbox.org tasks over CalDAV (VTODO), with ETag-safe writes.
- `pass`-based credentials, background refresh, English and Spanish strings.
- IPC: `toggle`, `open`, `close`, `refresh`, `add`.
