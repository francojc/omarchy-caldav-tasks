# Development Project Progress

**Project:** Mailbox.org Tasks (`jeridf.mailbox-tasks`)
**Status:** Planning
**Last Updated:** 2026-12-06

## Current Status Overview

### Development Phase

- **Current Phase:** Hardening (Phase 3 in `specs/planning.md`)
- **Phase Progress:** 0% complete
- **Overall Project Progress:** Core feature set shipped (v1.1.0)

### Recent Accomplishments

- v1.0.0 – bar widget, keyboard panel, CalDAV CRUD, ETag-safe writes, `pass` credentials, en/es – 2026-12-06
- v1.1.0 – `mbx-tasks doctor`, in-panel setup checklist, `setup` error kind, install docs – 2026-12-06
- `scripts/release` and tagging workflow – 2026-12-06

### Active Work

- [ ] Verify install on a second Omarchy machine – target: TBD
- [ ] Add offline tests for iCalendar helpers in `scripts/mbx-tasks` – target: TBD

## Milestone Tracking

### Completed Milestones

- [x] ~~v1.0.0 initial plugin~~ – 2026-12-06
- [x] ~~v1.1.0 setup doctor + checklist~~ – 2026-12-06

### Upcoming Milestones

- [ ] Fresh-machine install validated – Target: TBD
- [ ] Offline test coverage for mbx-tasks helpers – Target: TBD
- [ ] Decision on Phase 4 feature priorities – Target: TBD

### At-Risk Milestones

- None.

## Build and Test Status

### Build Health

- **Last Successful Build:** n/a (interpreted); last release `v1.1.0` (`de83bdb`)
- **QML check:** `omarchy agent look plugin ~/.config/omarchy/plugins/jeridf.mailbox-tasks`

### Test Results

- **Offline (`node tests/model.test.mjs`):** ok (2026-12-06)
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

- Subtasks: kept on the server, not shown – out of scope for now.

## Technical Debt

### Known Debt

1. **`Panel.qml` size (~960 lines)**
   - **Impact:** Harder to navigate and change; some changes need a shell restart to test
   - **Effort to Resolve:** Medium
   - **Priority:** Low (split only when a feature requires it)

2. **No offline tests for `scripts/mbx-tasks` parsing/editing**
   - **Impact:** Regressions in `edit_vtodo`/fold/escape only show up in live tests
   - **Effort to Resolve:** Small–medium
   - **Priority:** Medium

### Recently Resolved

- None yet.

## Dependency Status

### External Dependencies

- **Mailbox.org CalDAV:** working as of 2026-12-06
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

- [ ] Run README install steps on a second machine and note any friction
- [ ] Add `tests/ics.test.py` (or similar) for fold/unfold, escape, `edit_vtodo`
- [ ] Decide whether `scripts/release` should also run `tests/doctor.sh`

### Medium-term Goals (Next Month)

- [ ] Pick at most one Phase 4 feature and spec it in `specs/implementation.md` before building

### Decisions Needed

- RRULE rollover: implement or document as permanent limit?
- Single vs. multiple task lists?

## Release Planning

### Next Release

- **Version:** 1.1.1 (fixes/tests) or 1.2.0 (if a feature lands)
- **Target Date:** TBD
- **Included Features:** TBD
- **Release Blockers:** None

### Release History

| Version | Date | Key Changes |
|---------|------|-------------|
| v1.0.0 | 2026-12-06 | Initial plugin: bar widget, panel, CalDAV CRUD, ETag-safe writes, en/es |
| v1.1.0 | 2026-12-06 | `doctor`, setup checklist, `setup` error kind, install docs, release script |
