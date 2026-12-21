// node tests/model.test.mjs
import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import vm from "node:vm"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const src = readFileSync(new URL("../Model.js", import.meta.url), "utf8").replace(".pragma library", "")
const M = {}
vm.runInNewContext(src + "\nObject.assign(M, {parseDoctor, needsDoctor, safeUrl, safeEntry, doctorCommand, priorityLevel, priorityValue, sanitizeTasks, dueState, todayRows, viewRows, selectionIndex, categoryText, parseCategories, sortTasks, visibleTasks, counts, dueInput, dueInputValid, saveArgs, capture, missedSchedule, reviewFields, cascadeScope, parseResult, clampIndex, treeRows, descendants, openDescendantCount, descendantCount, parentRowIndex, tomorrowArgs, toggleArgs, deleteArgs, normalizeUrl, connectionProblem, configSetArgs, configTestArgs, listsArgs, parseConfig, parseLists, parseTest, passwordSource, miradorCommand, AUTH_MODES, doctorCommandPlain, scriptPath, parseMirror})", { M })

const now = new Date(2026, 11, 6, 12, 0)
const t = (o) => M.sanitizeTasks([{ href: "/caldav/MzU/a.ics", summary: "x", ...o }])[0]

// priorities
assert.equal(M.priorityLevel(1), "high")
assert.equal(M.priorityLevel(5), "medium")
assert.equal(M.priorityLevel(9), "low")
assert.equal(M.priorityLevel(0), "none")
assert.equal(M.priorityValue("high"), 1)

// sanitize: bad hrefs dropped, junk typed away, markup kept as literal text
const s = M.sanitizeTasks([
  { href: "javascript:alert(1)", summary: "bad" },
  { href: "/caldav/MzU/ok.ics", summary: "<img src=\"https://example.invalid/t\">", priority: 99, dueDate: "nope", done: "yes" },
  null, 5,
])
assert.equal(s.length, 1)
assert.equal(s[0].summary, "<img src=\"https://example.invalid/t\">")
assert.equal(s[0].priority, 9)
assert.equal(s[0].dueDate, "")
assert.equal(s[0].done, false)
assert.equal(M.sanitizeTasks([{ href: "/a.ics", summary: "x".repeat(9000) }])[0].summary.length, 500)

// due states
assert.equal(M.dueState(t({ dueDate: "2026-12-05" }), now), "overdue")
assert.equal(M.dueState(t({ dueDate: "2026-12-06" }), now), "today")
assert.equal(M.dueState(t({ dueDate: "2026-12-06", dueTime: "09:00", dueEpoch: new Date(2026, 11, 6, 9).getTime() }), now), "overdue")
assert.equal(M.dueState(t({ dueDate: "2026-12-08" }), now), "soon")
assert.equal(M.dueState(t({ dueDate: "2027-01-08" }), now), "later")
assert.equal(M.dueState(t({}), now), "none")

// due state edges: midnight, later today, the 3-day window, month/year rollover
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi)
const timed = (date, time, when) => t({ dueDate: date, dueTime: time, dueEpoch: when.getTime() })
assert.equal(M.dueState(timed("2026-12-06", "18:00", at(2026, 12, 6, 18)), now), "today")
assert.equal(M.dueState(timed("2026-12-06", "12:00", at(2026, 12, 6, 12)), now), "today") // exactly now: not yet overdue
assert.equal(M.dueState(timed("2026-12-06", "11:59", at(2026, 12, 6, 11, 59)), now), "overdue")
assert.equal(M.dueState(t({ dueDate: "2026-12-06", dueTime: "09:00", dueAllDay: true, dueEpoch: at(2026, 12, 6, 9).getTime() }), now), "today")
assert.equal(M.dueState(t({ dueDate: "2026-12-06", dueTime: "09:00" }), now), "today") // no epoch: never overdue today
assert.equal(M.dueState(t({ dueDate: "2026-12-06" }), at(2026, 12, 6, 23, 59)), "today")
assert.equal(M.dueState(t({ dueDate: "2026-12-06" }), at(2026, 12, 7, 0, 0)), "overdue")
assert.equal(M.dueState(t({ dueDate: "2026-12-09" }), now), "soon") // +3
assert.equal(M.dueState(t({ dueDate: "2026-12-10" }), now), "later") // +4
assert.equal(M.dueState(t({ dueDate: "2027-01-02" }), at(2026, 12, 30, 9)), "soon")
assert.equal(M.dueState(t({ dueDate: "2027-01-03" }), at(2026, 12, 30, 9)), "later")
assert.equal(M.dueState(t({ dueDate: "2026-12-31" }), at(2027, 1, 1, 0, 1)), "overdue")
assert.equal(M.dueState(t({ dueDate: "2026-03-01" }), at(2026, 2, 26)), "soon") // non-leap February

