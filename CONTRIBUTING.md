# Contributing

Thanks for looking. This is an Omarchy shell plugin, not a standalone app: the
bar widget and its panel run inside `omarchy-shell` (Quickshell), and the
CalDAV work happens in a stdlib-only Python helper beside them.

## Layout

| Path | What it is |
| --- | --- |
| `manifest.json` | plugin id, version, bar-widget entry point, settings schema |
| `BarWidget.qml` | the bar icon, its count, the IPC handlers |
| `Panel.qml` | the panel: list, task form, delete confirmation, setup check |
| `SettingsView.qml` | the settings surface (connection, bar, terminal apps, checks) |
| `Model.js` | pure helpers shared by the panel and the tests (no Qt types) |
| `PlainText.qml` | every label, always plain text (task titles come off the server) |
| `scripts/caldav-tasks` | CalDAV VTODO client, stdlib only, JSON on stdout |
| `scripts/mirador-panel` | mirador external-panel adapter |
| `scripts/calinator-mirror` | writes tasks as all-day events for calinator |
| `tests/` | offline tests (plus two read-only/live scripts) |
| `docs/dev/` | design notes, planning and progress from earlier versions |

## Running it while you change it

The plugin lives in `~/.config/omarchy/plugins/` and the shell reloads it when
a file changes. A few changes (new IPC, some `Panel.qml` edits) need a full
`omarchy restart shell`. To look at the widget without touching the bar:

```bash
omarchy plugin validate .
omarchy agent look plugin .
```

## Tests

Everything that can run offline runs in CI, and `scripts/release` runs the
same set:

```bash
node tests/model.test.mjs
python3 -I tests/ics_test.py
python3 -I tests/config_test.py
python3 -I tests/mirador_panel_test.py
python3 -I tests/calinator_mirror_test.py
```

Two more scripts touch real things and are run by hand:

```bash
bash tests/doctor.sh      # read-only: the setup check, with faked failures
bash tests/live-crud.sh   # creates and deletes a "ZZ plugin test" task
```

## House rules

- **No secret on argv, ever.** Passwords reach the helper on stdin
  (`--password-stdin`); `tests/config_test.py` fails if one shows up in an
  argument list.
- **argv, never a shell.** The panel runs the helper with an argument list;
  strings that must reach a shell command line are pattern-checked first
  (`Model.safeUrl`, `Model.safeEntry`, `Model.shellQuote`).
- **Bound and type everything from the server** before QML sees it
  (`Model.sanitizeTasks`, `Model.parseDoctor`, `Model.parseConfig`, …).
- **Plain text only.** Bind server text to `PlainText` or `Text.PlainText`.
- **Python is stdlib only**, 3.9 or newer.
- **Strings live in `i18n/`** (`en.json` is the source; add other languages one
  file at a time — anything missing falls back to English).

## Pull requests

Conventional commit messages (`feat(panel): …`, `fix(helper): …`). If the helper
or its setup code changed, run `tests/doctor.sh` and, when a server is handy,
`tests/live-crud.sh` before you open the PR. Mention which CalDAV server you
tested against; the code aims to be server-neutral, and reports from Radicale,
Nextcloud, Fastmail and iCloud app passwords are all useful.

Releases are tagged `vX.Y.Z` from `main` with `scripts/release`; the maintainer
does that.
