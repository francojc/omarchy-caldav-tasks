# CalDAV Tasks

Omarchy bar widget + keyboard panel for a CalDAV task list (VTODO). Lists, adds, edits, completes, and deletes tasks. Built and tested against [Radicale](https://radicale.org) with [Tasks.org](https://tasks.org) on Android; any CalDAV server that stores VTODOs as written should work.

Until 2.0.0 this was `jeridf.mailbox-tasks` for Mailbox.org. Mailbox.org (Open-Xchange) drops subtask links (`RELATED-TO`), which is why it moved; see *Upgrading from 1.x* below.

## Install on a new machine

The repo is private, so the machine needs an SSH key that GitHub accepts (`ssh -T git@github.com` should greet you).

```
omarchy plugin add git@github.com:francojc/omarchy-caldav-tasks.git --section right
omarchy bar set jeridf.caldav-tasks collectionUrl https://<server>/<user>/<list>/
~/.config/omarchy/plugins/jeridf.caldav-tasks/scripts/caldav-tasks --url https://<server>/<user>/<list>/ doctor
```

`doctor` walks the requirements in order, stops at the first one that's missing, and prints the fix. Run it again after each fix until everything shows ✓. Run from a terminal, it also lets GPG ask for your passphrase, which unlocks `pass` for the session.

| # | Check | Typical fix on a fresh machine |
| --- | --- | --- |
| 1 | Python 3.9+ | Comes with Omarchy |
| 2 | `pass` installed | `omarchy-pkg-add pass` |
| 3 | GnuPG installed | Comes with `pass` |
| 4 | Password store at `~/.password-store` (or `$PASSWORD_STORE_DIR`) | Clone or copy your store |
| 5 | The two `pass` entries | Come with the store; otherwise `pass insert SELFHOSTED/RADICALE_USER` and `pass insert SELFHOSTED/RADICALE_PASS` |
| 6 | GPG secret key for the store's `.gpg-id` | `gpg --import private-key.asc`, then `gpg --edit-key <id> trust` – do this one by hand |
| 7 | Credentials decrypt | Unlock GPG once (running `doctor` in a terminal does it) |
| 8 | The server accepts the login | Check the password; with two-factor login, CalDAV may need an app password |
| 9 | Tasks collection exists | If the URL is wrong, `doctor` lists your task lists and prints the `omarchy bar set … collectionUrl …` command |

The panel does the same check on its own: when a sync fails for a reason the setup could explain, it shows the checklist instead of the task list, with buttons to use a suggested collection (`u`), run the check in a terminal (`t`), or check again (`r`).

There is no default `collectionUrl`. If it's unset, `doctor` says so; if it points at the wrong collection, `doctor` lists the task lists next to it and prints the `omarchy bar set` command.

Update later with `omarchy plugin update jeridf.caldav-tasks`.

## Upgrading from 1.x (`jeridf.mailbox-tasks`)

2.0.0 changes the plugin id, the repo name, and the helper's file name, so it installs as a new plugin:

1. `omarchy plugin remove jeridf.mailbox-tasks`
2. `omarchy plugin add git@github.com:francojc/omarchy-caldav-tasks.git --section right`
3. `omarchy bar set jeridf.caldav-tasks collectionUrl …` (and `userPassEntry` / `passwordPassEntry` if yours differ from the defaults)
4. Hotkeys and scripts: `omarchy-shell jeridf.mailbox-tasks …` → `omarchy-shell jeridf.caldav-tasks …`
5. mirador: point `command` at `…/jeridf.caldav-tasks/scripts/mirador-panel` and set `url` in `[plugins.config]` (no default any more)
6. `omarchy restart shell`

## How it works

- `scripts/caldav-tasks` – stdlib-only Python CalDAV client. Reads the username and password from `pass`, so no secret lives in the plugin or on argv. Every call prints JSON and returns the fresh task list.
- `Panel.qml` – runs the helper with argv only (never a shell), validates and bounds what comes back (`Model.js`), and renders everything as plain text.
- Writes use `If-Match` ETags, so an edit never clobbers a change made elsewhere; on conflict the list refreshes and you retry. Edits change only the properties you touched, so other properties and VALARMs survive.
- Errors carry a kind: `auth`, `network`, `setup` (collection missing), `server`, `conflict`, `input`. Any kind except `conflict` and `input` makes the panel run `caldav-tasks doctor --json` in the background and show its checklist. Run that way, `doctor` never prompts (stdin is closed), so a locked GPG key fails fast instead of hanging the shell.
- "Check in terminal" runs `doctor` in `omarchy-launch-floating-terminal-with-presentation`. That command line goes through a shell, so the panel builds it only from settings that pass a strict pattern (an `https://` URL, plain `pass` entry names) and single-quotes every argument; anything else is refused with a message.
- "Use this list" writes the suggested `collectionUrl` into this widget's `shell.json` entry, the same way built-in panels save a setting.

## Use

| Where | Action |
| --- | --- |
| Bar: left click | Open/close panel |
| Bar: right click | Open straight into "New task" |
| Bar: middle click | Refresh |
| List: `j`/`k`, `↑`/`↓` | Move |
| List: `Space` / right-click / checkbox | Toggle done (a parent with open subtasks asks: `y` all, `n` only it, `Esc` cancel) |
| List: `Enter`, `e`, click | Edit |
| List: `n`, `a` | New task |
| List: `s`, row `+` | New subtask of the selected task |
| List: `h`/`←` | Fold a parent; on a subtask, go to its parent |
| List: `l`/`→`, chevron click | Unfold |
| List: `x`, `Delete` | Delete (confirm with `y`/`Enter`, cancel `n`/`Esc`); a parent takes its subtasks with it |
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

IPC: `omarchy-shell jeridf.caldav-tasks {toggle|open|close|refresh|add}`. A hotkey example for `~/.config/hypr/bindings.conf`:

```
bindd = SUPER SHIFT, T, Tasks, exec, omarchy-shell jeridf.caldav-tasks toggle
```

## Mirador tile

`scripts/mirador-panel` shows the same list as a tile in [mirador](https://github.com/jchultarsky/mirador), using its [external panel protocol v1](https://github.com/jchultarsky/mirador/blob/main/docs/plugin-protocol.md). It runs `caldav-tasks` for every call, so credentials, ETags, and limits are the same as the bar panel's.

In `~/.config/mirador/config.toml` (the path must be absolute; mirador does not expand `~` in a plugin command):

```toml
[[plugins]]
id = "tasks"
command = ["python3", "-I", "/home/jeridf/.config/omarchy/plugins/jeridf.caldav-tasks/scripts/mirador-panel"]

[plugins.config]
url = "https://radicale.example.ts.net/<user>/<list-id>/"   # required
refresh_minutes = 15      # optional; 0 = only at start and on r
show_completed = false
watch = true              # overdue / arriving-from-elsewhere events go to the Watch Log
# user_entry, pass_entry: same defaults as the bar widget
```

Then put `{ widget = "tasks", width = 34 }` in `[layout]` (e.g. in place of `todo`).

| Key | Action |
| --- | --- |
| `j`/`k`, `↑`/`↓`, `g`/`G`, PgUp/PgDn | Move |
| `Space`, right-click, click the box | Toggle done (a parent with open subtasks asks: `y` all, `n` only it, `Esc` cancel) |
| `Enter`, `e` | Edit |
| `n`, `a` | New task |
| `s` | New subtask of the selected task |
| `h`/`←` | Fold a parent; on a subtask, go to its parent |
| `l`/`→`, click `▸`/`▾` | Unfold / toggle fold |
| `x`, `Delete` | Delete (`y`/`n`); a parent takes its subtasks with it |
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
| `collectionUrl` | *(none)* | Your task list, e.g. `https://radicale.example.ts.net/<user>/<list-id>/` |
| `userPassEntry` / `passwordPassEntry` | `SELFHOSTED/RADICALE_USER` / `SELFHOSTED/RADICALE_PASS` | `pass` entries |

Network: HTTPS to the configured collection only, 20 s timeout, 8 MiB response cap, ≤1000 tasks.

## Subtasks

Subtasks are tasks with a `RELATED-TO` link to their parent's `UID` – what Tasks.org writes (bare, which RFC 5545 reads as `RELTYPE=PARENT`). They show indented under the parent, at any depth (indentation stops growing after four levels), with a `done/total` count on the parent. Siblings sort like the top level: due date, priority, title.

- Hiding completed tasks hides done subtasks too, but a done parent stays (dimmed) while any of its subtasks is open.
- A subtask whose parent isn't in the list shows at the top level. Parent loops show once instead of vanishing.
- Folds are kept until the shell (or mirador) restarts.
- Completing a parent with open subtasks asks first; reopening never touches subtasks. Deleting a parent deletes its subtasks, deepest first, like Tasks.org.
- Editing never moves a task to another parent; do that on the phone.
- The server must keep `RELATED-TO`. Radicale does; Mailbox.org (Open-Xchange) drops it.

## Limits

- Recurring tasks (RRULE) are toggled as a single item; no next-occurrence rollover.
- Categories and start dates are kept but not shown or edited.
- If GPG is locked, the bar shows a key icon; press `t` in the panel (or run `doctor` in a terminal), then refresh.

## Development

The shell reloads the plugin when a file changes, but new IPC functions and some `Panel.qml` changes only load after `omarchy restart shell`. `omarchy agent look plugin ~/.config/omarchy/plugins/jeridf.caldav-tasks` renders the bar widget and lists QML errors without touching the running bar.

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