// sorting
const sorted = M.sortTasks([
  t({ summary: "none" }),
  t({ summary: "done", done: true }),
  t({ summary: "later", dueDate: "2027-01-01" }),
  t({ summary: "soon-low", dueDate: "2026-12-07", priority: 9 }),
  t({ summary: "soon-high", dueDate: "2026-12-07", priority: 1 }),
]).map((x) => x.summary)
assert.deepEqual(sorted, ["soon-high", "soon-low", "later", "none", "done"])
const sameDay = M.sortTasks([
  t({ summary: "b-allday", dueDate: "2026-12-07" }),
  t({ summary: "late", dueDate: "2026-12-07", dueTime: "17:00" }),
  t({ summary: "early", dueDate: "2026-12-07", dueTime: "08:00" }),
  t({ summary: "a-allday-noprio", dueDate: "2026-12-07", priority: 0 }),
  t({ summary: "c-allday-low", dueDate: "2026-12-07", priority: 9 }),
]).map((x) => x.summary)
assert.deepEqual(sameDay, ["early", "late", "c-allday-low", "a-allday-noprio", "b-allday"])
const doneSorted = M.sortTasks([
  t({ summary: "old", done: true, dueDate: "2026-11-01" }),
  t({ summary: "undated", done: true }),
  t({ summary: "recent", done: true, dueDate: "2026-12-01" }),
]).map((x) => x.summary)
assert.deepEqual(doneSorted, ["recent", "old", "undated"])
assert.equal(M.visibleTasks([t({ done: true }), t({})], false).length, 1)

const c = M.counts([t({ dueDate: "2026-12-01" }), t({ dueDate: "2026-12-06" }), t({}), t({ done: true })], now)
assert.deepEqual({ ...c }, { open: 3, overdue: 1, today: 1 })
assert.deepEqual({ ...M.counts([t({ dueDate: "2026-12-01", done: true })], now) }, { open: 0, overdue: 0, today: 0 })

// due input
for (const ok of ["", "today", "Tomorrow", "+3", "+10d", "2026-12-31", "2026-1-5 9:05", "mañana"]) assert.ok(M.dueInputValid(ok), ok)
for (const bad of ["2026-02-30", "next week", "2026-12-31 25:00", "12/31/2026"]) assert.ok(!M.dueInputValid(bad), bad)

// The form check must accept exactly what the helper accepts.
const dueCases = [
  "", "  ", "today", "HOY", "MAÑANA", "manana", " tomorrow ", "+0", "+999", "+10d",
  "2026-12-31", "2026-1-5", "2026-12-31 14:00", "2026-12-31t14:00", "2026-12-31T14:00", "2026-12-31 0:00", "2024-02-29",
  "+1000", "-1", "+3w", "+", "yesterday", "2026-02-29", "2026-13-01", "2026-00-10", "2026-12-00",
  "2026-12-31 24:00", "2026-12-31 10:60", "2026-12-31 10:5", "2026-12-31  10:00", "26-12-31", "2026/12/31",
]
const helper = fileURLToPath(new URL("../scripts/caldav-tasks", import.meta.url))
const py = spawnSync("python3", ["-I", "-c", `
import importlib.machinery as im, importlib.util as iu, json, sys
l = im.SourceFileLoader("m", sys.argv[1]); s = iu.spec_from_loader("m", l); m = iu.module_from_spec(s); l.exec_module(m)
out = []
for c in json.loads(sys.argv[2]):
    try:
        m.parse_due_input(c); out.append(True)
    except m.Fail:
        out.append(False)
print(json.dumps(out))
`, helper, JSON.stringify(dueCases)], { encoding: "utf8" })
if (py.error || py.status !== 0) {
  console.log("model tests: skipped due-input parity (python3 unavailable)")
} else {
  const accepted = JSON.parse(py.stdout)
  dueCases.forEach((c, i) => assert.equal(M.dueInputValid(c), accepted[i], `due parity: ${JSON.stringify(c)}`))
}
assert.equal(M.dueInput(t({ dueDate: "2026-12-24", dueTime: "14:30" })), "2026-12-24 14:30")
assert.equal(M.dueInput(t({ dueDate: "2026-12-24", dueAllDay: true })), "2026-12-24")

