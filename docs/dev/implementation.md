# Development Implementation Details

**Project:** CalDAV Tasks (`jeridf.caldav-tasks`)
**Status:** Planning
**Last Updated:** 2026-12-06

## Architecture

### System Design

- **Architecture Pattern:** QML plugin UI + stateless CLI helper (argv in, JSON out)
- **Primary Language:** QML/JavaScript; Python 3.9+ (stdlib only)
- **Framework:** Omarchy shell (Quickshell / Qt Quick), plugin `schemaVersion: 1`
- **Build System:** None; releases via `scripts/release`

### Component Overview

```
jeridf.caldav-tasks/
├── manifest.json       # Plugin id, version, bar-widget entry point, settings schema
├── BarWidget.qml       # Bar icon + count, click handlers, IPC target
├── Panel.qml           # Keyboard panel: list, form, delete confirm, setup checklist
├── Model.js            # Validates/bounds helper output, sorting, due/overdue logic
├── PlainText.qml       # Plain-text label (no rich text from server data)
├── i18n/               # en.json, es.json
├── scripts/
│   ├── caldav-tasks       # CalDAV + iCalendar client, `doctor`
│   └── release         # Bump, test, commit, tag, (push + gh release)
├── tests/
│   ├── model.test.mjs  # Offline Model.js tests + due-input parity with the helper
│   ├── ics_test.py     # Offline caldav-tasks tests (iCalendar, edits, conditional writes)
│   ├── doctor.sh       # Read-only doctor run + faked failures
│   └── live-crud.sh    # Creates/deletes a "ZZ plugin test" task on the server
├── specs/              # Planning and tracking (this folder)
├── CHANGELOG.md
└── README.md
```

### Key Modules

1. **`scripts/caldav-tasks`**
   - **Purpose:** All network and iCalendar work; credentials from `pass`
   - **Public Interface:** subcommands `list`, `create [--parent UID]`, `update --href`, `toggle --href [--children]`, `delete --href [--cascade]`, `doctor [--json]` (fields: `--summary`, `--description`, `--due`, `--priority`); tasks carry `uid` and `parentUid` (from `RELATED-TO`); every write returns the fresh task list as JSON
   - **Internals:** `unfold`/`fold`, `split_prop`, `escape`/`unescape`, `parse_ical_date`, `parse_due_input`, `task_from_ics`, `link_children`, `descendants`, `edit_vtodo`, `list_tasks`, `set_done`, `put` (If-Match / If-None-Match), `propfind_collections`, `doctor`
   - **Dependencies:** Python stdlib, `pass`, GnuPG

2. **`Panel.qml` + `Model.js`**
   - **Purpose:** UI state machine (list / form / confirm / checklist), keyboard handling, running the helper via argv
   - **Public Interface:** IPC `toggle|open|close|refresh|add` (through `BarWidget.qml`)
   - **Dependencies:** Omarchy shell APIs, `caldav-tasks`

3. **`BarWidget.qml`**
   - **Purpose:** Icon state (normal / overdue / unreachable / credentials locked), badge count, background refresh timer
   - **Dependencies:** Settings from `shell.json` (`badge`, `refreshMinutes`, …)

### Data Model

- **Primary Data Structures:** Task JSON from `task_from_ics` (href, etag, summary, description, due, status, priority, …), validated in `Model.js`
- **Persistence Layer:** Server-side only (CalDAV); no local cache beyond in-memory model
- **Serialization Format:** iCalendar VTODO on the wire, JSON between helper and QML
- **Edits:** property-level via `edit_vtodo`; unknown props and VALARMs preserved

## Development Environment

### Setup

- **Language Runtime:** System Python 3.9+, Node for tests
- **Package Manager:** None (no third-party deps)
- **Environment Management:** None; plugin lives in-place under `~/.config/omarchy/plugins/`
- **Local Services:** None; live tests hit the configured Radicale list (`TASKS_URL`)

### Build and Run

```bash
# Check QML without touching the running bar
omarchy agent look plugin ~/.config/omarchy/plugins/jeridf.caldav-tasks

# Reload after IPC or some Panel.qml changes
omarchy restart shell

# Exercise the helper directly
scripts/caldav-tasks list
scripts/caldav-tasks doctor
```

### Code Standards

- **Python:** stdlib only; never put secrets on argv; bound all inputs (`MAX_SUMMARY` 500, `MAX_DESCRIPTION` 8000)
- **QML:** run helper with argv only, never a shell; render server data as plain text
- **Shell-bound strings:** only from settings matching strict patterns, single-quoted
- **Commits:** conventional, `type(scope): message`

## Testing Strategy

### Test Levels

- **Unit (offline):** `tests/model.test.mjs` for Model.js; `tests/ics_test.py` loads `scripts/caldav-tasks` via `SourceFileLoader`, pins `TZ=Europe/Berlin`, and fakes `fetch`/`put` to exercise update/toggle/create offline
- **Parity:** `model.test.mjs` runs each due-input case through `parse_due_input` (python3) and asserts `dueInputValid` agrees; skipped if python3 is missing
- **Setup:** `tests/doctor.sh` – read-only, happy path + faked failures
- **Live:** `tests/live-crud.sh` – real server round trip

