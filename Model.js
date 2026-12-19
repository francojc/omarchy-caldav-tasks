.pragma library

// Pure helpers for the CalDAV Tasks plugin. No Qt types, so the tests
// in tests/model.test.mjs can load this file under node.

var MAX_TASKS = 1000

// iCalendar PRIORITY: 0 none, 1-4 high, 5 medium, 6-9 low.
function priorityLevel(p) {
  var n = Number(p) || 0
  if (n <= 0) return "none"
  if (n <= 4) return "high"
  if (n === 5) return "medium"
  return "low"
}

// What the form's priority chips write back.
function priorityValue(level) {
  if (level === "high") return 1
  if (level === "medium") return 5
  if (level === "low") return 9
  return 0
}

function str(v, max) {
  var s = (v === undefined || v === null) ? "" : String(v)
  return s.length > max ? s.slice(0, max) : s
}

// Bound and type every field coming back from the helper before QML sees it.
function sanitizeTasks(raw) {
  if (!Array.isArray(raw)) return []
  var out = []
  for (var i = 0; i < raw.length && out.length < MAX_TASKS; i++) {
    var t = raw[i]
    if (!t || typeof t !== "object") continue
    var href = str(t.href, 400)
    if (!/^\/[A-Za-z0-9._@%+\/-]+\.ics$/.test(href)) continue
    out.push({
      href: href,
      summary: str(t.summary, 500),
      description: str(t.description, 8000),
      done: t.done === true,
      priority: Math.max(0, Math.min(9, Math.round(Number(t.priority) || 0))),
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(t.dueDate) ? t.dueDate : "",
      dueTime: /^\d{2}:\d{2}$/.test(t.dueTime) ? t.dueTime : "",
      dueEpoch: isFinite(Number(t.dueEpoch)) ? Number(t.dueEpoch) : 0,
      dueAllDay: t.dueAllDay === true,
      hasRecurrence: t.hasRecurrence === true,
      uid: str(t.uid, 200),
      parentUid: str(t.parentUid, 200)
    })
  }
  return out
}

function dateKey(d) {
  function pad(n) { return n < 10 ? "0" + n : String(n) }
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate())
}

// "overdue" | "today" | "soon" (within 3 days) | "later" | "none"
function dueState(task, now) {
  if (!task.dueDate) return "none"
  var today = dateKey(now)
  if (task.dueDate < today) return "overdue"
  if (task.dueDate === today) {
    if (task.dueTime && !task.dueAllDay && task.dueEpoch > 0 && task.dueEpoch < now.getTime()) return "overdue"
    return "today"
  }
  var soon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3)
  return task.dueDate <= dateKey(soon) ? "soon" : "later"
}

function prioRank(p) {
  // High first, none last.
  return p > 0 ? p : 10
}

// Open tasks: due soonest first (undated last), then priority, then title.
// Done tasks follow, most recently due first.
function sortTasks(tasks) {
  var copy = tasks.slice()
  copy.sort(function(a, b) {
    if (a.done !== b.done) return a.done ? 1 : -1
    if (!a.done) {
      var ad = a.dueDate ? a.dueDate + (a.dueTime || "99:99") : "9999"
      var bd = b.dueDate ? b.dueDate + (b.dueTime || "99:99") : "9999"
      if (ad !== bd) return ad < bd ? -1 : 1
      var pa = prioRank(a.priority), pb = prioRank(b.priority)
      if (pa !== pb) return pa - pb
    } else {
      var ad2 = a.dueDate || "", bd2 = b.dueDate || ""
      if (ad2 !== bd2) return ad2 < bd2 ? 1 : -1
    }
    return a.summary.toLowerCase() < b.summary.toLowerCase() ? -1 : (a.summary.toLowerCase() > b.summary.toLowerCase() ? 1 : 0)
  })
  return copy
}

// ---- subtasks ------------------------------------------------------------

var MAX_DEPTH = 4   // indentation stops growing here; deeper tasks still show

