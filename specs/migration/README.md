# Migration record: Mailbox.org → Radicale (2026-12-19)

Why the plugin moved backends and was renamed (`jeridf.mailbox-tasks` 1.2.0 → `jeridf.caldav-tasks` 2.0.0 → 2.1.0 with subtasks). Kept as a record; nothing here runs as part of the plugin.

## Why

Tasks.org writes a subtask as `RELATED-TO:<parent UID>` on the child VTODO. Mailbox.org (Open-Xchange) rebuilds every task from its own model and drops the property: a read-only REPORT on 2026-12-18 found 37 VTODOs, all `PRODID:Open-Xchange`, none with `RELATED-TO`. The Tasks.org maintainer confirms OX doesn't support CalDAV subtasks (tasks/tasks#695). Radicale stores `.ics` as written, so the link survives.

## What was done

| Step | Result |
| --- | --- |
| Radicale on Proxmox CT 111, Docker Compose, TLS via TSDProxy | `https://radicale.gerbil-matrix.ts.net/` (tailnet only); deployed from `radicale-ct111-prompt.md` |
| Credentials | `pass` entries `SELFHOSTED/RADICALE_USER`, `SELFHOSTED/RADICALE_PASS` |
| Tasks.org | CalDAV account, server type **Other** (not Mailbox.org/Open-Xchange: those disable recurrence and reminder sync) |
| Gate | Parent + 2 subtasks from the phone kept `RELATED-TO` on the server, through plugin edits and toggles, and stayed nested on the phone |
| Copy | `mbx-to-radicale.py --apply`: 11 open tasks, fresh UIDs, `X-MIGRATED-FROM:<old uid>`; Mailbox.org untouched |
| Archive | All 38 Mailbox.org `.ics` files in `~/Work/backups/mailbox-tasks-2026-12-19/`; Mailbox.org list unsynced in DAVx⁵ |
| Plugin | 2.0.0 rename (BREAKING), 2.1.0 subtasks – see `CHANGELOG.md` |

## Files

- `plan.md` – the approved plan, with the Q&A decisions.
- `radicale-ct111-prompt.md` – prompt for the Proxmox-host agent that deployed Radicale; reusable for a rebuild.
- `mbx-to-radicale.py` – the one-off copy script. Dry run by default; re-runs skip copied tasks by `X-MIGRATED-FROM`, except one whose copy was deleted since (it would be copied again). `--include-done` would copy the 27 completed tasks.

## Gotchas found on the way

- `omarchy plugin add` refuses a plugin whose id is already used by another folder, and `omarchy plugin remove` looks the plugin up by folder name. After renaming the id inside the old checkout, neither worked; the old folder had to be moved out by hand.
- Moving tasks between lists *in Tasks.org* deletes the originals from the source list, so it can't leave an untouched archive. Copying from the laptop can.
