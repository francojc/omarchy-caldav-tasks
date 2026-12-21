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
      etag: typeof t.etag === "string" && /^"[!#-~]{0,510}"$/.test(t.etag) ? t.etag : "",
      categories: Array.isArray(t.categories) ? t.categories.slice(0, 64).map(function(s) { return str(s, 256) }) : [],
      categoriesClipped: !!t.categoriesClipped,
      summaryClipped: !!t.summaryClipped || String(t.summary || "").length > 500,
      descriptionClipped: !!t.descriptionClipped || String(t.description || "").length > 8000,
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

function cascadeScope(tasks, task) {
  var scope = {}
  descendants(tasks, task.uid).forEach(function(t) { scope[t.href] = t.etag })
  return JSON.stringify(scope)
}

function tomorrowArgs(task) {
  if (!task || task.done || task.hasRecurrence || !task.etag) return []
  return ["update", "--href", task.href, "--etag", task.etag, "--tomorrow"]
}

function toggleArgs(task, withChildren) {
  var a = ["toggle", "--href", task.href, "--etag", task.etag]
  if (withChildren) a.push("--children")
  return a
}

function deleteArgs(task, cascade) {
  var a = ["delete", "--href", task.href, "--etag", task.etag]
  if (cascade) a.push("--cascade")
  return a
}

function visibleTasks(tasks, showDone) {
  var sorted = sortTasks(tasks)
  return showDone ? sorted : sorted.filter(function(t) { return !t.done })
}

// Focused views bypass folds. Parents are context, not extra selectable rows.
function flatRows(tasks, matches) {
  var parents = Object.create(null)
  tasks.forEach(function(t) { if (t.uid) parents[t.uid] = t })
  return matches.map(function(t) {
    var parent = parents[t.parentUid]
    return { task: t, depth: 0, childCount: 0, childDone: 0, hasChildren: false,
             collapsed: false, context: parent && parent !== t ? parent.summary : "" }
  })
}

function foldedText(value) {
  return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
}

function viewRows(tasks, today, showDone, collapsed, now, query) {
  var words = foldedText(query).trim()
  if (!words) return today ? todayRows(tasks, now) : treeRows(tasks, showDone, collapsed)
  var terms = words.split(/\s+/)
  var rows = today ? todayRows(tasks, now) : flatRows(tasks, sortTasks(tasks.filter(function(t) {
    return showDone || !t.done
  })))
  return rows.filter(function(row) {
    var t = row.task
    var tags = (t.categories || []).map(foldedText)
    var body = foldedText(t.summary + "\n" + t.description) + "\n" + tags.join("\n")
    return terms.every(function(term) {
      return term[0] === "#" ? tags.indexOf(term.slice(1)) >= 0 : body.indexOf(term) >= 0
    })
  })
}

function selectionIndex(rows, href, fallback) {
  for (var i = 0; i < rows.length; i++) if (rows[i].task.href === href) return i
  return clampIndex(fallback, rows.length)
}

