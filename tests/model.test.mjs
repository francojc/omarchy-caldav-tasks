// node tests/model.test.mjs
import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import vm from "node:vm"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const src = readFileSync(new URL("../Model.js", import.meta.url), "utf8").replace(".pragma library", "")
const M = {}
vm.runInNewContext(src + "\nObject.assign(M, {parseDoctor, needsDoctor, safeUrl, safeEntry, doctorCommand, priorityLevel, priorityValue, sanitizeTasks, dueState, sortTasks, visibleTasks, counts, dueInput, dueInputValid, saveArgs, parseResult, clampIndex, treeRows, descendants, openDescendantCount, descendantCount, parentRowIndex, toggleArgs, deleteArgs})", { M })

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
assert.equal(M.doctorCommand("/home/a b/x", "https://radicale.example.ts.net/u/tasks/", "SELFHOSTED/U", "SELFHOSTED/P"),
  "python3 -I '/home/a b/x' --url 'https://radicale.example.ts.net/u/tasks/' --user-entry 'SELFHOSTED/U' --pass-entry 'SELFHOSTED/P' doctor")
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
assert.deepEqual([...M.toggleArgs({ href: "/l/a.ics" }, true)], ["toggle", "--href", "/l/a.ics", "--children"])
assert.deepEqual([...M.toggleArgs({ href: "/l/a.ics" }, false)], ["toggle", "--href", "/l/a.ics"])
assert.deepEqual([...M.deleteArgs("/l/a.ics", true)], ["delete", "--href", "/l/a.ics", "--cascade"])

console.log("model tests: ok")
