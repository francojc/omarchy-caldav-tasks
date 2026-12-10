# Mailbox.org Tasks

Omarchy bar widget + keyboard panel for the Tasks list in a Mailbox.org account, over CalDAV (VTODO). Lists, adds, edits, completes, and deletes tasks.

## Install on a new machine

The repo is private, so the machine needs an SSH key that GitHub accepts (`ssh -T git@github.com` should greet you).

```
omarchy plugin add git@github.com:francojc/omarchy-mailbox-tasks.git --section right
~/.config/omarchy/plugins/jeridf.mailbox-tasks/scripts/mbx-tasks doctor
```

`doctor` walks the requirements in order, stops at the first one that's missing, and prints the fix. Run it again after each fix until everything shows ✓. Run from a terminal, it also lets GPG ask for your passphrase, which unlocks `pass` for the session.

| # | Check | Typical fix on a fresh machine |
| --- | --- | --- |
| 1 | Python 3.9+ | Comes with Omarchy |
| 2 | `pass` installed | `omarchy-pkg-add pass` |
| 3 | GnuPG installed | Comes with `pass` |
| 4 | Password store at `~/.password-store` (or `$PASSWORD_STORE_DIR`) | Clone or copy your store |
| 5 | The two `pass` entries | Come with the store; otherwise `pass insert MAILBOX/MAILBOX_USER` and `pass insert MAILBOX/MAILBOX_CALDAV_PASSWORD` |
| 6 | GPG secret key for the store's `.gpg-id` | `gpg --import private-key.asc`, then `gpg --edit-key <id> trust` – do this one by hand |
| 7 | Credentials decrypt | Unlock GPG once (running `doctor` in a terminal does it) |
| 8 | Mailbox.org accepts the login | Check the password; with two-factor login, CalDAV may need an app password |
| 9 | Tasks collection exists | If the URL is wrong, `doctor` lists your task lists and prints the `omarchy bar set … collectionUrl …` command |

The panel does the same check on its own: when a sync fails for a reason the setup could explain, it shows the checklist instead of the task list, with buttons to use a suggested collection (`u`), run the check in a terminal (`t`), or check again (`r`).

Update later with `omarchy plugin update jeridf.mailbox-tasks`.

## How it works

- `scripts/mbx-tasks` – stdlib-only Python CalDAV client. Reads the username and password from `pass` (same entries as `~/.config/vdirsyncer/config`), so no secret lives in the plugin or on argv. Every call prints JSON and returns the fresh task list.
- `Panel.qml` – runs the helper with argv only (never a shell), validates and bounds what comes back (`Model.js`), and renders everything as plain text.
- Writes use `If-Match` ETags, so an edit never clobbers a change made elsewhere; on conflict the list refreshes and you retry. Edits change only the properties you touched, so other properties and VALARMs survive.
- Errors carry a kind: `auth`, `network`, `setup` (collection missing), `server`, `conflict`, `input`. Any kind except `conflict` and `input` makes the panel run `mbx-tasks doctor --json` in the background and show its checklist. Run that way, `doctor` never prompts (stdin is closed), so a locked GPG key fails fast instead of hanging the shell.
- "Check in terminal" runs `doctor` in `omarchy-launch-floating-terminal-with-presentation`. That command line goes through a shell, so the panel builds it only from settings that pass a strict pattern (an `https://` URL, plain `pass` entry names) and single-quotes every argument; anything else is refused with a message.
- "Use this list" writes the suggested `collectionUrl` into this widget's `shell.json` entry, the same way built-in panels save a setting.

## Use

| Where | Action |
| --- | --- |
| Bar: left click | Open/close panel |
| Bar: right click | Open straight into "New task" |
| Bar: middle click | Refresh |
| List: `j`/`k`, arrows | Move |
| List: `Space` / right-click / checkbox | Toggle done |
| List: `Enter`, `e`, click | Edit |
| List: `n`, `a` | New task |
| List: `x`, `Delete` | Delete (confirm with `y`/`Enter`, cancel `n`/`Esc`) |
| List: `d` | Show/hide completed |
| List: `r` | Refresh |
| Form: `Tab` | Next field |
| Form: `Enter` (title/due), `Ctrl+Enter` (notes) | Save |
| Form: `Esc` | Cancel |
| Setup checklist: `u` | Use the suggested task list |
| Setup checklist: `t` | Run the check in a terminal (unlocks GPG) |
| Setup checklist: `r` | Check again |

Bar icon: 󰝖 normal (red when something is overdue), 󰧠 can't reach the server yet, 󱦃 can't read the credentials from `pass`.

Due accepts `2026-12-31`, `2026-12-31 14:00` (local), `today`/`hoy`, `tomorrow`/`mañana`, `+3`; empty clears it.