function todayRows(tasks, now) {
  var late = [], today = []
  tasks.forEach(function(t) {
    if (t.done) return
    var state = dueState(t, now)
    if (state === "overdue") late.push(t)
    else if (state === "today") today.push(t)
  })
  return flatRows(tasks, sortTasks(late).concat(sortTasks(today))).map(function(row, i) {
    row.group = i < late.length ? "overdue" : "today"
    return row
  })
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

function categoryText(items) {
  return (items || []).map(function(s) { return s.replace(/[\\,]/g, "\\$&") }).join(", ")
}

function parseCategories(text) {
  var items = [], part = ""
  for (var i = 0; i < text.length; i++) {
    if (text[i] === "\\" && (text[i+1] === "," || text[i+1] === "\\")) part += text[++i]
    else if (text[i] !== ",") part += text[i]
    else {
      if (part.trim()) items.push(part.trim())
      part = ""
    }
  }
  if (part.trim()) items.push(part.trim())
  return items
}

// Arguments after the global flags for a save from the form. Every value is
// its own argv entry: nothing here goes through a shell.
function saveArgs(href, form, parentUid, original) {
  var args = href ? ["update", "--href", href, "--etag", original ? original.etag : ""] : ["create"]
  var old = href && original
  var title = String(form.summary || "").trim()
  var notes = String(form.description || "")
  var due = String(form.due || "").trim()
  if (!old || (!old.summaryClipped && title !== old.summary.trim())) args.push("--summary", title)
  if (!old || (!old.descriptionClipped && notes !== old.description)) args.push("--description", notes)
  if (!old || due !== dueInput(old)) args.push("--due", due)
  if (!old || form.priorityLevel !== priorityLevel(old.priority)) args.push("--priority", String(priorityValue(form.priorityLevel)))
  if (form.categories !== undefined && !(old && old.categoriesClipped)
      && form.categories !== categoryText(old && old.categories))
    args.push("--categories", JSON.stringify(parseCategories(form.categories)))
  if (old && args.length === 5) return []
  if (!href && parentUid) args.push("--parent", String(parentUid))
  return args
}

// Distinguish an intentional plain title from a missed scheduling phrase.
function missedSchedule(text, parsed) {
  return !parsed.due && /(?:^|\s)(?:today|tomorrow|hoy|ma[ñn]ana|\d{4}-\d{1,2}-\d{1,2}|\+\d+d?)\s+(?:(?:at|a\s+las?)\s+)?\d{1,2}:\d{2}/i.test(text)
}

// Only unambiguous suffixes are metadata. Preserve the literal title otherwise.
function capture(text, now) {
  var title = String(text || "").trim()
  var literal = {summary: title, due: "", priorityLevel: "none"}
  var levels = {"!high":"high", "!alta":"high", "!medium":"medium", "!media":"medium",
                "!low":"low", "!baja":"low"}
  var days = {today:0, hoy:0, tomorrow:1, "mañana":1, manana:1}
  var day = "", time = "", level = "", tags = []
  while (title) {
    var match = /(?:^|\s)(\S+)$/.exec(title)
    var token = match[1].toLowerCase()
    if (/^#[^\s,#\\]+$/.test(token)) {
      tags.unshift(match[1].slice(1))
    } else if (Object.prototype.hasOwnProperty.call(levels, token)) {
      if (level) return literal
      level = levels[token]
    } else if (/^\d{1,2}:\d\d$/.test(token)) {
      if (time || day) return literal
      time = token
      // Consume a connector only between a recognized date and this time.
      var prefix = title.slice(0, match.index).trim()
      var connector = /(\S+)\s+(?:at|a\s+las?)$/i.exec(prefix)
      if (connector && dueInputValid(connector[1])) {
        title = prefix.slice(0, connector.index + connector[1].length)
        continue
      }
    } else if (dueInputValid(token)) {
      if (day) return literal
      if (/^\d{4}-/.test(token)) day = token
      else {
        var delta = token[0] === "+" ? parseInt(token.slice(1), 10) : days[token]
        day = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta))
      }
    } else break
    title = title.slice(0, match.index).trim()
  }
  var due = day + (time ? " " + time : "")
  if (!title || (time && !day) || !dueInputValid(due)) return literal
  return {summary: title, due: due, priorityLevel: level || "none", categories: categoryText(tags)}
}

function formValues(task) {
  return [task.summary, dueInput(task), priorityLevel(task.priority), task.description, categoryText(task.categories)]
}

function reviewFields(old, draft, fresh) {
  var before = formValues(old)
  var server = formValues(fresh)
  return draft.map(function(value, i) {
    var clipped = i === 0 ? fresh.summaryClipped : i === 3 ? fresh.descriptionClipped : i === 4 && fresh.categoriesClipped
    return { draft: value, server: server[i], clipped: !!clipped,
             editable: !clipped && value !== before[i] && value !== server[i] }
  })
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
  out.confirmed = Math.max(0, Math.min(MAX_TASKS, Number(data.confirmed) || 0))
  out.unknown = data.unknown === true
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
// The same check with no flags: the settings file already holds the
// connection. Null if the helper path has an unexpected shape.
function doctorCommandPlain(helperPath) {
  var p = String(helperPath || "")
  if (!/^[\/A-Za-z0-9._~%+-]+$/.test(p)) return null
  return ["python3", "-I", shellQuote(p), "doctor"].join(" ")
}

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

// ---- settings (connection file, keyring) ---------------------------------

var AUTH_MODES = ["auto", "keyring", "file", "pass"]

// The server address the helper will accept: https, a host, an optional port
// and a path; nothing else. Normalized to a trailing slash, or "" when the
// text is not usable.
function normalizeUrl(text) {
  var u = String(text === undefined || text === null ? "" : text).trim()
  if (u === "") return ""
  if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~%\/-]*)?$/.test(u)) return ""
  if (u.indexOf("..") >= 0) return ""
  return u.charAt(u.length - 1) === "/" ? u : u + "/"
}

