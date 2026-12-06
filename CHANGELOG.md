# Changelog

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