IPC: `omarchy-shell jeridf.mailbox-tasks {toggle|open|close|refresh|add}`. A hotkey example for `~/.config/hypr/bindings.conf`:

```
bindd = SUPER SHIFT, T, Tasks, exec, omarchy-shell jeridf.mailbox-tasks toggle
```

## Mirador tile

`scripts/mirador-panel` shows the same list as a tile in [mirador](https://github.com/jchultarsky/mirador), using its [external panel protocol v1](https://github.com/jchultarsky/mirador/blob/main/docs/plugin-protocol.md). It runs `mbx-tasks` for every call, so credentials, ETags, and limits are the same as the bar panel's.

In `~/.config/mirador/config.toml` (the path must be absolute; mirador does not expand `~` in a plugin command):

```toml
[[plugins]]
id = "mailbox"
command = ["python3", "-I", "/home/jeridf/.config/omarchy/plugins/jeridf.mailbox-tasks/scripts/mirador-panel"]

[plugins.config]          # all optional
refresh_minutes = 15      # 0 = only at start and on r
show_completed = false
watch = true              # overdue / arriving-from-elsewhere events go to the Watch Log
# url, user_entry, pass_entry: same defaults as the bar widget
```

Then put `{ widget = "mailbox", width = 34 }` in `[layout]` (e.g. in place of `todo`).

| Key | Action |
| --- | --- |
| `j`/`k`, arrows, `g`/`G`, PgUp/PgDn | Move |
| `Space`, right-click, click the box | Toggle done |
| `Enter`, `e` | Edit |
| `n`, `a` | New task |
| `x`, `Delete` | Delete (`y`/`n`) |
| `d` | Show/hide completed |
| `r` | Refresh |
| `D` | Setup check in a floating terminal (unlocks GPG) |
| Form: `Tab`/`Shift+Tab` | Next/previous field |
| Form: `Enter` | Save |
| Form: `Esc` | Cancel |
| Form: `Alt+Enter` | New line in notes |
| Form priority: `←`/`→`/`Space` | Change |

While the form is open the tile captures input, so typing `q` or `t` goes into the title instead of quitting or opening the theme picker. The helper runs with `--pinentry-mode=error`, so a locked GPG key shows a message in the tile instead of a passphrase prompt drawing over the dashboard.

## Settings (shell.json entry)

| Key | Default | Notes |
| --- | --- | --- |
| `badge` | `due` | `due` = overdue + today, `open` = all open, `none` |
| `refreshMinutes` | `15` | Background sync for the bar count; `0` = only when the panel opens |
| `showCompleted` | `false` | Initial state of the completed toggle |
| `collectionUrl` | `https://dav.mailbox.org/caldav/MzU/` | Your Tasks collection |
| `userPassEntry` / `passwordPassEntry` | `MAILBOX/MAILBOX_USER` / `MAILBOX/MAILBOX_CALDAV_PASSWORD` | `pass` entries |

Network: HTTPS to the configured collection only, 20 s timeout, 8 MiB response cap, ≤1000 tasks.

## Limits

- Recurring tasks (RRULE) are toggled as a single item; no next-occurrence rollover.
- Subtasks, categories, and start dates are kept but not shown or edited.
- If GPG is locked, the bar shows a key icon; press `t` in the panel (or run `doctor` in a terminal), then refresh.

## Development

The shell reloads the plugin when a file changes, but new IPC functions and some `Panel.qml` changes only load after `omarchy restart shell`. `omarchy agent look plugin ~/.config/omarchy/plugins/jeridf.mailbox-tasks` renders the bar widget and lists QML errors without touching the running bar.

See `CHANGELOG.md` for versions.

### Releasing

Versions follow semver; each release is an annotated tag `vX.Y.Z` on `main`.

1. Add a `## X.Y.Z – YYYY-MM-DD` section to `CHANGELOG.md` (leave it uncommitted or commit it, either works).
2. `scripts/release X.Y.Z` – bumps `manifest.json`, runs the two offline test files (not `doctor.sh` or `live-crud.sh` – run those by hand when CalDAV or setup code changed), commits `chore(release): X.Y.Z`, and tags `vX.Y.Z` with the changelog section as the tag message.
3. `scripts/release X.Y.Z --push` does the same, then pushes `main` and the tag and creates the GitHub release.

## Tests

```
node tests/model.test.mjs      # offline: Model.js, plus due-input parity with the helper
python3 -I tests/ics_test.py   # offline: iCalendar helpers, edits, conditional writes
python3 -I tests/mirador_panel_test.py  # offline: mirador protocol, with a fake helper
bash tests/doctor.sh           # setup check: happy path + faked failures, read-only
bash tests/live-crud.sh        # creates + deletes a "ZZ plugin test" task on the server
```