// What is missing from the connection form, as an i18n key, or "" when it
// can be sent. Purely local: no round trip to say "that is not a URL".
function connectionProblem(form) {
  form = form || {}
  var raw = String(form.url === undefined || form.url === null ? "" : form.url).trim()
  if (raw === "") return "settings.needUrl"
  if (!/^https:\/\//i.test(raw)) return "settings.needHttps"
  if (normalizeUrl(raw) === "") return "settings.badUrl"
  if (String(form.username === undefined || form.username === null ? "" : form.username).trim() === "") return "settings.needUser"
  var auth = String(form.auth || "auto")
  if (AUTH_MODES.indexOf(auth) < 0) return "settings.badAuth"
  if (auth === "pass") {
    if (String(form.userEntry || "").trim() === "" || String(form.passEntry || "").trim() === "") return "settings.needPassEntries"
  }
  return ""
}

// Arguments after the helper path for `config set`. The password itself never
// appears here: `--password-stdin` is only a flag, and the secret travels on
// stdin (form.password is a boolean: was one typed?).
function configSetArgs(form, withTest) {
  form = form || {}
  var args = ["config", "set",
              "--url", normalizeUrl(form.url) || String(form.url || "").trim(),
              "--username", String(form.username === undefined || form.username === null ? "" : form.username).trim()]
  var auth = String(form.auth || "auto")
  if (AUTH_MODES.indexOf(auth) >= 0) args.push("--auth", auth)
  if (auth === "pass") {
    args.push("--user-entry", String(form.userEntry || "").trim(),
              "--pass-entry", String(form.passEntry || "").trim())
  } else if (form.password === true) {
    args.push("--password-stdin")
  }
  if (withTest) args.push("--test")
  return args
}

// `config test` arguments; the password is optional (stdin when typed).
function configTestArgs(form) {
  form = form || {}
  var args = ["config", "test",
              "--url", normalizeUrl(form.url) || String(form.url || "").trim(),
              "--username", String(form.username === undefined || form.username === null ? "" : form.username).trim()]
  var auth = String(form.auth || "auto")
  if (AUTH_MODES.indexOf(auth) >= 0) args.push("--auth", auth)
  if (form.password === true) args.push("--password-stdin")
  return args
}

// `lists` arguments, with the same optional password.
function listsArgs(form) {
  form = form || {}
  var args = ["lists",
              "--url", normalizeUrl(form.url) || String(form.url || "").trim(),
              "--username", String(form.username === undefined || form.username === null ? "" : form.username).trim()]
  if (form.password === true) args.push("--password-stdin")
  return args
}

// Output of `config show`, typed and bounded for the settings view.
function parseConfig(text) {
  var out = { ok: false, error: "", url: "", username: "", auth: "auto", path: "", mode: "",
              exists: false, keyringAvailable: false, keyringFound: false, hasFilePassword: false }
  var data
  try { data = JSON.parse(String(text || "").trim() || "null") } catch (e) { data = null }
  if (!data || typeof data !== "object") { out.error = "The helper returned nothing readable"; return out }
  out.ok = data.ok === true
  out.error = str(data.error, 300)
  out.url = str(data.url, 400)
  out.username = str(data.username, 200)
  var auth = str(data.auth, 20)
  out.auth = AUTH_MODES.indexOf(auth) >= 0 ? auth : "auto"
  out.path = str(data.path, 400)
  out.mode = str(data.mode, 10)
  out.exists = data.exists === true
  out.keyringAvailable = data.keyringAvailable === true
  out.keyringFound = data.keyringFound === true
  var cfg = data.config && typeof data.config === "object" ? data.config : {}
  var creds = cfg.credentials && typeof cfg.credentials === "object" ? cfg.credentials : {}
  out.hasFilePassword = creds.password !== undefined && creds.password !== ""
  var entries = cfg["pass"] && typeof cfg["pass"] === "object" ? cfg["pass"] : {}
  out.userEntry = str(entries.user, 200)
  out.passEntry = str(entries.password, 200)
  return out
}

// Output of `lists`.
function parseLists(text) {
  var out = { ok: false, error: "", lists: [] }
  var data
  try { data = JSON.parse(String(text || "").trim() || "null") } catch (e) { data = null }
  if (!data || typeof data !== "object") { out.error = "The helper returned nothing readable"; return out }
  out.ok = data.ok === true
  out.error = str(data.error, 300)
  if (Array.isArray(data.lists)) {
    for (var i = 0; i < data.lists.length && i < 50; i++) {
      var item = data.lists[i]
      if (!item || typeof item !== "object") continue
      var url = str(item.url, 400)
      if (!safeUrl(url)) continue
      out.lists.push({ name: str(item.name, 80) || url, url: url })
    }
  }
  return out
}

// Output of `config test` (and the tail of `config set --test`).
function parseTest(text) {
  var out = { ok: false, kind: "", error: "", fix: "", login: false, collection: "",
              suggestedUrl: "", suggestions: [] }
  var data
  try { data = JSON.parse(String(text || "").trim() || "null") } catch (e) { data = null }
  if (!data || typeof data !== "object") { out.error = "The helper returned nothing readable"; return out }
  out.ok = data.ok === true
  out.kind = str(data.kind, 20)
  out.error = str(data.error, 300)
  out.fix = str(data.fix, 400)
  out.login = data.login === true
  if (data.collection && typeof data.collection === "object") out.collection = str(data.collection.name, 80)
  var suggested = str(data.suggestedUrl, 400)
  out.suggestedUrl = safeUrl(suggested) ? suggested : ""
  if (Array.isArray(data.suggestions)) {
    for (var i = 0; i < data.suggestions.length && i < 20; i++) {
      var s = data.suggestions[i]
      if (!s || typeof s !== "object") continue
      var url = str(s.url, 400)
      if (!safeUrl(url)) continue
      out.suggestions.push({ name: str(s.name, 80) || url, url: url })
    }
  }
  return out
}

// Where the password currently lives, for the settings summary line.
function passwordSource(cfg) {
  if (cfg.keyringFound) return "keyring"
  if (cfg.hasFilePassword) return "file"
  if (cfg.userEntry && cfg.passEntry) return "pass"
  return ""
}

// A sibling script's absolute path, from the helper's own path.
function scriptPath(helperPath, name) {
  var path = String(helperPath || "")
  var marker = "/scripts/"
  if (path.indexOf(marker) < 0) return ""
  var safe = String(name || "")
  if (!/^[A-Za-z0-9._-]+$/.test(safe)) return ""
  return path.slice(0, path.indexOf(marker)) + "/scripts/" + safe
}

// The mirador plugin command for this install (absolute path, no ~).
function miradorCommand(helperPath) {
  return scriptPath(helperPath, "mirador-panel")
}

// Output of scripts/calinator-mirror.
function parseMirror(text) {
  var out = { ok: false, error: "", written: 0, removed: 0, skipped: 0,
              folder: "", addAccountCommand: "" }
  var data
  try { data = JSON.parse(String(text || "").trim() || "null") } catch (e) { data = null }
  if (!data || typeof data !== "object") { out.error = "The mirror returned nothing readable"; return out }
  out.ok = data.ok === true
  out.error = str(data.error, 300)
  out.written = Math.max(0, Math.min(5000, Math.round(Number(data.written) || 0)))
  out.removed = Math.max(0, Math.min(5000, Math.round(Number(data.removed) || 0)))
  out.skipped = Math.max(0, Math.min(5000, Math.round(Number(data.skipped) || 0)))
  out.folder = str(data.calendar || data.dir, 400)
  var cmd = str(data.addAccountCommand, 400)
  if (/^calinator accounts add vdir [\/A-Za-z0-9._~%+-]+$/.test(cmd)) out.addAccountCommand = cmd
  return out
}