// Rows for the list: each task followed by its subtasks, siblings in
// sortTasks order. A task whose parent is missing (deleted, other list) is a
// root. Cycles can't hang it: every task is placed once, and tasks only
// reachable through a cycle become roots.
//
// With completed tasks hidden, a done task still shows when an open task
// sits below it, so the open subtask keeps its context.
//
// collapsed: { uid: true } – those tasks' subtasks are left out.
// Row: { task, depth, childCount, childDone, hasChildren, collapsed }
function treeRows(tasks, showDone, collapsed) {
  collapsed = collapsed || {}
  var byUid = {}, i
  for (i = 0; i < tasks.length; i++)
    if (tasks[i].uid && !byUid[tasks[i].uid]) byUid[tasks[i].uid] = tasks[i]
  function parentOf(t) {
    var p = t.parentUid && byUid[t.parentUid]
    return p && p !== t ? p : null
  }
  var kids = {}, roots = []
  for (i = 0; i < tasks.length; i++) {
    var p = parentOf(tasks[i])
    if (p) (kids[p.uid] = kids[p.uid] || []).push(tasks[i])
    else roots.push(tasks[i])
  }
  function childrenOf(t) { return t.uid && kids[t.uid] ? kids[t.uid] : [] }

  // Does t, or anything below it, still need doing? (memoised, cycle-safe)
  var openMemo = {}
  function hasOpen(t, stack) {
    if (!t.done) return true
    if (t.href in openMemo) return openMemo[t.href]
    stack = stack || {}
    if (stack[t.href]) return false
    stack[t.href] = true
    var c = childrenOf(t), r = false
    for (var j = 0; j < c.length && !r; j++) r = hasOpen(c[j], stack)
    openMemo[t.href] = r
    return r
  }

  var rows = [], placed = {}
  function place(t, depth) {
    if (placed[t.href]) return
    placed[t.href] = true
    var c = childrenOf(t), done = 0
    for (var j = 0; j < c.length; j++) if (c[j].done) done++
    var folded = c.length > 0 && collapsed[t.uid] === true
    rows.push({ task: t, depth: Math.min(depth, MAX_DEPTH), childCount: c.length,
                childDone: done, hasChildren: c.length > 0, collapsed: folded })
    if (folded) return
    var shown = sortTasks(c.filter(function(k) { return showDone || hasOpen(k) }))
    for (var k = 0; k < shown.length; k++) place(shown[k], depth + 1)
  }
  function placeAll(list) {
    var shown = sortTasks(list.filter(function(t) { return showDone || hasOpen(t) }))
    for (var j = 0; j < shown.length; j++) place(shown[j], 0)
  }
  placeAll(roots)
  // Tasks in a parent loop (a → b → a) are nobody's root. Show the first
  // member at the top level; the rest of the loop hangs below it as usual.
  function inLoop(t) {
    var seen = {}
    for (var q = parentOf(t); q; q = parentOf(q)) {
      if (q === t) return true
      if (seen[q.href]) return false
      seen[q.href] = true
    }
    return false
  }
  var loops = sortTasks(tasks.filter(function(t) { return !placed[t.href] && inLoop(t) }))
  for (i = 0; i < loops.length; i++) if (!placed[loops[i].href]) placeAll([loops[i]])
  return rows
}

// Every task below uid (any depth), cycle-safe.
function descendants(tasks, uid) {
  var kids = {}, i
  for (i = 0; i < tasks.length; i++) {
    var p = tasks[i].parentUid
    if (p && p !== tasks[i].uid) (kids[p] = kids[p] || []).push(tasks[i])
  }
  var out = [], seen = {}
  seen[uid] = true
  ;(function walk(u) {
    var c = kids[u] || []
    for (var j = 0; j < c.length; j++) {
      if (seen[c[j].uid]) continue
      seen[c[j].uid] = true
      out.push(c[j])
      walk(c[j].uid)
    }
  })(uid)
  return out
}

function openDescendantCount(tasks, uid) {
  return uid ? descendants(tasks, uid).filter(function(t) { return !t.done }).length : 0
}

function descendantCount(tasks, uid) {
  return uid ? descendants(tasks, uid).length : 0
}

// Index of the row for the parent of rows[i], or -1.
function parentRowIndex(rows, i) {
  if (i < 0 || i >= rows.length) return -1
  var p = rows[i].task.parentUid
  if (!p) return -1
  for (var j = i - 1; j >= 0; j--) if (rows[j].task.uid === p) return j
  return -1
}

function toggleArgs(task, withChildren) {
  var a = ["toggle", "--href", task.href]
  if (withChildren) a.push("--children")
  return a
}

function deleteArgs(href, cascade) {
  var a = ["delete", "--href", href]
  if (cascade) a.push("--cascade")
  return a
}

function visibleTasks(tasks, showDone) {
  var sorted = sortTasks(tasks)
  return showDone ? sorted : sorted.filter(function(t) { return !t.done })
}

function counts(tasks, now) {
  var open = 0, overdue = 0, today = 0
  for (var i = 0; i < tasks.length; i++) {
    if (tasks[i].done) continue
    open++
    var s = dueState(tasks[i], now)
    if (s === "overdue") overdue++
    else if (s === "today") today++
  }
  return { open: open, overdue: overdue, today: today }
}

