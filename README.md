# Mailbox.org Tasks

Omarchy bar widget + keyboard panel for the Tasks list in a Mailbox.org account, over CalDAV (VTODO). Lists, adds, edits, completes, and deletes tasks.

## How it works

- `scripts/mbx-tasks` – stdlib-only Python CalDAV client. Reads the username and password from `pass` (same entries as `~/.config/vdirsyncer/config`), so no secret lives in the plugin or on argv. Every call prints JSON and returns the fresh task list.
- `Panel.qml` – runs the helper with argv only (never a shell), validates and bounds what comes back (`Model.js`), and renders everything as plain text.
- Writes use `If-Match` ETags, so an edit never clobbers a change made elsewhere; on conflict the list refreshes and you retry. Edits change only the properties you touched, so other properties and VALARMs survive.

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

Due accepts `2026-12-31`, `2026-12-31 14:00` (local), `today`/`hoy`, `tomorrow`/`mañana`, `+3`; empty clears it.

IPC: `omarchy-shell jeridf.mailbox-tasks {toggle|open|close|refresh|add}`. A hotkey example for `~/.config/hypr/bindings.conf`:

```
bindd = SUPER SHIFT, T, Tasks, exec, omarchy-shell jeridf.mailbox-tasks toggle
```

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
- If GPG is locked, the bar shows a key icon; run `pass show MAILBOX/MAILBOX_USER` in a terminal once, then refresh.

## Tests

```
node tests/model.test.mjs      # offline
bash tests/live-crud.sh        # creates + deletes a "ZZ plugin test" task on the server
```