// argv: shell metacharacters stay one inert argument each
const a = M.saveArgs("", { summary: " $(rm -rf ~); `x` ", description: "a\nb", due: "today", priorityLevel: "medium" })
assert.deepEqual([...a], ["create", "--summary", "$(rm -rf ~); `x`", "--description", "a\nb", "--due", "today", "--priority", "5"])
assert.equal(M.saveArgs("/caldav/MzU/a.ics", { summary: "x" })[0], "update")

// result parsing
assert.equal(M.parseResult("garbage").ok, false)
const r = M.parseResult(JSON.stringify({ ok: false, kind: "conflict", error: "e", tasks: [{ href: "/a.ics", summary: "y" }] }))
assert.equal(r.kind, "conflict")
assert.equal(r.tasks.length, 1)

assert.equal(M.clampIndex(5, 3), 2)
assert.equal(M.clampIndex(0, 0), -1)

// doctor report parsing
assert.equal(M.parseDoctor("nope"), null)
const d = M.parseDoctor(JSON.stringify({ ok: false, suggestedUrl: "javascript:alert(1)",
  checks: [{ id: "pass", label: "<b>x</b>", status: "weird", fix: "y".repeat(900) }] }))
assert.equal(d.checks[0].status, "fail")
assert.equal(d.checks[0].label, "<b>x</b>")
assert.equal(d.checks[0].fix.length, 400)
assert.equal(d.suggestedUrl, "")
assert.equal(M.parseDoctor(JSON.stringify({ ok: false, checks: [], suggestedUrl: "https://radicale.example.ts.net/u/tasks/" })).suggestedUrl, "https://radicale.example.ts.net/u/tasks/")
assert.ok(M.needsDoctor("auth") && M.needsDoctor("setup") && M.needsDoctor("network"))
assert.ok(!M.needsDoctor("conflict") && !M.needsDoctor("input"))

// terminal command: quoted, and refused for unsafe settings
assert.equal(M.doctorCommand("/home/a b/x", "https://radicale.example.ts.net/u/tasks/", "caldav/user", "caldav/password"),
  "python3 -I '/home/a b/x' --url 'https://radicale.example.ts.net/u/tasks/' --user-entry 'caldav/user' --pass-entry 'caldav/password' doctor")
assert.equal(M.doctorCommand("/x", "https://e.com/'; rm -rf ~; '", "U", "P"), null)
assert.equal(M.doctorCommand("/x", "https://e.com/a/", "U$(id)", "P"), null)
assert.equal(M.doctorCommand("/x", "https://e.com/a/", "../../etc", "P"), null)
assert.equal(M.doctorCommand("/it's", "https://e.com/a/", "U", "P").startsWith("python3 -I '/it'\\''s'"), true)

// ---- subtasks ----------------------------------------------------------------

// sanitize keeps the link fields, bounded
const linked = M.sanitizeTasks([{ href: "/l/a.ics", uid: "u".repeat(300), parentUid: 7 }])[0]
assert.equal(linked.uid.length, 200)
assert.equal(linked.parentUid, "7")
assert.equal(M.sanitizeTasks([{ href: "/l/a.ics" }])[0].parentUid, "")

// shared fixture: same rows as the mirador tile (tests/mirador_panel_test.py)
const fx = JSON.parse(readFileSync(new URL("./fixtures/tree.json", import.meta.url), "utf8"))
const fxTasks = M.sanitizeTasks(fx.tasks)
const rowKey = (r) => `${r.depth} ${r.task.uid} ${r.childDone}/${r.childCount}${r.collapsed ? " folded" : ""}`
for (const c of fx.cases)
  assert.deepEqual([...M.treeRows(fxTasks, c.showDone, c.collapsed).map(rowKey)], c.rows, JSON.stringify(c.collapsed))

