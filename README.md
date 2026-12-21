# CalDAV Tasks

Omarchy bar widget and keyboard panel for a CalDAV task list (VTODO). See what's due, add, edit, complete and delete tasks without leaving the desktop. Built and tested against [Radicale](https://radicale.org) with [Tasks.org](https://tasks.org) on Android; any server that stores VTODOs as written should work (Nextcloud, Fastmail, an iCloud app password).

The CalDAV work happens in a stdlib-only Python helper; the panel, the bar count and the optional terminal-app adapters all go through it.

## Requirements

- Omarchy (Quickshell shell). The plugin runs inside `omarchy-shell`.
- Python 3.9 or newer — it ships with Omarchy.
- A CalDAV server and one task list on it.
- A secret store. Either `secret-tool` (libsecret, the usual desktop keyring) or nothing: without one the password is kept in the plugin's own settings file, readable by you only (mode 600). `pass` works too, if that's what you already use.

## Install

```
omarchy plugin add https://github.com/francojc/omarchy-caldav-tasks.git --section right
omarchy restart shell
```

Click the icon in the bar to open the panel.

## Connect

1. Open the panel and click the gear (or, in the list, press `,`).
2. **Connection**: type your server address (`https://server.example/<user>/<tasks>/`), the username and the password.
3. **Find my task lists** asks the server which task lists you have. Pick one; that fills the address for you.
4. **Save and test** checks the login and the collection *before* writing anything: a wrong address never replaces a working one.
5. Add a task. The bar count appears.

The password never goes on a command line: the panel hands it to the helper on stdin. Where it ends up is your choice (`Password kept in`):

| Choice | What happens |
| --- | --- |
| Keyring, else the settings file | `secret-tool` stores the password; the settings file names the lookup. Without a secret service, the password goes in the 0600 settings file. |
| System keyring | Stored with `secret-tool`; nothing on disk. |
| Settings file | `~/.config/omarchy/caldav-tasks.json`, mode 600. |
| pass | Two existing `pass` entries, one for the username and one for the password. Unlock GPG in a terminal first. |

`~/.config/omarchy/caldav-tasks.json` holds the address, the username, where the password lives, and (only in settings-file mode) the password itself. Every write is atomic and mode 600.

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
| List: `d` | Show/hide completed in All |
| List: `v` | Switch All (default) / Today. Today lists overdue then due-today open tasks, ignoring folds and showing parent names as context. |
| List: `t` | Set the selected open, non-recurring task due tomorrow. Keeps local clock time; undated tasks become all-day. In setup, `t` still opens diagnostics. |
| List: `r` | Refresh |
| List: `,` | Settings |
| Form: `Tab` | Next field |
| Form: `Enter` (title/due), `Ctrl+Enter` (notes) | Save |
| Form: `Esc` | Cancel |
| Settings: `Tab` / click | Move between fields and sections |
| Settings: `Enter` in a field | Save and test the connection |
| Settings: `Esc` | Close the settings |

Bar icon: 󰝖 normal (red when something is overdue), 󰒓 not connected yet — click it to set the task list up, 󰧠 can't reach the server, 󱦃 can't read the saved password. A fresh install shows the gear until a connection is saved.

Due accepts `2026-12-31`, `2026-12-31 14:00` (local), `today`/`hoy`, `tomorrow`/`mañana`, `+3`; empty clears it.

IPC: `omarchy-shell jeridf.caldav-tasks {toggle|open|close|refresh|add|capture}`. Suggested shortcut: **Super+Alt+T** toggles the panel. Check `omarchy menu keybindings --print` for conflicts first. The plugin does not install global shortcuts automatically. Add this to `~/.config/hypr/bindings.lua` alongside your existing Omarchy bindings:

```lua
o.bind("SUPER + ALT + T", "CalDAV Tasks", "omarchy-shell jeridf.caldav-tasks toggle")
```

Press `q` in the panel for quick capture. To open capture directly instead, replace `toggle` with `capture` in the binding.

## Search and categories

Press `/` to search the active view by title, notes or category. Search ignores case and accents. Combine terms with spaces, e.g. `revision #investigación`. Enter keeps the filter and returns to the list. Esc clears the search and restores the previous selection.

Edit comma-separated categories in the Omarchy form. Escape a literal comma as `\,` and a backslash as `\\`. Quick capture also accepts trailing tags, e.g. `Revisar mañana #docencia !alta`.

## Quick capture

Press `q` in the list or run `omarchy-shell jeridf.caldav-tasks capture`. Check the preview, then Enter saves or Esc cancels. Try `Grade papers today at 16:00 !high` or `Revisar mañana a las 14:00 !alta`. The connector (`at`, `a la`, `a las`) is optional. The preview starts with the due date or “No due date”. If a date and time such as `today at 16:30` remain unparsed, capture stops rather than saving an undated task. Use a trailing date, optional 24-hour time and priority (`!high`, `!medium`, `!low` or `!alta`, `!media`, `!baja`). A time without a date stays literal. The regular `add` form never parses the title.