### Running Tests

```bash
node tests/model.test.mjs   # offline, run by scripts/release
python3 -I tests/ics_test.py  # offline, run by scripts/release
bash tests/doctor.sh        # read-only
bash tests/live-crud.sh     # touches the server
```

### Coverage Targets

- **Critical Paths:** due parsing, overdue logic, `edit_vtodo` preservation, ETag conflict handling
- **Gap:** `list_tasks`/`doctor` XML parsing and HTTP error mapping are covered only by live tests

### Test Data

- **Fixtures:** inline `SAMPLE` VTODO in `tests/ics_test.py` (VALARM, X- prop, CATEGORIES, escaped text, DTSTART/DUE)
- **Live test data:** task titled "ZZ plugin test", created and deleted by the script

## Deployment

### Target Environment

- **Platform:** Omarchy desktop, installed via `omarchy plugin add git@github.com:francojc/omarchy-caldav-tasks.git --section right`
- **Configuration:** widget entry in `shell.json` (see README settings table); secrets in `pass`

### CI/CD Pipeline

- **Platform:** none; local `scripts/release`

### Release Process

- **Versioning:** SemVer; annotated tag `vX.Y.Z` on `main`
- **Changelog:** `## X.Y.Z – YYYY-MM-DD` section in `CHANGELOG.md`
- **Release Steps:** `scripts/release X.Y.Z [--push]` – bumps `manifest.json`, runs both offline test files, commits `chore(release): X.Y.Z`, tags, optionally pushes + `gh release`
- **Rollback Procedure:** users run `omarchy plugin update` after a fix release; or check out a previous tag in the plugin directory

## Monitoring and Observability

### Error Handling

- **Error kinds:** `auth`, `network`, `setup`, `server`, `conflict`, `input`
- **User-facing:** `conflict` → refresh and retry; `input` → inline message; everything else → background `doctor --json` and setup checklist
- **Bar icons:** 󰝖 normal (red if overdue), 󰧠 unreachable, 󱦃 credentials locked

### Health Checks

- `scripts/caldav-tasks doctor` – Python, `pass`, GnuPG, store, entries, GPG key, decrypt, login, collection (stops at first failure)

## Security Considerations

### Input Validation

- **Server data:** bounded (8 MiB body, ≤1000 tasks, field length caps) and validated in `Model.js`; rendered as plain text
- **User input:** due parser accepts a fixed grammar; text fields length-capped
- **Network:** HTTPS to the configured collection only, 20 s timeout

### Authentication and Authorization

- **Auth Method:** HTTP Basic over HTTPS with credentials read from `pass` at call time
- **Secret Management:** no secrets in plugin files, settings, or argv

### Dependency Security

- No third-party packages; attack surface is server responses and settings values

## Decision Log

| Date | Decision | Rationale | Alternatives Considered |
|------|----------|-----------|------------------------|
| 2026-12-06 | Stdlib-only Python helper | Zero install friction on Omarchy; small surface | `caldav` PyPI lib, vdirsyncer + todoman |
| 2026-12-06 | Credentials from `pass` | Reuses existing vdirsyncer entries; no secrets in plugin | Keyring, plaintext config |
| 2026-12-06 | ETag `If-Match` + property-level edits | Never clobber remote changes or drop VALARMs | Full VTODO rewrite |
| 2026-12-06 | `doctor` with ordered checks + `--json` | One tool for terminal and panel diagnostics | Separate panel-only checks |
| 2026-12-06 | Local release script, no CI | Single maintainer, private repo | GitHub Actions |
| 2026-12-06 | Release runs only offline tests; `doctor.sh`/`live-crud.sh` stay manual | They need `pass`, GPG, network, and `doctor.sh` output is read by eye; a release gate must be deterministic | Run `doctor.sh` in `scripts/release` |
| 2026-12-06 | Python tests use stdlib `unittest`, no `.py` rename of the helper | Keeps zero deps and the helper's path stable for QML | pytest; renaming to `mbx_tasks.py` |
| 2026-12-19 | Backend Mailbox.org → self-hosted Radicale (CT 111, TSDProxy, tailnet only) | Open-Xchange drops `RELATED-TO`, so subtasks can't survive; Radicale keeps it | Tasks.org Cloud, Fastmail/Nextcloud, a plugin-only link convention (`CATEGORIES`) invisible to Tasks.org |
| 2026-12-19 | Rename to `jeridf.caldav-tasks` (2.0.0, breaking) before adding subtasks | Server-neutral name; keeps the rename diff apart from the feature | Keep the id, change only text |
| 2026-12-19 | Delete cascades without a choice; complete asks | Matches Tasks.org; completing children is the less obvious side effect | Ask for both |
| 2026-12-19 | Done parent stays visible (dimmed) while a subtask is open | The open subtask keeps its context | Promote open subtasks to the top level |
| 2026-12-19 | Shared `tests/fixtures/tree.json` for `Model.treeRows` and mirador `tree_rows` | Two implementations of one ordering; the fixture keeps them identical | One implementation shelled out from QML |
