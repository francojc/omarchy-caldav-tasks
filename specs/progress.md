# Development Project Progress

**Project:** CalDAV Tasks (`jeridf.caldav-tasks`)
**Status:** Planning
**Last Updated:** 2026-12-06

## Current Status Overview

### Development Phase

- **Current Phase:** Hardening (Phase 3 in `specs/planning.md`)
- **Phase Progress:** ~75% complete (offline tests done; fresh-machine install pending)
- **Overall Project Progress:** Core feature set shipped (v1.1.0)

### Recent Accomplishments

- v1.0.0 – bar widget, keyboard panel, CalDAV CRUD, ETag-safe writes, `pass` credentials, en/es – 2026-12-06
- v1.1.0 – `caldav-tasks doctor`, in-panel setup checklist, `setup` error kind, install docs – 2026-12-06
- `scripts/release` and tagging workflow – 2026-12-06
- Offline tests for `caldav-tasks` (`tests/ics_test.py`, 53 tests) and due/sort edge cases + due-input parity in `tests/model.test.mjs` – 2026-12-06
- Fresh-machine install checklist (`specs/install-checklist.md`) – 2026-12-06

### Active Work

- [ ] Verify install on a second Omarchy machine using `specs/install-checklist.md` – target: TBD
- [x] ~~Add offline tests for iCalendar helpers in `scripts/caldav-tasks`~~ – 2026-12-06

## Milestone Tracking

### Completed Milestones

- [x] ~~v1.0.0 initial plugin~~ – 2026-12-06
- [x] ~~v1.1.0 setup doctor + checklist~~ – 2026-12-06

### Upcoming Milestones

- [ ] Fresh-machine install validated – Target: TBD
- [x] ~~Offline test coverage for caldav-tasks helpers~~ – 2026-12-06
- [ ] Decision on Phase 4 feature priorities – Target: TBD

### At-Risk Milestones

- None.

## Build and Test Status

### Build Health

- **Last Successful Build:** n/a (interpreted); last release `v1.1.1` (`f2f0298`)
- **QML check:** `omarchy agent look plugin ~/.config/omarchy/plugins/jeridf.caldav-tasks`

### Test Results

- **Offline (`node tests/model.test.mjs`):** ok (2026-12-06; also UTC, America/Los_Angeles, Pacific/Auckland)
- **Offline (`python3 -I tests/ics_test.py`):** 53 tests ok (2026-12-06)
- **Release gate:** `scripts/release` runs both offline files
- **Setup (`bash tests/doctor.sh`):** read-only; run after any `doctor` change
- **Live (`bash tests/live-crud.sh`):** run before releases that touch CalDAV writes
- **Coverage:** not measured

### Open Defects

- **Critical:** 0
- **High:** 0
- **Medium:** 0
- **Low:** 0

## Feature Progress

### Completed Features

- [x] ~~List/add/edit/complete/delete tasks~~ – 2026-12-06
- [x] ~~Bar count (due/open/none), overdue highlight, status icons~~ – 2026-12-06
- [x] ~~IPC: toggle/open/close/refresh/add~~ – 2026-12-06
- [x] ~~Natural due input (`today`/`hoy`, `tomorrow`/`mañana`, `+N`)~~ – 2026-12-06
- [x] ~~Setup doctor (CLI + `--json`) and panel checklist~~ – 2026-12-06

### In Progress

- None.

### Planned

- [ ] RRULE next-occurrence rollover – Phase 4 (needs decision)
- [ ] Priority/start date/categories display or editing – Phase 4 (needs decision)
- [ ] Multiple task lists – Phase 4 (needs decision)

### Deferred or Cut

- Subtasks: shipped in v2.1.0 (Radicale keeps `RELATED-TO`).

## Technical Debt

### Known Debt

1. **`Panel.qml` size (~960 lines)**
   - **Impact:** Harder to navigate and change; some changes need a shell restart to test
   - **Effort to Resolve:** Medium
   - **Priority:** Low (split only when a feature requires it)

2. **iCalendar parsing is strict about `BEGIN:VTODO`/`END:VTODO` casing and whitespace**
   - **Impact:** A server sending `begin:vtodo` or trailing spaces would make tasks silently disappear (not seen with Mailbox.org)
   - **Effort to Resolve:** Small
   - **Priority:** Low

3. **`edit_vtodo` assumes upper-case keys in `changes`**
   - **Impact:** A lower-case key would duplicate a property instead of replacing it; all current callers use upper case
   - **Effort to Resolve:** Small
   - **Priority:** Low

### Recently Resolved

- No offline tests for `scripts/caldav-tasks` parsing/editing – `tests/ics_test.py` – 2026-12-06

## Dependency Status

### External Dependencies

- **Mailbox.org CalDAV:** retired 2026-12-19 (drops `RELATED-TO`); 11 open tasks copied to Radicale, list kept as archive
- **Radicale CalDAV (CT 111, TSDProxy):** working as of 2026-12-19 – `doctor.sh` and `live-crud.sh` pass
- **Omarchy shell plugin API (`schemaVersion: 1`):** working as of 2026-12-06
- **Python stdlib (3.9+), `pass`, GnuPG:** no concerns

### Pending Updates

- None.

## Challenges and Blockers

### Current Blockers

- None.

### Resolved Challenges

- Background `doctor` hanging on a GPG prompt – resolved by closing stdin – 2026-12-06

### Lessons Learned

- New IPC functions and some `Panel.qml` changes need `omarchy restart shell`; file-watch reload isn't enough.

## Next Steps

### Immediate Actions (Next 2 Weeks)

- [ ] Run `specs/install-checklist.md` on a second machine and log findings
- [x] ~~Add `tests/ics_test.py` for fold/unfold, escape, `edit_vtodo`~~ – 2026-12-06
- [x] ~~Decide whether `scripts/release` should also run `tests/doctor.sh`~~ – no; see Decision Log in `specs/implementation.md`

### Medium-term Goals (Next Month)

- [ ] Pick at most one Phase 4 feature and spec it in `specs/implementation.md` before building

### Decisions Needed

- RRULE rollover: implement or document as permanent limit?
- Single vs. multiple task lists?

## Release Planning

### Next Release

- **Version:** 1.1.2 (fixes) or 1.2.0 (if a feature lands)
- **Target Date:** TBD
- **Included Features:** TBD
- **Release Blockers:** None

### Release History

| Version | Date | Key Changes |
|---------|------|-------------|
| v1.0.0 | 2026-12-06 | Initial plugin: bar widget, panel, CalDAV CRUD, ETag-safe writes, en/es |
| v1.1.0 | 2026-12-06 | `doctor`, setup checklist, `setup` error kind, install docs, release script |
| v1.1.1 | 2026-12-06 | Offline `caldav-tasks` tests, due/sort edge tests, release runs both test files |
| v1.2.0 | 2026-12-10 | mirador tile (`scripts/mirador-panel`) |
| v2.0.0 | 2026-12-19 | Renamed to `jeridf.caldav-tasks`; server-neutral; Radicale backend (BREAKING) |
| v2.1.0 | 2026-12-19 | Subtasks in panel and mirador: tree, fold, add subtask, cascade complete/delete |