// what the fixture pins, spelled out
const open = [...M.treeRows(fxTasks, false, {}).map((r) => r.task.uid)]
assert.ok(open.indexOf("a1") === open.indexOf("a") + 1, "children right after parent")
assert.ok(open.indexOf("a1") < open.indexOf("a2"), "siblings: dated before undated")
assert.ok(open.includes("o"), "orphan shown as a root")
assert.ok(open.includes("b") && open.includes("b1"), "done parent kept as context for an open child")
assert.ok(!open.includes("c") && !open.includes("a3"), "done-only branches hidden")
assert.deepEqual(open.filter((u) => u === "l1" || u === "l2"), ["l1", "l2"], "loop shown once, not dropped")

// no flat-list regression: every task appears exactly once when showing all
const all = M.treeRows(fxTasks, true, {}).map((r) => r.task.href)
assert.equal(all.length, fxTasks.length)
assert.equal(new Set(all).size, fxTasks.length)

// self-parent is a root, not a loop
assert.deepEqual([...M.treeRows(M.sanitizeTasks([{ href: "/l/s.ics", uid: "s", parentUid: "s", summary: "Self" }]), false, {}).map(rowKey)], ["0 s 0/0"])

// depth cap: indentation stops at 4, nothing is lost
const chain = []
for (let i = 0; i < 7; i++) chain.push({ href: `/l/d${i}.ics`, uid: `d${i}`, summary: `D${i}`, parentUid: i ? `d${i - 1}` : "" })
assert.deepEqual([...M.treeRows(M.sanitizeTasks(chain), false, {}).map((r) => r.depth)], [0, 1, 2, 3, 4, 4, 4])

// counts for the confirmations
assert.equal(M.descendantCount(fxTasks, "a"), 4)
assert.equal(M.openDescendantCount(fxTasks, "a"), 3)
assert.equal(M.openDescendantCount(fxTasks, ""), 0)
assert.equal(M.descendantCount(fxTasks, "l1"), 1, "loop counted once")

// h: jump to the parent row
const rows = M.treeRows(fxTasks, false, {})
assert.equal(rows[M.parentRowIndex(rows, open.indexOf("g"))].task.uid, "a2")
assert.equal(M.parentRowIndex(rows, open.indexOf("a")), -1)
assert.equal(M.parentRowIndex(rows, open.indexOf("o")), -1, "orphan: parent not listed")

// argv for subtasks
assert.deepEqual([...M.saveArgs("", { summary: "s" }, "p1")].slice(-2), ["--parent", "p1"])
assert.ok(!M.saveArgs("/l/a.ics", { summary: "s" }, "p1").includes("--parent"), "edit never re-parents")
assert.ok(!M.saveArgs("", { summary: "s" }).includes("--parent"))
assert.deepEqual([...M.toggleArgs({ href: "/l/a.ics", etag: '"e"' }, true)], ["toggle", "--href", "/l/a.ics", "--etag", '"e"', "--children"])
assert.deepEqual([...M.toggleArgs({ href: "/l/a.ics", etag: '"e"' }, false)], ["toggle", "--href", "/l/a.ics", "--etag", '"e"'])
assert.deepEqual([...M.deleteArgs({ href: "/l/a.ics", etag: '"e"' }, true)], ["delete", "--href", "/l/a.ics", "--etag", '"e"', "--cascade"])

// ---- settings -----------------------------------------------------------
// https only, normalized to a trailing slash, nothing else gets through
assert.equal(M.normalizeUrl("https://server.test/me/list"), "https://server.test/me/list/")
assert.equal(M.normalizeUrl("  https://server.test/me/list/  "), "https://server.test/me/list/")
assert.equal(M.normalizeUrl("https://server.test:8443/x/"), "https://server.test:8443/x/")
assert.equal(M.normalizeUrl("http://server.test/"), "")
assert.equal(M.normalizeUrl("https://user:pass@server.test/"), "")
assert.equal(M.normalizeUrl("https://server.test/a b/"), "")
assert.equal(M.normalizeUrl("javascript:alert(1)"), "")
assert.equal(M.normalizeUrl("https://server.test/../etc/"), "")
assert.equal(M.normalizeUrl(""), "")
assert.equal(M.normalizeUrl(null), "")

