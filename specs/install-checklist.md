# Fresh-machine install checklist

**Purpose:** Validate the README "Install on a new machine" steps on a second Omarchy box, verbatim, and record friction.
**Plugin version under test:** \_\_\_ (`jq -r .version ~/.config/omarchy/plugins/jeridf.caldav-tasks/manifest.json`)
**Machine / Omarchy version:** \_\_\_ / \_\_\_ (`omarchy version`)
**Date:** \_\_\_

## Rules

- Follow the README only. If you need something it doesn't say, that's a finding – write it in **Friction** before working around it.
- Note time spent per phase; anything over ~5 minutes is friction even if it worked.
- Don't copy files from the primary machine except the password store and GPG key (the README expects those).
- Time-box: 45 minutes. If blocked longer, stop and log the blocker.

## 0. Starting state (record, don't fix)

| Check | Command | Result |
| --- | --- | --- |
| [ ] Python version | `python3 --version` | |
| [ ] `pass` present? | `command -v pass` | |
| [ ] GnuPG present? | `command -v gpg` | |
| [ ] Password store present? | `ls ~/.password-store/.gpg-id` | |
| [ ] Secret key present? | `gpg --list-secret-keys` | |
| [ ] GitHub SSH works? | `ssh -T git@github.com` | |
| [ ] Node present? (tests only) | `node --version` | |

## 1. Prerequisites the README asks for

| Step | README says | Done | Friction |
| --- | --- | --- | --- |
| [ ] SSH key accepted by GitHub | `ssh -T git@github.com` greets you | | |

## 2. Install

| Step | Command | Done | Friction |
| --- | --- | --- | --- |
| [ ] Add plugin | `omarchy plugin add git@github.com:francojc/omarchy-caldav-tasks.git --section right` | | |
| [ ] Widget appears in bar (any icon state) | look at the bar | | |
| [ ] Plugin directory and version | `ls ~/.config/omarchy/plugins/jeridf.caldav-tasks` | | |

## 3. Doctor loop

Run `~/.config/omarchy/plugins/jeridf.caldav-tasks/scripts/caldav-tasks doctor` in a terminal. After each fix, run it again. Log the **first failing check** each time.

| Run | First failing check (#) | Fix applied (README row or other) | Fix worked? | Friction |
| --- | --- | --- | --- | --- |
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |
| 4 | | | | |
| 5 | | | | |
| 6 | | | | |

Watch especially for:

- [ ] #2 `pass`: is `omarchy-pkg-add pass` the right command, and does it pull in GnuPG (#3)?
- [ ] #4 store: how did the store get here (git clone, rsync)? Is that documented anywhere?
- [ ] #6 GPG key: import + trust by hand – were the README's two commands enough? Was `trust` actually required?
- [ ] #7 decrypt: did pinentry prompt in the terminal? Which pinentry (`gpgconf --list-components`, `~/.gnupg/gpg-agent.conf`)?
- [ ] #8 login: app password needed?
- [ ] #9 collection: no default URL – did `doctor` flag the unset `collectionUrl`? If not, did the printed `omarchy bar set` command work verbatim?

## 4. Bar and panel (no shell restart first)

| Step | Expected | Done | Friction |
| --- | --- | --- | --- |
| [ ] Bar icon | 󰝖 with count, not 󰧠 / 󱦃 | | |
| [ ] Left click | Panel opens with your task list | | |
| [ ] `r` | Refreshes without error | | |
| [ ] Spanish strings (if the Omarchy language is Spanish) | Labels in Spanish | | |
| [ ] Needed `omarchy restart shell`? | Ideally no | | |

## 5. Smoke test (writes to the server)

| Step | Expected | Done | Friction |
| --- | --- | --- | --- |
| [ ] `n`, title `ZZ install test`, due `mañana`, `Enter` | Task appears, due tomorrow | | |
| [ ] Edit: add notes, priority, due `+3` | Changes saved | | |
| [ ] Same task visible in Tasks.org (after sync) | Matches | | |
| [ ] `Space` toggles done / not done | Both directions | | |
| [ ] `x`, `y` deletes it | Gone here and in web UI | | |
| [ ] Optional: `bash tests/live-crud.sh` | Passes | | |
| [ ] Optional: `node tests/model.test.mjs && python3 -I tests/ics_test.py` | Both ok | | |

## 6. Failure paths (optional, ~5 min)

| Step | Expected | Done | Friction |
| --- | --- | --- | --- |
| [ ] `gpgconf --kill gpg-agent`, then refresh from the bar | Key icon 󱦃 / checklist, shell doesn't hang | | |
| [ ] In panel checklist press `t` | Floating terminal runs doctor, pinentry unlocks | | |
| [ ] Back in panel press `r` | Tasks load | | |
| [ ] Hotkey from README added to `bindings.conf` | Toggles panel | | |

## Findings

| # | Phase | What happened | Severity (blocker / annoying / cosmetic) | Proposed fix (README / doctor / code) |
| --- | --- | --- | --- | --- |
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |

**Total time:** \_\_\_ min
**Verdict:** [ ] README works verbatim [ ] works with fixes listed above [ ] blocked

## After the run

- [ ] File each finding as a README edit, `doctor` change, or issue
- [ ] Update `specs/progress.md`: mark "Fresh-machine install validated" and the Adoption criterion in `specs/planning.md`
- [ ] Delete `ZZ install test` if it survived