## Subtasks

Subtasks are tasks with a `RELATED-TO` link to their parent's `UID` — what Tasks.org writes (bare, which RFC 5545 reads as `RELTYPE=PARENT`). They show indented under the parent, at any depth (indentation stops growing after four levels), with a `done/total` count on the parent. Siblings sort like the top level: due date, priority, title.

- Hiding completed tasks hides done subtasks too, but a done parent stays (dimmed) while any of its subtasks is open.
- A subtask whose parent isn't in the list shows at the top level. Parent loops show once instead of vanishing.
- Folds are kept until the shell restarts.
- Completing a parent with open subtasks asks first; reopening never touches subtasks. Deleting a parent deletes its subtasks, deepest first, like Tasks.org.
- Editing never moves a task to another parent; do that on the phone.
- The server must keep `RELATED-TO`. Radicale does; Mailbox.org (Open-Xchange) drops it — that is why this plugin stopped targeting Mailbox.org in 2.0.0.

## Inside mirador (optional)

`scripts/mirador-panel` shows the same list as a tile in [mirador](https://github.com/jchultarsky/mirador), using its [external panel protocol v1](https://github.com/jchultarsky/mirador/blob/main/docs/plugin-protocol.md). It runs the same helper, so the tile and the bar share one connection: no address or password goes in mirador's file.

The settings view (**Terminal**) prints the exact command for your install and a copy button. In `~/.config/mirador/config.toml` (the path must be absolute; mirador does not expand `~`):

```toml
[[plugins]]
id = "tasks"
command = ["python3", "-I", "/home/you/.config/omarchy/plugins/jeridf.caldav-tasks/scripts/mirador-panel"]

[plugins.config]
refresh_minutes = 15      # optional; 0 = only at start and on r
show_completed = false
watch = true              # overdue / arriving-from-elsewhere events go to the Watch Log
# url, config, user_entry, pass_entry: overrides, normally not needed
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
| `D` | Setup check in a floating terminal (unlocks a locked secret store) |
| Form: `Tab`/`Shift+Tab` | Next/previous field |
| Form: `Enter` | Save |
| Form: `Esc` | Cancel |
| Form: `Alt+Enter` | New line in notes |
| Form priority: `←`/`→`/`Space` | Change |

While the form is open the tile captures input, so typing `q` or `t` goes into the title instead of quitting or opening the theme picker. The helper runs with `--pinentry-mode=error`, so a locked GPG key shows a message in the tile instead of a passphrase prompt drawing over the dashboard.

## Inside calinator (optional, read-only)

[calinator](https://github.com/smanookian/calinator) is a calendar, and it has no task support: it reads events, not VTODOs. So `scripts/calinator-mirror` writes each open, dated task as an **all-day event** into a folder calinator reads as a calendar called `<your list> (read-only)`.

1. **Settings → Terminal → Show tasks in calinator**. The change is saved immediately.
2. Add the folder once: the command is on screen (`calinator accounts add vdir ~/.local/share/omarchy/caldav-tasks/calinator`), or press **Write the calendar now** and add it from the app (`@` → `a` → **Local folder**).
3. calinator re-reads the folder at start and on `s`.

It is read-only by contract: the panel stays the editor, and an edit made to a mirrored event in calinator is overwritten by the next run. Tasks without a due date are skipped (a calendar has nowhere to put them); completed ones are left out unless you run the script with `--include-completed`. It runs after panel refreshes and confirmed changes (including partial cascades) while enabled. Rapid changes share one pending export. Mirror errors appear separately under Terminal. To refresh it without opening the panel, point a timer at it (optional):

```ini
# ~/.config/systemd/user/caldav-tasks-mirror.service
[Unit]
Description=Write the CalDAV tasks calendar for calinator

[Service]
Type=oneshot
ExecStart=%h/.config/omarchy/plugins/jeridf.caldav-tasks/scripts/calinator-mirror
```

```ini
# ~/.config/systemd/user/caldav-tasks-mirror.timer
[Unit]
Description=Refresh the CalDAV tasks calendar every 15 minutes

[Timer]
OnCalendar=*:0/15

[Install]
WantedBy=timers.target
```

```
systemctl --user daemon-reload
systemctl --user enable --now caldav-tasks-mirror.timer
```

## Settings

The **Connection** and the password live in `~/.config/omarchy/caldav-tasks.json`. What the bar shows stays in this widget's `shell.json` entry, where the bar reads it:

| Key | Default | Notes |
| --- | --- | --- |
| `badge` | `due` | `due` = overdue + today, `open` = all open, `none` |
| `refreshMinutes` | `15` | Background sync for the bar count; `0` = only when the panel opens |
| `showCompleted` | `false` | Initial state of the completed toggle |
| `calinatorMirror` | `false` | Write the calinator calendar after each sync |
| `collectionUrl`, `userPassEntry`, `passwordPassEntry` | *(empty)* | 2.x only: used when no settings file exists yet |

Network: HTTPS to the configured collection only, 20 s timeout, 8 MiB response cap, ≤1000 tasks.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| Nothing in the bar after install | The widget sits where `--section` put it, usually the right end. Check `omarchy plugin list` says *enabled*, and `omarchy bar get jeridf.caldav-tasks badge`. |
| 󰒓 in the bar, "Not connected yet" | No server saved: open the panel and fill in the connection. |
| 󱦃 in the bar, "can't read the saved password" | The keyring or GPG is locked. Open the settings and re-enter it, or run the check in a terminal (`Settings → Check → Check in terminal`). |
| 󰧠 in the bar, "can't reach the server" | Address, network, or the login. `Settings → Check` runs the same check the panel runs on a failed sync, and says which one. |
| "Task list not found" | The address is not a task list. `Find my task lists` on the same server shows what is there. |
| The count is right, the list is empty | Only completed tasks are left; press `d`. |
| Two-factor login | Most servers want an app password for CalDAV (iCloud: account.apple.com → App-Specific Passwords). |
| A task changed meanwhile | Review the draft against the server. In Omarchy press 1–5 to keep individual edits (title, due, priority, notes, categories); Mirador supports 1–4, Enter to return to the form, then save. Esc discards. |
| The panel does nothing after an update | `omarchy restart shell`. |

### Safe editing

The panel and bar tooltip show the last successful sync. A stale badge means counts may be outdated. Refresh with `r` before writing; reconnecting only reads the list, never replays an uncertain write.

Both editors require strong ETags for changes to existing tasks. Only edited fields are submitted. Clipped text cannot be replaced. If the task disappears or cannot be verified, keep a copy of your draft before leaving the form.

Cascade operations check the confirmed task tree first and process children before parents. CalDAV cannot make these writes atomic. On failure, check the confirmed count and refreshed list; press `r` if stale. After a timeout the last write may have succeeded. Check before creating again or confirming remaining work. Lists over 1,000 tasks are rejected rather than silently truncated.

Direct helper callers: pass the list result’s quoted `--etag` with update, toggle and delete. For `--children` and `--cascade`, send a JSON object mapping all descendant hrefs to their quoted ETags on stdin (including completed descendants, excluding the parent). Use `{}` for a leaf.

## Upgrading from 2.x

The plugin id did not change. 3.0.0 moves the connection out of `shell.json` into the settings file, so:

1. Open the panel, press `,`, and check the connection form — a 2.x install is pre-filled from `shell.json`.
2. Type the password once and **Save and test**. Everything moves into `~/.config/omarchy/caldav-tasks.json`; the keyring is used when available.
3. (Optional) clear `collectionUrl` / `userPassEntry` / `passwordPassEntry` from this widget's `shell.json` entry. They are ignored once the settings file exists.

Nothing breaks in between: with no settings file, the helper still reads the 2.x values.

## Limits

- Recurring tasks (RRULE) are toggled as a single item; no next-occurrence rollover.
- Start dates are kept but not shown or edited.
- One task list per widget. No multiple accounts.
- calinator shows the mirror as events: no completing a task from there, and undated tasks do not appear.

## Development

`CONTRIBUTING.md` has the layout, the house rules and how to run the tests. Short version:

```bash
node tests/model.test.mjs
python3 -I tests/ics_test.py
python3 -I tests/dav_test.py
python3 -I tests/config_test.py
python3 -I tests/mirador_panel_test.py
python3 -I tests/calinator_mirror_test.py
bash tests/doctor.sh          # read-only
bash tests/live-crud.sh       # creates and deletes a "ZZ plugin test" task
omarchy plugin validate .
omarchy agent look plugin .
```

`docs/dev/` holds the design notes from earlier versions (planning, implementation, progress, the Mailbox.org → Radicale migration). `CHANGELOG.md` has the versions.

Releases follow semver and are tagged `vX.Y.Z` on `main`:

1. Add a `## X.Y.Z – YYYY-MM-DD` section to `CHANGELOG.md`.
2. `scripts/release X.Y.Z` runs the offline tests, bumps `manifest.json`, commits, and tags with that section.
3. `scripts/release X.Y.Z --push` also pushes and creates the GitHub release.

## License

MIT. See `LICENSE`.