// what the form refuses before any round trip
const okForm = { url: "https://server.test/me/list/", username: "me", auth: "auto" }
assert.equal(M.connectionProblem(okForm), "")
assert.equal(M.connectionProblem({ ...okForm, url: "" }), "settings.needUrl")
assert.equal(M.connectionProblem({ ...okForm, url: "server.test/x" }), "settings.needHttps")
assert.equal(M.connectionProblem({ ...okForm, url: "https:///x" }), "settings.badUrl")
assert.equal(M.connectionProblem({ ...okForm, username: "  " }), "settings.needUser")
assert.equal(M.connectionProblem({ ...okForm, auth: "nope" }), "settings.badAuth")
assert.equal(M.connectionProblem({ ...okForm, auth: "pass" }), "settings.needPassEntries")
assert.equal(M.connectionProblem({ ...okForm, auth: "pass", userEntry: "U", passEntry: "P" }), "")

// argv for `config set`: the password is a flag, never a value
const setArgs = [...M.configSetArgs({ ...okForm, password: true }, true)]
assert.deepEqual(setArgs.slice(0, 4), ["config", "set", "--url", "https://server.test/me/list/"])
assert.ok(setArgs.includes("--password-stdin"), "typed password travels on stdin")
assert.ok(setArgs.includes("--test"), "save validates first")
assert.ok(!setArgs.some((a) => a.startsWith("hunter2")), "no secret on argv")
assert.ok(!M.configSetArgs({ ...okForm, password: false }, false).includes("--password-stdin"),
  "no stdin flag when nothing was typed")
const passArgs = [...M.configSetArgs({ ...okForm, auth: "pass", userEntry: "U", passEntry: "P" }, false)]
assert.ok(passArgs.includes("--user-entry") && passArgs.includes("--pass-entry"))
assert.ok(!passArgs.includes("--password-stdin"))

// argv for the test and the list picker
assert.deepEqual([...M.configTestArgs({ ...okForm, password: true })].slice(0, 3), ["config", "test", "--url"])
assert.deepEqual([...M.listsArgs(okForm)].slice(0, 1), ["lists"])
assert.ok(M.listsArgs({ ...okForm, password: true }).includes("--password-stdin"))

// `config show`, bounded and typed
const cfg = M.parseConfig(JSON.stringify({
  ok: true, url: "https://server.test/me/list/", username: "me", auth: "keyring", path: "/home/me/.config/omarchy/caldav-tasks.json",
  mode: "0o600", keyringAvailable: true, keyringFound: true,
  config: { credentials: {}, pass: { user: "U", password: "P" } },
}))
assert.equal(cfg.ok, true)
assert.equal(cfg.url, "https://server.test/me/list/")
assert.equal(cfg.auth, "keyring")
assert.equal(cfg.keyringFound, true)
assert.equal(cfg.hasFilePassword, false)
assert.equal(cfg.userEntry, "U")
assert.equal(cfg.mode, "0o600")
assert.equal(M.parseConfig("not json").ok, false)
assert.equal(M.parseConfig(JSON.stringify({ ok: true, auth: "bogus" })).auth, "auto")
assert.equal(M.passwordSource(cfg), "keyring")
assert.equal(M.passwordSource(M.parseConfig(JSON.stringify({ ok: true, config: { credentials: { password: "x" } } }))), "file")
assert.equal(M.passwordSource(M.parseConfig(JSON.stringify({ ok: false }))), "")

// `lists`: only https entries, over-long names bounded
const lists = M.parseLists(JSON.stringify({
  ok: true,
  lists: [
    { name: "Tasks", url: "https://server.test/me/tasks/" },
    { name: "Bad", url: "javascript:alert(1)" },
    { name: "", url: "https://server.test/me/other/" },
    { name: "x".repeat(200), url: "https://server.test/me/long/" },
  ],
}))
assert.equal(lists.ok, true)
assert.deepEqual([...lists.lists.map((l) => l.url)], ["https://server.test/me/tasks/", "https://server.test/me/other/", "https://server.test/me/long/"])
assert.equal(lists.lists[1].name, "https://server.test/me/other/", "no name falls back to the url")
assert.equal(lists.lists[2].name.length, 80)
assert.equal(M.parseLists("{}").lists.length, 0)

