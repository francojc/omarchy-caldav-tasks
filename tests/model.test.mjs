// node tests/model.test.mjs
import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import vm from "node:vm"

const src = readFileSync(new URL("../Model.js", import.meta.url), "utf8").replace(".pragma library", "")
const M = {}
vm.runInNewContext(src + "\nObject.assign(M, {parseDoctor, needsDoctor, safeUrl, safeEntry, doctorCommand, priorityLevel, priorityValue, sanitizeTasks, dueState, sortTasks, visibleTasks, counts, dueInput, dueInputValid, saveArgs, parseResult, clampIndex})", { M })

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

// sorting
const sorted = M.sortTasks([
  t({ summary: "none" }),
  t({ summary: "done", done: true }),
  t({ summary: "later", dueDate: "2027-01-01" }),
  t({ summary: "soon-low", dueDate: "2026-12-07", priority: 9 }),
  t({ summary: "soon-high", dueDate: "2026-12-07", priority: 1 }),
]).map((x) => x.summary)
assert.deepEqual(sorted, ["soon-high", "soon-low", "later", "none", "done"])
assert.equal(M.visibleTasks([t({ done: true }), t({})], false).length, 1)

const c = M.counts([t({ dueDate: "2026-12-01" }), t({ dueDate: "2026-12-06" }), t({}), t({ done: true })], now)
assert.deepEqual({ ...c }, { open: 3, overdue: 1, today: 1 })

// due input
for (const ok of ["", "today", "Tomorrow", "+3", "+10d", "2026-12-31", "2026-1-5 9:05", "mañana"]) assert.ok(M.dueInputValid(ok), ok)
for (const bad of ["2026-02-30", "next week", "2026-12-31 25:00", "12/31/2026"]) assert.ok(!M.dueInputValid(bad), bad)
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
assert.equal(M.parseDoctor(JSON.stringify({ ok: false, checks: [], suggestedUrl: "https://dav.mailbox.org/caldav/MzU/" })).suggestedUrl, "https://dav.mailbox.org/caldav/MzU/")
assert.ok(M.needsDoctor("auth") && M.needsDoctor("setup") && M.needsDoctor("network"))
assert.ok(!M.needsDoctor("conflict") && !M.needsDoctor("input"))

// terminal command: quoted, and refused for unsafe settings
assert.equal(M.doctorCommand("/home/a b/x", "https://dav.mailbox.org/caldav/MzU/", "MAILBOX/U", "MAILBOX/P"),
  "python3 -I '/home/a b/x' --url 'https://dav.mailbox.org/caldav/MzU/' --user-entry 'MAILBOX/U' --pass-entry 'MAILBOX/P' doctor")
assert.equal(M.doctorCommand("/x", "https://e.com/'; rm -rf ~; '", "U", "P"), null)
assert.equal(M.doctorCommand("/x", "https://e.com/a/", "U$(id)", "P"), null)
assert.equal(M.doctorCommand("/x", "https://e.com/a/", "../../etc", "P"), null)
assert.equal(M.doctorCommand("/it's", "https://e.com/a/", "U", "P").startsWith("python3 -I '/it'\\''s'"), true)

console.log("model tests: ok")