// Text the edit form starts from for a task's due date.
function dueInput(task) {
  if (!task || !task.dueDate) return ""
  return task.dueTime && !task.dueAllDay ? task.dueDate + " " + task.dueTime : task.dueDate
}

// Mirror of the helper's accepted formats, so the form can flag a typo
// before a round trip.
function dueInputValid(text) {
  var t = String(text || "").trim().toLowerCase()
  if (t === "") return true
  if (["today", "tomorrow", "hoy", "mañana", "manana"].indexOf(t) >= 0) return true
  if (/^\+\d{1,3}d?$/.test(t)) return true
  var m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ t](\d{1,2}):(\d{2}))?$/.exec(t)
  if (!m) return false
  var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  if (d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return false
  if (m[4] !== undefined && (Number(m[4]) > 23 || Number(m[5]) > 59)) return false
  return true
}

// Arguments after the global flags for a save from the form. Every value is
// its own argv entry: nothing here goes through a shell.
function saveArgs(href, form, parentUid) {
  var args = href ? ["update", "--href", href] : ["create"]
  args.push("--summary", String(form.summary || "").trim())
  args.push("--description", String(form.description || ""))
  args.push("--due", String(form.due || "").trim())
  args.push("--priority", String(priorityValue(form.priorityLevel)))
  if (!href && parentUid) args.push("--parent", String(parentUid))
  return args
}

function parseResult(text) {
  var out = { ok: false, error: "", kind: "", tasks: null }
  var data
  try { data = JSON.parse(String(text || "").trim() || "null") } catch (e) { data = null }
  if (!data || typeof data !== "object") {
    out.error = "The task helper returned nothing readable"
    out.kind = "server"
    return out
  }
  out.ok = data.ok === true
  out.error = str(data.error, 300)
  out.kind = str(data.kind, 20)
  if (Array.isArray(data.tasks)) out.tasks = sanitizeTasks(data.tasks)
  return out
}

// Output of `caldav-tasks doctor --json`, typed and bounded for display.
function parseDoctor(text) {
  var out = { ok: false, checks: [], suggestedUrl: "" }
  var data
  try { data = JSON.parse(String(text || "").trim() || "null") } catch (e) { data = null }
  if (!data || typeof data !== "object" || !Array.isArray(data.checks)) return null
  out.ok = data.ok === true
  var statuses = ["ok", "fail", "skip"]
  for (var i = 0; i < data.checks.length && i < 20; i++) {
    var c = data.checks[i]
    if (!c || typeof c !== "object") continue
    out.checks.push({
      id: str(c.id, 40),
      label: str(c.label, 120),
      status: statuses.indexOf(c.status) >= 0 ? c.status : "fail",
      detail: str(c.detail, 300),
      fix: str(c.fix, 400)
    })
  }
  var url = str(data.suggestedUrl, 300)
  out.suggestedUrl = safeUrl(url) ? url : ""
  return out
}

// Sync failures a setup check can explain. A conflict is one task changing
// under an edit and a bad form value is the user's to fix; anything else
// may be the environment.
function needsDoctor(kind) {
  return kind !== "conflict" && kind !== "input"
}

// Settings go into a shell command line for the terminal check, so only
// shapes that need no quoting beyond single quotes get through.
function safeUrl(u) {
  return /^https:\/\/[A-Za-z0-9.-]+(:\d+)?\/[A-Za-z0-9._~%\/-]*$/.test(String(u || ""))
}

function safeEntry(e) {
  return /^[A-Za-z0-9._@+\/-]{1,200}$/.test(String(e || "")) && String(e).indexOf("..") < 0
}

function shellQuote(s) {
  return "'" + String(s).replace(/'/g, "'\\''") + "'"
}

// The command the floating terminal runs: the doctor, interactive, so a
// terminal pinentry can ask for the GPG passphrase. Null if a setting has a
// shape we won't put on a command line.
function doctorCommand(helperPath, url, userEntry, passEntry) {
  if (!safeUrl(url) || !safeEntry(userEntry) || !safeEntry(passEntry)) return null
  return ["python3", "-I", shellQuote(helperPath),
          "--url", shellQuote(url),
          "--user-entry", shellQuote(userEntry),
          "--pass-entry", shellQuote(passEntry), "doctor"].join(" ")
}

function clampIndex(i, length) {
  if (length <= 0) return -1
  return Math.max(0, Math.min(length - 1, i))
}