// `config test`
const good = M.parseTest(JSON.stringify({ ok: true, login: true, collection: { name: "Tasks" } }))
assert.equal(good.ok, true)
assert.equal(good.collection, "Tasks")
const bad = M.parseTest(JSON.stringify({ ok: false, kind: "auth", error: "nope", fix: "check it", login: false, suggestedUrl: "https://server.test/me/tasks/" }))
assert.equal(bad.ok, false)
assert.equal(bad.kind, "auth")
assert.equal(bad.fix, "check it")
assert.equal(bad.suggestedUrl, "https://server.test/me/tasks/")
assert.equal(M.parseTest(JSON.stringify({ ok: false, suggestedUrl: "javascript:alert(1)" })).suggestedUrl, "")

// the mirador command is an absolute path beside the helper
assert.equal(M.miradorCommand("/home/me/.config/omarchy/plugins/jeridf.caldav-tasks/scripts/caldav-tasks"),
  "/home/me/.config/omarchy/plugins/jeridf.caldav-tasks/scripts/mirador-panel")
assert.equal(M.miradorCommand(""), "")

// the terminal check with no flags (the settings file holds the connection)
assert.equal(M.doctorCommandPlain("/home/me/.config/omarchy/plugins/jeridf.caldav-tasks/scripts/caldav-tasks"),
  "python3 -I '/home/me/.config/omarchy/plugins/jeridf.caldav-tasks/scripts/caldav-tasks' doctor")
assert.equal(M.doctorCommandPlain(""), null)

// a sibling script's absolute path, never a made-up name
assert.equal(M.scriptPath("/p/jeridf.caldav-tasks/scripts/caldav-tasks", "calinator-mirror"),
  "/p/jeridf.caldav-tasks/scripts/calinator-mirror")
assert.equal(M.scriptPath("", "calinator-mirror"), "")
assert.equal(M.scriptPath("/p/x/scripts/caldav-tasks", "../evil"), "")

// the calinator mirror's reply
const mirror = M.parseMirror(JSON.stringify({ ok: true, written: 4, removed: 1, skipped: 2,
  calendar: "/home/me/.local/share/omarchy/caldav-tasks/calinator/tasks",
  addAccountCommand: "calinator accounts add vdir /home/me/.local/share/omarchy/caldav-tasks/calinator" }))
assert.equal(mirror.ok, true)
assert.equal(mirror.written, 4)
assert.equal(mirror.removed, 1)
assert.equal(mirror.folder.endsWith("/calinator/tasks"), true)
assert.ok(mirror.addAccountCommand.startsWith("calinator accounts add vdir "))
assert.equal(M.parseMirror(JSON.stringify({ ok: true, addAccountCommand: "rm -rf /" })).addAccountCommand, "")
assert.equal(M.parseMirror("nope").ok, false)
assert.equal(M.parseMirror(JSON.stringify({ ok: true, written: 99999 })).written, 5000)

// `config show` says whether a settings file exists
assert.equal(M.parseConfig(JSON.stringify({ ok: true, exists: true, url: "https://s.test/x/" })).exists, true)
assert.equal(M.parseConfig(JSON.stringify({ ok: true, url: "https://s.test/x/" })).exists, false)

