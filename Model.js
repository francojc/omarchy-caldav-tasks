.pragma library

// Pure helpers for the Mailbox.org Tasks plugin. No Qt types, so the tests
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
      hasRecurrence: t.hasRecurrence === true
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
function saveArgs(href, form) {
  var args = href ? ["update", "--href", href] : ["create"]
  args.push("--summary", String(form.summary || "").trim())
  args.push("--description", String(form.description || ""))
  args.push("--due", String(form.due || "").trim())
  args.push("--priority", String(priorityValue(form.priorityLevel)))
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

function clampIndex(i, length) {
  if (length <= 0) return -1
  return Math.max(0, Math.min(length - 1, i))
}
