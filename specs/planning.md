# Development Project Planning

**Project:** CalDAV Tasks (`jeridf.caldav-tasks`)
**Status:** Planning
**Created:** 2026-12-06
**Last Updated:** 2026-12-06

## Project Overview

### Software Description

- **Application Type:** Omarchy shell plugin (bar widget + keyboard-driven panel) with a CLI helper
- **Target Platform:** Linux, Omarchy desktop (Hyprland + Quickshell)
- **Primary Language:** QML/JavaScript (UI), Python 3.9+ stdlib-only (CalDAV helper `scripts/caldav-tasks`)
- **Key Libraries/Frameworks:** Quickshell/Qt Quick (via Omarchy shell), `pass` + GnuPG for credentials; no third-party Python packages

### Problem Statement

- CalDAV tasks (VTODO) are only reachable through a phone app, a web UI, or a full calendar/task client. (Until 2.0.0 the target was Mailbox.org, which drops subtask links; the backend moved to self-hosted Radicale.)
- Jerid wants to see what's due and add/edit/complete tasks from the bar, keyboard-first, without leaving the desktop.
- Existing options (vdirsyncer + todoman, Thunderbird, web UI) are either too heavy or not integrated into the Omarchy bar.

### Goals and Non-Goals

#### Goals

- [x] List, add, edit, complete, delete CalDAV tasks (v1.0.0, Mailbox.org; server-neutral since v2.0.0)
- [x] Safe writes: ETag `If-Match`, only touched properties change, VALARMs and unknown props survive
- [x] Self-diagnosing setup on a new machine (`doctor`, in-panel checklist) (v1.1.0)
- [ ] Keep the plugin installable and working on a fresh Omarchy machine with one `omarchy plugin add` + `doctor`
- [ ] Keep offline tests green on every release (`scripts/release` enforces this)

#### Non-Goals

- Not a general CalDAV client – Radicale + Tasks.org is the tested pair; other servers that store VTODOs as written should work.
- No full recurrence engine (RRULE rollover) or category management unless explicitly prioritized. Subtask trees shipped in v2.1.0 (display, add, fold, cascade; no re-parenting).
- No secrets in the plugin, settings, or argv – credentials stay in `pass`.
- No calendar events (VEVENT).

## Architecture and Design

### High-Level Architecture

- **Pattern:** QML front end shelling out (argv-only, no shell) to a stateless Python CLI that prints JSON.
- **Data Flow:** Panel → `caldav-tasks <cmd>` → `pass` (creds) → HTTPS CalDAV (REPORT/PUT/DELETE) → JSON task list → `Model.js` validation/bounding → plain-text rendering.
- **Key Components:** `BarWidget.qml` (icon, count, IPC), `Panel.qml` (list/form/checklist UI), `Model.js` (validation, sorting, due logic), `scripts/caldav-tasks` (CalDAV + iCalendar + `doctor`), `i18n/` (en, es).

### External Dependencies

- **APIs and Services:** Radicale CalDAV on CT 111 behind TSDProxy (`https://radicale.gerbil-matrix.ts.net/<user>/<list>/`), tailnet only
- **Data Sources:** `pass` entries `SELFHOSTED/RADICALE_USER`, `SELFHOSTED/RADICALE_PASS`
- **Build Tools:** None (interpreted). `jq`, `git`, `gh` used by `scripts/release`; `node` for offline tests.

### Technical Constraints

- Network: HTTPS to the configured collection only, 20 s timeout, 8 MiB response cap, ≤1000 tasks.
- The shell must never hang: background `doctor --json` runs with stdin closed so GPG fails fast.
- Anything passed through a shell (the "Check in terminal" action) must pass strict patterns and be single-quoted.
- Some `Panel.qml` changes and new IPC functions need `omarchy restart shell` to load.
- License: MIT.

## Timeline and Milestones

Phases 1–2 are done (v1.0.0, v1.1.0 on 2026-12-06). The plan below covers maintenance and candidate features; time-boxes are suggestions.

### Phase 1: Architecture and Core (done – v1.0.0)

- [x] CalDAV client, VTODO parse/edit, ETag-safe writes
- [x] Bar widget, keyboard panel, IPC, en/es strings

### Phase 2: Setup and Robustness (done – v1.1.0)

- [x] `caldav-tasks doctor` with ordered checks and specific fixes
- [x] In-panel setup checklist, `setup` error kind
- [x] Release script and tagging workflow

### Phase 3: Hardening (next, ~1–2 weeks)

- [ ] Fresh-machine install test (second Omarchy box) following README verbatim – checklist in `specs/install-checklist.md`
- [x] Extend `tests/model.test.mjs` coverage for due parsing edge cases (timezones, all-day, `mañana`, `+N`)
- [x] Offline tests for `caldav-tasks` iCalendar helpers (fold/unfold, escape, `edit_vtodo` preserving VALARM)
- [x] Decide whether `tests/doctor.sh` should be part of `scripts/release` – no (needs `pass`/GPG/network)

### Phase 4: Candidate Features (prioritize before starting)

- [ ] RRULE: roll over to next occurrence on completion (or explicitly document "won't do")
- [ ] Show/edit priority, start date, or categories
- [ ] Multiple task lists (switcher) vs. single `collectionUrl`
- [ ] Filtering/search in the panel
- [ ] Sort by due date, priority, or creation date
- [ ] Provide toggle for today, week, month, all tasks

## Resources and Requirements

### Development Environment

- Omarchy shell running locally; plugin lives in `~/.config/omarchy/plugins/jeridf.caldav-tasks`
- Python 3.9+, Node (for `tests/model.test.mjs`), `pass`, GnuPG, `jq`, `gh`
- `omarchy agent look plugin <path>` to render the widget and surface QML errors

### Infrastructure

- Hosting: private GitHub repo `francojc/omarchy-caldav-tasks`
- CI: none – `scripts/release` runs offline tests locally before tagging
- Distribution: `omarchy plugin add` / `omarchy plugin update`

### Collaboration

- Single maintainer (Jerid); agent-assisted development
- Conventional commits; semver tags `vX.Y.Z` with changelog section as tag message

## Risk Assessment

### Technical Risks

- **CalDAV server behavior changes** (URL layout, auth, TSDProxy/Tailscale reachability) – mitigated by `doctor` listing collections and explaining auth failures.
- **Omarchy shell/plugin API changes** break `BarWidget.qml`/`Panel.qml` – mitigate by checking `omarchy agent look plugin` after Omarchy updates.
- **Data loss on edit** (dropping unknown properties, clobbering remote edits) – mitigated by ETags and property-level edits; keep regression tests for `edit_vtodo`.
- **GPG lock hangs the shell** – mitigated by closed stdin in background runs; keep this invariant in reviews.

### Scope Risks

- Feature creep toward a full task manager – guardrail: every new feature must fit the keyboard panel without new screens, or it's deferred.
- `Panel.qml` is ~960 lines – risk of becoming hard to change; consider splitting components only if a feature demands it.

## Success Metrics

### Functional Criteria

- [x] Core CRUD works against Mailbox.org (v1) and Radicale (v2) (`tests/live-crud.sh`)
- [x] Setup failures are diagnosed with an actionable fix
- [ ] Fresh-machine install verified end to end

### Quality Criteria

- [x] Offline tests cover Model.js and iCalendar helpers
- [ ] No known data-loss or shell-hang bugs open
- [x] README documents install, use, settings, limits, development, release

### Adoption Criteria

- [x] Installed on the primary machine via `omarchy plugin add`
- [ ] Installed and validated on a second machine