{
  const [old] = M.sanitizeTasks([{ href: "/l/t.ics", etag: '"v1"', summary: "work",
    priority: 3, description: "abc", dueDate: "2026-12-01" }])
  const form = { summary: "work", priorityLevel: "high", description: "abc", due: "2026-12-01" }
  const base = ["update", "--href", old.href, "--etag", '"v1"']
  assert.deepEqual([...M.saveArgs(old.href, form, "", old)], [])
  assert.deepEqual([...M.saveArgs(old.href, { ...form, due: "", description: "" }, "", old)],
    [...base, "--description", "", "--due", ""])
  assert.deepEqual([...M.saveArgs(old.href, { ...form, summary: "new" }, "", old)], [...base, "--summary", "new"])
  const review = M.reviewFields(old, ["mine", form.due, "high", "abc"],
    { ...old, summary: "phone", description: "new notes" })
  assert.equal(review[0].editable, true)
  assert.equal(review[3].editable, false)
  for (const tag of ["", 'W/"v1"', "*"]) {
    assert.equal(M.sanitizeTasks([{ ...old, etag: tag }])[0].etag, "")
  }
}
// Run the panel's JS handlers with isolated process/timer doubles, never the desktop.
const panelSource = readFileSync(new URL("../Panel.qml", import.meta.url), "utf8")
function panelHandlers(names, env) {
  const functions = names.map(name => {
    const start = panelSource.indexOf("  function " + name + "(")
    assert.ok(start >= 0, name)
    return panelSource.slice(start, panelSource.indexOf("\n  }", start) + 4)
  })
  return vm.runInNewContext(functions.join("\n") + "\n({" + names.join(",") + "})", env)
}
{
  const root = {pendingKind: "toggle", busy: true}
  const panel = panelHandlers(["finish", "run"], {root, Model: M, helper: {running: false},
    watchdog: {stop() {}}, runDoctor() {}, strings: {t() { return {arg() { return this }} }}})
  panel.finish(JSON.stringify({ok: false, unknown: true, kind: "network", confirmed: 1}))
  assert.equal(root.stale, true)
  assert.equal(panel.run([], "toggle"), false)
  root.pendingKind = "list"
  panel.finish(JSON.stringify({ok: true, tasks: []}))
  assert.equal(root.stale, false)
  root.pendingKind = "delete"
  panel.finish(JSON.stringify({ok: false, kind: "conflict", confirmed: 1, tasks: [{href: "/p.ics"}]}))
  assert.equal(root.tasks[0].href, "/p.ics")
  assert.equal(root.stale, false)
}
{
  let starts = 0, scheduled = false
  const root = {mirrorTasks: true, mirrorScript: "/stub", errorText: ""}
  const mirrorProc = {running: false}
  const mirrorDelay = {restart() { scheduled = true }, stop() { scheduled = false }}
  const env = {root, Model: M, mirrorProc, mirrorDelay, watchdog: {stop() {}}, runDoctor() {},
    strings: {t() { return {arg() { return this }} }}}
  const panel = panelHandlers(["finish", "queueMirror", "runMirror", "finishMirror"], env)
  Object.assign(env, panel)
  function tick() {
    if (!scheduled) return
    panel.runMirror()
    if (mirrorProc.running) starts++
  }
  function exit() {
    mirrorProc.running = false
    vm.runInNewContext(panelSource.match(/onExited: (if \(root\.mirrorQueued[^\n]+)/)[1], env)
  }
  for (const kind of ["save", "save", "toggle", "delete"]) {
    root.pendingKind = kind
    panel.finish(JSON.stringify({ok: true, tasks: []}))
    assert.equal(scheduled, true)
  }
  tick()
  assert.equal(starts, 1)
  for (const kind of ["delete", "toggle"]) {
    root.pendingKind = kind
    panel.finish(JSON.stringify({ok: false, kind: "conflict", confirmed: 1, tasks: []}))
  }
  assert.equal(root.mirrorQueued, true)
  assert.equal(scheduled, false)
  root.errorText = "task error"
  panel.finishMirror('{"ok":false,"error":"mirror error"}')
  assert.equal(root.mirrorError, "mirror error")
  assert.equal(root.errorText, "task error")
  exit()
  tick()
  assert.equal(starts, 2)
  panel.queueMirror()
  root.mirrorTasks = false
  exit()
  tick()
  panel.runMirror()
  assert.equal(mirrorProc.running, false)
  assert.equal(starts, 2)
}
{
  const noon = new Date(2026, 0, 1, 12)
  const tasks = [
    { uid: "p", href: "/p", summary: "Parent", done: true, dueDate: "2026-01-01" },
    { uid: "c", href: "/c", parentUid: "p", dueDate: "2026-01-01" },
    { uid: "t", href: "/t", dueDate: "2026-01-01", dueTime: "11:30", dueEpoch: +noon - 1800000 },
    { uid: "n", href: "/n", dueDate: "2026-01-02" }
  ]
  assert.equal(M.treeRows(tasks, false, {p:true}).length, 3)
  const rows = M.todayRows(tasks, noon)
  assert.equal(rows[1].context, "Parent")
  assert.deepEqual(Array.from(rows, r => r.group), ["overdue", "today"])
  for (const time of [noon, new Date(2026, 0, 2)]) {
    const tally = M.counts(tasks, time)
    assert.equal(M.todayRows(tasks, time).length, tally.overdue + tally.today)
  }
}
{
  const clock = new Date(2026, 11, 31)
  for (const [title, suffix] of [["Grade papers", "tomorrow 14:00 !high"], ["Revisar", "mañana 14:00 !alta"]]) {
    const parsed = M.capture(title + " " + suffix, clock)
    assert.equal(parsed.summary, title)
    assert.equal(parsed.due, "2027-01-01 14:00")
    assert.equal(parsed.priorityLevel, "high")
    assert.equal(M.saveArgs("", parsed)[0], "create")
  }
  for (const [input, due] of [
    ["Call today at 16:00", "2026-12-31 16:00"],
    ["Call TOMORROW AT 09:15 #work !high", "2027-01-01 09:15"],
    ["Revisar hoy a las 16:00", "2026-12-31 16:00"],
    ["Reunión mañana a la 1:30", "2027-01-01 1:30"],
    ["Call 2027-01-02 at 10:30", "2027-01-02 10:30"]
  ]) {
    const parsed = M.capture(input, clock)
    assert.equal(parsed.summary, input.split(" ")[0])
    const args = M.saveArgs("", parsed)
    assert.equal(args[args.indexOf("--due") + 1], due)
  }
  const tagged = "Call about consultation today at 16:30 #personal"
  const parsed = M.capture(tagged, clock)
  assert.equal(parsed.summary, "Call about consultation")
  assert.equal(parsed.due, "2026-12-31 16:30")
  assert.equal(parsed.categories, "personal")
  assert.equal(M.missedSchedule(tagged, parsed), false)
  assert.equal(M.missedSchedule(tagged, {due: ""}), true)
  for (const line of ["Call today at 25:30 #personal", "Leer hoy a las 16:30 ???"]) {
    assert.equal(M.missedSchedule(line, M.capture(line, clock)), true)
  }
  assert.equal(M.missedSchedule("Call about consultation", {due: ""}), false)
  for (const title of ["Call at 16:00", "Call today at 26:00", "Call today at", "Read 14:00", "Call today tomorrow", "Buy !alta !baja", "Do today 25:00", "mañana"])
    assert.equal(M.capture(title, clock).summary, title)
}
{
  const tags = ["uno, dos", "a\\b", "Investigación"]
  assert.deepEqual([...M.parseCategories(M.categoryText(tags))], tags)
  const parsed = M.capture("Leer mañana #SLA #docencia !alta", now)
  assert.equal(parsed.summary, "Leer")
  assert.equal(parsed.categories, "SLA, docencia")
  assert.equal(JSON.parse(M.saveArgs("", parsed).at(-1))[1], "docencia")
  const tasks = M.sanitizeTasks([
    { href: "/a.ics", summary: "Revisión", description: "Español", categories: tags, dueDate: "2026-12-06" },
    { href: "/b.ics", summary: "Clases", categories: ["docencia"] }
  ])
  const rows = q => M.viewRows(tasks, false, false, {}, now, q)
  assert.equal(rows("revision español #investigacion")[0].task.href, "/a.ics")
  assert.equal(rows("INVESTIGACIÓN").length, 1)
  assert.equal(rows("#doc").length, 0)
  assert.equal(rows("#docencia").length, 1)
  assert.equal(M.viewRows(tasks, true, false, {}, now, "#docencia").length, 0)
  assert.equal(rows("")[M.selectionIndex(rows(""), "/b.ics", 0)].task.href, "/b.ics")
  const form = {summary: "Revisión", description: "Español", categories: "", due: "2026-12-06", priorityLevel: "none"}
  assert.deepEqual([...M.saveArgs("/a.ics", form, "", tasks[0])].slice(-2), ["--categories", "[]"])
}
{
  const a = {href: "/a.ics", etag: '"v1"', dueDate: "2026-12-06", summary: "A"}
  const b = {...a, href: "/b.ics", summary: "B"}
  assert.deepEqual([...M.tomorrowArgs(a)], ["update", "--href", a.href, "--etag", a.etag, "--tomorrow"])
  for (const skipped of [null, {...a, done: true}, {...a, hasRecurrence: true}, {...a, etag: ""}])
    assert.equal(M.tomorrowArgs(skipped).length, 0)
  const after = M.todayRows([a, {...b, dueDate: "2026-12-07"}], now)
  assert.equal(after[M.selectionIndex(after, b.href, 1)].task.href, a.href)
  assert.equal(M.selectionIndex([], a.href, 0), -1)
}
console.log("model tests: ok")
