# Development notes

These files are the design record from earlier versions. They are kept because
they explain *why* the helper works the way it does — the ETag writes, the
subtask model, the move away from Mailbox.org — not because they describe the
current code.

| File | What it covers |
| --- | --- |
| `planning.md` | goals, non-goals, architecture as first planned (v1) |
| `implementation.md` | module map and testing strategy (v1) |
| `progress.md` | milestone log up to v1.1.x |
| `install-checklist.md` | the fresh-machine walkthrough from the `pass`-only era |
| `migration/` | Mailbox.org → Radicale move, including the import script |

What changed since, in short (3.0.0):

- The connection moved out of `shell.json` into `~/.config/omarchy/caldav-tasks.json` (mode 600), with the password in the keyring when there is one and `pass` kept as an option. `scripts/caldav-tasks` gained `config show|set|test`, `lists` and `export`; `doctor` is now source-aware.
- The panel grew a settings view (`SettingsView.qml`), so nobody needs `omarchy bar set` to connect.
- `scripts/mirador-panel` reads the shared settings instead of duplicating the address.
- `scripts/calinator-mirror` writes tasks as all-day events for calinator (optional, off by default).

The current behaviour is documented in `README.md`; `CONTRIBUTING.md` has the
house rules and the tests.
