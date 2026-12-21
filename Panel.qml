import QtQuick
import QtQuick.Controls as QQC
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Model.js" as Model

// CalDAV Tasks: list, add, edit, complete and delete VTODOs in a
// CalDAV collection. All network and credential work happens in
// scripts/caldav-tasks, one process at a time, with argv only (no shell).
//
// Keys (list): j/k or arrows move, Space toggles done, Enter or e edits,
// n or a adds, s adds a subtask, h/← folds (or jumps to the parent), l/→
// unfolds, x or Delete deletes (then y/Enter to confirm), d shows or hides
// completed tasks, r refreshes, Esc closes.
// Keys (form): Tab moves between fields, Enter saves from a one-line field,
// Ctrl+Enter saves from the notes, Esc cancels.
Panel {
  id: root
  moduleName: "jeridf.caldav-tasks"
  ipcTarget: "jeridf.caldav-tasks"
  manageIpc: false

  property var anchorItem: null
  property var hostWidget: null
  readonly property var barIdentity: hostWidget || root

  // ---- settings (shell.json inline entry) ---------------------------------
  readonly property string collectionUrl: String(setting("collectionUrl", ""))
  // Only used until a settings file exists (2.x installs).
  readonly property string userEntry: String(setting("userPassEntry", ""))
  readonly property string passEntry: String(setting("passwordPassEntry", ""))
  // Background refresh for the bar count. 0 turns it off; the panel still
  // syncs whenever it opens.
  readonly property int refreshMinutes: Math.max(0, Math.min(1440, Number(setting("refreshMinutes", 15)) || 0))

  // ---- data ---------------------------------------------------------------
  property var tasks: []
  property bool loaded: false
  property bool busy: false
  property string errorText: ""
  property bool authFailed: false
  property real lastSync: 0
  readonly property string syncLabel: lastSync > 0
    ? strings.t(stale ? "sync.stale" : "sync.last").arg(new Date(lastSync).toLocaleString(labelLocale, Locale.ShortFormat))
    : ""
  property string pendingKind: ""
  property string errorKind: ""
  property date now: new Date()

  // ---- setup check (caldav-tasks doctor) ----------------------------------
  // Runs when a sync fails for a reason the environment could explain, and
  // turns the panel into a checklist of what's missing and how to fix it.
  property var doctorReport: null
  property bool doctorRunning: false
  readonly property bool setupProblem: !!doctorReport && !doctorReport.ok
  readonly property var firstFailure: {
    if (!doctorReport) return null
    for (var i = 0; i < doctorReport.checks.length; i++)
      if (doctorReport.checks[i].status === "fail") return doctorReport.checks[i]
    return null
  }

  property bool showDone: setting("showCompleted", false) === true
  readonly property string badgeMode: String(setting("badge", "due"))
  // Where the helper script and the mirador panel sit, as absolute paths.
  readonly property string miradorCommand: Model.miradorCommand(root.helperPath)
  readonly property string miradorSnippet: root.miradorCommand === "" ? ""
    : "[[plugins]]\nid = \"tasks\"\ncommand = [\"python3\", \"-I\", \"" + root.miradorCommand + "\"]\n\n[plugins.config]\nrefresh_minutes = 15"
  // Optional: mirror tasks into a folder calinator reads as a read-only
  // calendar. Off unless the setting says otherwise.
  readonly property bool mirrorTasks: setting("calinatorMirror", false) === true
  readonly property string mirrorScript: Model.scriptPath(root.helperPath, "calinator-mirror")
  readonly property string mirrorFolder: {
    var base = Quickshell.env("XDG_DATA_HOME") || (Quickshell.env("HOME") + "/.local/share")
    return base + "/omarchy/caldav-tasks/calinator"
  }
  readonly property string mirrorAccountCommand: "calinator accounts add vdir " + root.mirrorFolder
  property string mirrorNotice: ""
  property string mirrorError: ""
  // Folded parents, by UID. In memory only: a refresh keeps it, a shell
  // restart clears it.
  property var collapsed: ({})
  // Rows: { task, depth, childCount, childDone, hasChildren, collapsed }
  property bool todayOnly: false
  property string query: ""
  property bool searching: false
  property string beforeSearch: ""
  property int beforeIndex: 0
  readonly property var visible_: Model.viewRows(tasks, todayOnly, showDone, collapsed, now, query)
  readonly property var tally: Model.counts(tasks, now)
  readonly property int openCount: tally.open
  readonly property int overdueCount: tally.overdue
  readonly property int todayCount: tally.today
  readonly property int doneCount: tasks.length - openCount

  // ---- settings (connection file, keyring, display prefs) -----------------
  property string settingsSection: "connection"   // connection | display | terminal | checks
  property bool settingsShownOnce: false
  property bool pendingFirstSetup: false   // open the settings once `config show` answers
  property bool configKnown: false         // `config show` has answered at least once
  property bool settingsBusy: false
  property string settingsError: ""
  property string settingsNotice: ""
  property string formUrl: ""
  property string formUser: ""
  property string formAuth: "auto"
  property string formUserEntry: ""
  property string formPassEntry: ""
  property bool passwordTyped: false      // a password was typed, not yet saved
  property bool hasSavedPassword: false   // one is in the keyring or the file
  property bool keyringAvailable: false
  property string configPath: ""
  property bool configExists: false      // there is a settings file to obey
  property var listChoices: []
  // The secret on its way to a helper process on stdin; cleared as it goes.
  property string pendingSecret: ""

  property string mode: "list"          // "list" | "form" | "settings"
  readonly property bool textMode: root.mode !== "list" || root.searching
  property int cursorIndex: 0
  property string confirmHref: ""
  property string confirmSummary: ""
  // "delete" (with confirmCount subtasks) or "complete" (confirmCount open
  // subtasks: y completes them too, n only the parent).
  property string confirmKind: "delete"
  property int confirmCount: 0
  property string editingHref: ""
  property string formParentUid: ""
  property string formParentSummary: ""
  property string formPriority: "none"
  property string formError: ""
  property bool returnPressed: false

  readonly property var labelLocale: Qt.locale(Commons.I18n.formatLocale)
  readonly property color fg: Commons.Color.popups.text
  readonly property color dim: Util.alpha(Commons.Color.popups.text, 0.55)
  readonly property int rowHeight: Style.space(34)
  readonly property int maxRows: 9

  readonly property string helperPath: {
    var url = String(Qt.resolvedUrl("scripts/caldav-tasks"))
    var raw = url.replace(/^file:\/\//, "")
    try { return decodeURIComponent(raw) } catch (e) { return raw }
  }

  onVisible_Changed: cursorIndex = Model.clampIndex(cursorIndex, visible_.length)

  // ---- lifecycle ----------------------------------------------------------
  function open() {
    root.now = new Date()
    root.mode = (root.reviewTask || root.copyOnly || root.pendingKind === "save") ? "form" : "list"
    root.confirmHref = ""
    root.controller.show()
    if (root.mode === "form") {
      Qt.callLater(function() {
        var c = panel.loadedContent
        if (c) (root.reviewTask ? c.reviewBox : c.titleField).forceActiveFocus()
      })
      return
    }
    // A fresh install has nowhere to connect yet: show the connection form
    // instead of an empty list, once per session. When the settings file has
    // not been read yet, wait for `config show` to answer first.
    if (!root.settingsShownOnce && !root.configExists && root.collectionUrl === "") {
      root.settingsShownOnce = true
      if (root.configKnown) root.openSettings("connection")
      else root.pendingFirstSetup = true
    }
    // A sync on every open, unless one just happened.
    if (!root.busy && (root.stale || Date.now() - root.lastSync > 30000)) refresh()
  }

  function close() {
    root.searching = false
    root.confirmHref = ""
    root.mode = "list"
    root.controller.hide()
  }

  function toggle() {
    if (root.opened) root.close()
    else root.open()
  }

  function switchPanel(direction) {
    if (root.bar && typeof root.bar.switchPanelFrom === "function")
      return root.bar.switchPanelFrom(root.barIdentity, direction)
    return false
  }

  // ---- helper process -----------------------------------------------------
  property bool stale: false
  property string pendingScope: ""
  property string confirmScope: ""
  property var confirmTask: null

  function run(args, kind, scope) {
    if (helper.running || root.busy) return false
    if (root.stale && kind !== "list") { root.errorText = strings.t("error.stale"); return false }
    root.busy = true
    root.pendingKind = kind
    root.pendingScope = scope || ""
    helper.stdinEnabled = !!scope
    helper.command = baseArgs().concat(args)
    helper.running = true
    watchdog.restart()
    return true
  }

  function finish(text) {
    watchdog.stop()
    if (!root.pendingKind) return
    var r = Model.parseResult(text)
    var mutation = root.pendingKind !== "list"
    root.stale = !r.tasks && (root.stale || r.kind !== "input")
    if (r.tasks) {
      root.tasks = r.tasks
      root.loaded = true
      root.lastSync = Date.now()
    }
    root.now = new Date()
    if (root.pendingKind === "tomorrow" && r.tasks) {
      root.cursorIndex = Model.selectionIndex(root.visible_, root.movingHref, root.movingIndex)
      if (panel.loadedContent) panel.loadedContent.revealSelection()
    }
    if (r.ok) {
      root.errorText = ""
      root.errorKind = ""
      root.authFailed = false
      root.doctorReport = null
      if (root.pendingKind === "save") root.mode = "list"

    } else {
      root.authFailed = r.kind === "auth"
      root.errorKind = r.kind
      if (Model.needsDoctor(r.kind)) runDoctor()
      if (root.pendingKind === "save" && r.kind === "input") root.formError = r.error
      else root.errorText = r.error || strings.t("error.generic")
      if (mutation && (r.unknown !== false || r.confirmed > 0 || root.stale)) {
        var status = r.unknown !== false ? "error.unknown" : "error.progress"
        root.errorText = strings.t(status).arg(r.confirmed || 0).arg(root.errorText)
        if (root.stale) root.errorText += " " + strings.t("error.stale")
        if (root.pendingKind === "save") root.copyOnly = true
      }
      if (root.pendingKind === "save" && r.kind === "conflict") {
        var fresh = r.tasks && taskByHref(root.editingHref)
        if (!fresh || !fresh.etag || !originalTask || fresh.uid !== originalTask.uid) {
          root.copyOnly = true
          root.formError = strings.t("form.copyOnly")
        } else {
          root.reviewTask = fresh
          root.keepDraft = [false, false, false, false, false]
          root.errorText = ""
          Qt.callLater(function() { if (panel.loadedContent) panel.loadedContent.reviewBox.forceActiveFocus() })
        }
      }
    }
    if (root.mirrorTasks && (r.ok || r.confirmed > 0 || (r.unknown && r.tasks))) queueMirror()
    root.busy = false
    if (root.pendingKind === "save" && !r.ok && !root.reviewTask) {
      Qt.callLater(function() { if (panel.loadedContent) panel.loadedContent.titleField.forceActiveFocus() })
    }
    root.pendingKind = ""
  }

  function refresh() {
    run(["list"], "list")
  }

  // Task commands. Once a settings file exists it holds the connection, and
  // the shell.json values would only shadow it; without one, the old
  // collectionUrl / pass entries are passed through, as 2.x did.
  function baseArgs() {
    var args = helperBase()
    if (!root.configExists) {
      args = args.concat(["--url", root.collectionUrl,
                          "--user-entry", root.userEntry,
                          "--pass-entry", root.passEntry])
    }
    return args
  }

  function helperBase() {
    return ["python3", "-I", root.helperPath]
  }

  function runDoctor() {
    if (doctorProc.running) return
    root.doctorRunning = true
    doctorProc.command = baseArgs().concat(["doctor", "--json"])
    doctorProc.running = true
  }

  // The same check in a floating terminal, where a terminal pinentry can ask
  // for the GPG passphrase, so it also unlocks pass for the session. A sync
  // follows when the panel next opens.
  function openDoctorTerminal() {
    var cmd = root.configExists
      ? Model.doctorCommandPlain(root.helperPath)
      : Model.doctorCommand(root.helperPath, root.collectionUrl, root.userEntry, root.passEntry)
    if (!cmd) { root.errorText = strings.t("setup.badSettings"); return }
    root.close()
    root.lastSync = 0
    Util.execArgv(["omarchy-launch-floating-terminal-with-presentation", cmd])
  }

  // A settings file means the connection lives there: open the settings on
  // the suggested list and let the user confirm it. Before one exists, keep
  // the 2.x behaviour and write collectionUrl into shell.json.
  function useSuggestedUrl() {
    if (!root.doctorReport || !root.doctorReport.suggestedUrl) return
    if (root.configExists) {
      root.formUrl = root.doctorReport.suggestedUrl
      root.listChoices = root.doctorReport.suggestions || []
      root.openSettings("connection")
      return
    }
    var entry = { id: root.moduleName }
    for (var k in root.settings) if (k !== "id") entry[k] = root.settings[k]
    entry.collectionUrl = root.doctorReport.suggestedUrl
    root.settings = entry
    if (root.hostWidget && "settings" in root.hostWidget) root.hostWidget.settings = entry
    if (root.bar && root.bar.shell && typeof root.bar.shell.updateEntryInline === "function")
      root.bar.shell.updateEntryInline(root.moduleName, entry)
    root.doctorReport = null
    Qt.callLater(root.refresh)
  }

  function recheck() {
    root.doctorReport = null
    refresh()
  }

  // ---- settings -----------------------------------------------------------
  // Opening the settings loads the connection file once; the panel also does
  // it quietly at startup, so it knows whether shell.json values still apply.
  function loadConfig(quiet) {
    if (configShowProc.running) return
    if (!quiet) root.settingsBusy = true
    configShowProc.command = helperBase().concat(["config", "show"])
    configShowProc.running = true
  }

  function finishConfigShow(text) {
    root.settingsBusy = false
    root.configKnown = true
    var cfg = Model.parseConfig(text)
    if (!cfg.ok) {
      root.configExists = false
      if (root.mode === "settings") root.settingsError = cfg.error || strings.t("settings.helperFailed")
      root.afterConfigKnown()
      return
    }
    root.configExists = cfg.exists
    root.configPath = cfg.exists ? cfg.path : ""
    root.keyringAvailable = cfg.keyringAvailable
    root.hasSavedPassword = cfg.keyringFound || cfg.hasFilePassword || (cfg.userEntry !== "" && cfg.passEntry !== "")
    if (cfg.url !== "") {
      root.formUrl = cfg.url
      root.formUser = cfg.username
      root.formAuth = cfg.auth
      root.formUserEntry = cfg.userEntry
      root.formPassEntry = cfg.passEntry
    }
    root.afterConfigKnown()
  }

  // A pending first-run decision, resolved once the settings file is known.
  function afterConfigKnown() {
    if (!root.pendingFirstSetup) return
    root.pendingFirstSetup = false
    if (!root.configExists && root.collectionUrl === "" && root.mode === "list")
      root.openSettings("connection")
  }

  function openSettings(section) {
    root.mode = "settings"
    root.settingsSection = section || "connection"
    root.settingsError = ""
    root.settingsNotice = ""
    if (!root.configExists && root.formUrl === "" && root.collectionUrl !== "") {
      // 2.x left the connection in shell.json: show it so one save moves it.
      root.formUrl = root.collectionUrl
      root.formUserEntry = root.userEntry
      root.formPassEntry = root.passEntry
      root.formAuth = (root.userEntry !== "" && root.passEntry !== "") ? "pass" : "auto"
    }
    loadConfig(false)
    Qt.callLater(function() {
      var c = panel.loadedContent
      if (c && c.settingsView) c.settingsView.focusFirst()
    })
  }

  function openSection(name) {
    root.settingsSection = name
    root.settingsError = ""
    root.settingsNotice = ""
    if (name === "checks") root.runDoctor()
    Qt.callLater(function() {
      var c = panel.loadedContent
      if (c && c.settingsView) c.settingsView.focusFirst()
    })
  }

  function closeSettings() {
    root.pendingSecret = ""
    root.settingsBusy = false
    root.settingsError = ""
    root.settingsNotice = ""
    root.mode = "list"
    Qt.callLater(function() { if (panel.loadedContent) panel.loadedContent.forceActiveFocus() })
  }

  // Save = test, then keep only what passed: a wrong address never replaces a
  // working one. The password itself goes on stdin, never on argv.
  function saveConnection(secret) {
    if (root.settingsBusy) return
    var problem = Model.connectionProblem({
      url: root.formUrl, username: root.formUser, auth: root.formAuth,
      userEntry: root.formUserEntry, passEntry: root.formPassEntry
    })
    if (problem !== "") {
      root.settingsError = strings.t(problem)
      root.settingsNotice = ""
      return
    }
    var typed = root.formAuth !== "pass" && String(secret || "") !== ""
    var form = {
      url: root.formUrl, username: root.formUser, auth: root.formAuth,
      userEntry: root.formUserEntry, passEntry: root.formPassEntry,
      password: typed
    }
    root.settingsError = ""
    root.settingsNotice = ""
    root.settingsBusy = true
    root.pendingSecret = typed ? String(secret) : ""
    configSaveProc.stdinEnabled = typed
    configSaveProc.command = helperBase().concat(Model.configSetArgs(form, true))
    configSaveProc.running = true
  }

  function finishSave(text) {
    root.settingsBusy = false
    root.pendingSecret = ""
    var r = Model.parseTest(text)
    if (!r.ok) {
      root.settingsError = r.error !== "" ? r.error : strings.t("settings.helperFailed")
      if (r.fix !== "") root.settingsError += "  " + r.fix
      return
    }
    root.settingsError = ""
    root.settingsNotice = r.collection !== "" ? strings.t("settings.saved").arg(r.collection)
      : strings.t("settings.savedPlain")
    root.passwordTyped = false
    root.hasSavedPassword = true
    root.configExists = true
    if (r.suggestedUrl !== "" && r.suggestions.length > 0) root.listChoices = r.suggestions
    loadConfig(true)
    root.lastSync = 0
    root.refresh()
    Qt.callLater(function() {
      var c = panel.loadedContent
      if (c && c.settingsView) c.settingsView.clearFields()
    })
  }

  function findLists(secret) {
    if (root.settingsBusy) return
    var typed = String(secret || "")
    var raw = String(root.formUrl || "").trim()
    if (raw === "" || Model.normalizeUrl(raw) === "") {
      root.settingsError = strings.t(raw === "" ? "settings.needUrl" : "settings.badUrl")
      root.settingsNotice = ""
      return
    }
    root.settingsError = ""
    root.settingsNotice = ""
    root.listChoices = []
    root.settingsBusy = true
    root.pendingSecret = typed
    listsProc.stdinEnabled = typed !== ""
    listsProc.command = helperBase().concat(Model.listsArgs({
      url: root.formUrl, username: root.formUser, password: typed !== ""
    }))
    listsProc.running = true
  }

  function finishLists(text) {
    root.settingsBusy = false
    root.pendingSecret = ""
    var r = Model.parseLists(text)
    root.listChoices = r.lists
    if (!r.ok) {
      root.settingsError = r.error !== "" ? r.error : strings.t("settings.helperFailed")
      return
    }
    root.settingsError = ""
    root.settingsNotice = r.lists.length === 0 ? strings.t("settings.noLists")
      : strings.tn("settings.listsFound", r.lists.length).arg(Commons.I18n.formatNumber(r.lists.length))
  }

  function chooseList(url) {
    if (!url) return
    root.formUrl = url
    root.saveConnection("")
  }

  // Widget preferences stay in shell.json, where the bar and its settings
  // panel already read them.
  function persistSetting(key, value) {
    var entry = { id: root.moduleName }
    for (var k in root.settings) if (k !== "id") entry[k] = root.settings[k]
    entry[key] = value
    root.settings = entry
    if (root.hostWidget && "settings" in root.hostWidget) root.hostWidget.settings = entry
    if (root.bar && root.bar.shell && typeof root.bar.shell.updateEntryInline === "function")
      root.bar.shell.updateEntryInline(root.moduleName, entry)
  }

  function applyPrefs(badge, minutes, showCompleted) {
    var entry = { id: root.moduleName }
    for (var k in root.settings) if (k !== "id") entry[k] = root.settings[k]
    if (badge !== undefined && badge !== "") entry.badge = String(badge)
    entry.refreshMinutes = Math.max(0, Math.min(1440, Number(minutes) || 0))
    entry.showCompleted = showCompleted === true
    root.showDone = entry.showCompleted
    root.settings = entry
    if (root.hostWidget && "settings" in root.hostWidget) root.hostWidget.settings = entry
    if (root.bar && root.bar.shell && typeof root.bar.shell.updateEntryInline === "function")
      root.bar.shell.updateEntryInline(root.moduleName, entry)
  }

  function setMirror(on) {
    persistSetting("calinatorMirror", on === true)
    if (on === true) queueMirror()
    else { root.mirrorQueued = false; mirrorDelay.stop(); root.mirrorNotice = ""; root.mirrorError = "" }
  }

  property bool mirrorQueued: false

  function queueMirror() {
    root.mirrorQueued = true
    if (!mirrorProc.running) mirrorDelay.restart()
  }

  Timer {
    id: mirrorDelay
    interval: 350
    onTriggered: root.runMirror()
  }

  function runMirror() {
    mirrorDelay.stop()
    root.mirrorQueued = false
    if (!root.mirrorTasks || root.mirrorScript === "") return
    if (mirrorProc.running) { root.mirrorQueued = true; return }
    root.mirrorNotice = ""
    root.mirrorError = ""
    mirrorProc.command = ["python3", "-I", root.mirrorScript]
    mirrorProc.running = true
  }

  function finishMirror(text) {
    if (!root.mirrorTasks) return
    var r = Model.parseMirror(text)
    if (r.ok) {
      root.mirrorError = ""
      root.mirrorNotice = strings.t("settings.mirrorWrote")
        .arg(Commons.I18n.formatNumber(r.written)).arg(Commons.I18n.formatNumber(r.removed))
    } else {
      root.mirrorNotice = ""
      root.mirrorError = r.error !== "" ? r.error : strings.t("settings.helperFailed")
    }
  }

  // wl-copy reads the text on stdin, so a copied command never shows in ps.
  function copyText(text) {
    var value = String(text || "")
    if (value === "") return
    textCopier.text = value
    textCopier.stdinEnabled = true
    textCopier.running = true
  }

  Process {
    id: configShowProc
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.finishConfigShow(text)
    }
    stderr: SplitParser {
      onRead: function(line) { console.warn("caldav-tasks config:", line) }
    }
  }

  Process {
    id: configSaveProc
    stdinEnabled: false
    onStarted: {
      if (root.pendingSecret !== "") write(root.pendingSecret + "\n")
      root.pendingSecret = ""
      stdinEnabled = false
    }
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.finishSave(text)
    }
    stderr: SplitParser {
      onRead: function(line) { console.warn("caldav-tasks config:", line) }
    }
  }

  Process {
    id: listsProc
    stdinEnabled: false
    onStarted: {
      if (root.pendingSecret !== "") write(root.pendingSecret + "\n")
      root.pendingSecret = ""
      stdinEnabled = false
    }
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.finishLists(text)
    }
    stderr: SplitParser {
      onRead: function(line) { console.warn("caldav-tasks config:", line) }
    }
  }

  Process {
    id: mirrorProc
    onExited: if (root.mirrorQueued && root.mirrorTasks) mirrorDelay.restart()
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.finishMirror(text)
    }
    stderr: SplitParser {
      onRead: function(line) { console.warn("calinator-mirror:", line) }
    }
  }

  Process {
    id: textCopier
    property string text: ""
    command: ["wl-copy"]
    onStarted: {
      write(textCopier.text)
      textCopier.stdinEnabled = false
    }
  }

  Component.onCompleted: loadConfig(true)

  Process {
    id: doctorProc
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        root.doctorRunning = false
        var report = Model.parseDoctor(text)
        // Everything passing while the sync failed means a passing hiccup
        // (or GPG unlocked in between): keep the plain error, drop the card.
        root.doctorReport = report && !report.ok ? report : null
      }
    }
    stderr: SplitParser {
      onRead: function(line) { console.warn("caldav-tasks doctor:", line) }
    }
  }

  Process {
    id: helper
    onStarted: {
      if (root.pendingScope) write(root.pendingScope)
      stdinEnabled = false
      root.pendingScope = ""
    }
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.finish(text)
    }
    stderr: SplitParser {
      onRead: function(line) { console.warn("caldav-tasks:", line) }
    }
  }

  Timer {
    id: watchdog
    interval: 90000
    onTriggered: {
      if (!helper.running) return
      root.finish(JSON.stringify({ ok: false, kind: "network", unknown: true, error: strings.t("error.timeout") }))
      helper.running = false
    }
  }

  Timer {
    id: backgroundRefresh
    running: root.refreshMinutes > 0
    repeat: true
    triggeredOnStart: true
    interval: Math.max(1, root.refreshMinutes) * 60000
    onTriggered: if (!root.busy && root.mode === "list") root.refresh()
  }

  // Keeps "today"/"overdue" honest across midnight without a sync.
  Timer {
    running: true
    repeat: true
    interval: 60000
    onTriggered: root.now = new Date()
  }

  // ---- actions ------------------------------------------------------------
  function beginSearch() {
    if (!query) {
      var t = currentTask()
      root.beforeSearch = t ? t.href : ""
      root.beforeIndex = root.cursorIndex
    }
    root.searching = true
    Qt.callLater(function() {
      if (panel.loadedContent) panel.loadedContent.searchField.forceActiveFocus()
    })
  }

  function endSearch(clear) {
    root.searching = false
    var c = panel.loadedContent
    if (!c) return
    if (clear || !root.query.trim()) {
      c.searchField.text = ""
      root.query = ""
      root.cursorIndex = Model.selectionIndex(root.visible_, root.beforeSearch, root.beforeIndex)
    }
    c.forceActiveFocus()
    c.revealSelection()
  }

  function currentRow() {
    return cursorIndex >= 0 && cursorIndex < visible_.length ? visible_[cursorIndex] : null
  }

  property string movingHref: ""
  property int movingIndex: 0
  function moveTomorrow() {
    if (root.busy || root.textMode || root.confirmHref || root.setupProblem) return
    var task = currentTask()
    if (!task) return
    var args = Model.tomorrowArgs(task)
    if (!args.length) { root.errorText = strings.t("move.skip"); return }
    root.movingHref = task.href
    root.movingIndex = root.cursorIndex
    run(args, "tomorrow")
  }

  function currentTask() {
    var r = currentRow()
    return r ? r.task : null
  }

  // Completing a task with open subtasks asks first; reopening never does.
  function toggleDone(task) {
    if (!task || root.busy) return
    var open = task.done ? 0 : Model.openDescendantCount(tasks, task.uid)
    if (open > 0) {
      root.confirmTask = task
      root.confirmScope = Model.cascadeScope(tasks, task)
      root.confirmKind = "complete"
      root.confirmCount = open
      root.confirmHref = task.href
      root.confirmSummary = task.summary
      return
    }
    applyToggle(task, false)
  }

  function applyToggle(task, withChildren) {
    // Only display confirmed server state, including after partial cascades.
    run(Model.toggleArgs(task, withChildren), "toggle", withChildren ? root.confirmScope : "")
  }

  function taskByHref(href) {
    for (var i = 0; i < tasks.length; i++) if (tasks[i].href === href) return tasks[i]
    return null
  }

  // Deleting a parent takes its subtasks with it, as Tasks.org does.
  function askDelete(task) {
    if (!task || root.busy) return
    root.confirmTask = task
    root.confirmScope = Model.cascadeScope(tasks, task)
    root.confirmKind = "delete"
    root.confirmCount = Model.descendantCount(tasks, task.uid)
    root.confirmHref = task.href
    root.confirmSummary = task.summary
  }

  // y / Enter / the confirm button. For "complete", y also completes the
  // open subtasks; confirmOnlyParent() is n.
  function confirmDelete() {
    if (!root.confirmHref) return
    root.confirmHref = ""
    if (root.confirmKind === "complete") applyToggle(root.confirmTask, true)
    else run(Model.deleteArgs(root.confirmTask, true), "delete", root.confirmScope)
  }

  function confirmOnlyParent() {
    if (!root.confirmHref || root.confirmKind !== "complete") { cancelDelete(); return }
    var t = root.confirmTask
    root.confirmHref = ""
    if (t) applyToggle(t, false)
  }

  function cancelDelete() { root.confirmHref = "" }

  // ---- folding --------------------------------------------------------------
  function setCollapsed(uid, folded) {
    if (!uid) return
    var next = {}
    for (var k in root.collapsed) if (root.collapsed[k]) next[k] = true
    if (folded) next[uid] = true
    else delete next[uid]
    root.collapsed = next
  }

  // h / ←: fold an open parent, otherwise go to the parent row.
  function foldOrUp() {
    var r = currentRow()
    if (!r) return
    if (r.hasChildren && !r.collapsed) { setCollapsed(r.task.uid, true); return }
    var p = Model.parentRowIndex(visible_, cursorIndex)
    if (p >= 0) {
      root.cursorIndex = p
      listView.positionViewAtIndex(p, ListView.Contain)
    }
  }

  // l / →: unfold a folded parent.
  function unfold() {
    var r = currentRow()
    if (r && r.collapsed) setCollapsed(r.task.uid, false)
  }

  property bool capturing: false
  function startCapture() {
    if (root.mode !== "list" || root.confirmHref || root.setupProblem) return
    if (!root.opened) root.controller.show()
    root.now = new Date()
    openForm(null, null, true)
  }

  function startCreate() { openForm(null) }
  function startEdit(task) { if (task) openForm(task) }
  function startSubtask(parent) {
    if (!parent || !parent.uid) return
    openForm(null, parent)
    // A folded parent opens up, so the new subtask is visible once saved.
    setCollapsed(parent.uid, false)
  }

  property var originalTask: null
  property var reviewTask: null
  property var keepDraft: []
  property bool copyOnly: false

  function finishReview(fields) {
    var c = panel.loadedContent
    if (!c || !reviewTask) return
    var values = fields.map(function(field, i) {
      return field.editable && root.keepDraft[i] ? field.draft : field.server
    })
    root.originalTask = reviewTask
    root.reviewTask = null
    c.titleField.text = values[0]
    c.dueField.text = values[1]
    root.formPriority = values[2]
    c.notesField.text = values[3]
    c.categoryField.text = values[4]
    c.titleField.forceActiveFocus()
  }

  function openForm(task, parent, quick) {
    if ((root.busy && !(quick && root.pendingKind === "list")) || root.stale || root.reviewTask || root.copyOnly) return
    root.searching = false
    root.capturing = !!quick
    root.confirmHref = ""
    root.reviewTask = null
    root.copyOnly = false
    root.originalTask = task || null
    root.editingHref = task ? task.href : ""
    root.formParentUid = !task && parent ? parent.uid : ""
    root.formParentSummary = !task && parent ? parent.summary : ""
    root.formPriority = task ? Model.priorityLevel(task.priority) : "none"
    root.formError = ""
    root.mode = "form"
    Qt.callLater(function() {
      var c = panel.loadedContent
      if (!c) return
      c.titleField.text = task ? task.summary : ""
      c.dueField.text = task ? Model.dueInput(task) : ""
      c.notesField.text = task ? task.description : ""
      c.categoryField.text = task ? Model.categoryText(task.categories) : ""
      c.titleField.selectAll()
      c.titleField.forceActiveFocus()
      // Opened straight into the form, the panel takes the keyboard after
      // this runs and hands focus to the list; take it back once it has.
      titleRefocus.restart()
    })
  }

  Timer {
    id: titleRefocus
    interval: 120
    onTriggered: {
      var c = panel.loadedContent
      if (c && root.mode === "form" && !c.dueField.activeFocus && !c.notesField.activeFocus && !c.categoryField.activeFocus)
        c.titleField.forceActiveFocus()
    }
  }

  function cancelForm() {
    if (root.busy) return
    root.reviewTask = null
    root.copyOnly = false
    root.mode = "list"
    root.formError = ""
    Qt.callLater(function() { if (panel.loadedContent) panel.loadedContent.forceActiveFocus() })
  }

  function saveForm() {
    var c = panel.loadedContent
    if (!c || root.busy || root.reviewTask || root.copyOnly) return
    var summary = String(c.titleField.text).trim()
    if (summary === "") { root.formError = strings.t("form.needTitle"); c.titleField.forceActiveFocus(); return }
    if (!Model.dueInputValid(c.dueField.text)) { root.formError = strings.t("form.badDue"); c.dueField.forceActiveFocus(); return }
    titleRefocus.stop()
    root.formError = ""
    var quick = root.capturing ? Model.capture(summary, root.now) : null
    if (quick && Model.missedSchedule(summary, quick)) {
      root.formError = strings.t("capture.checkDue")
      c.titleField.forceActiveFocus()
      return
    }
    var args = Model.saveArgs(root.editingHref, quick || {
      summary: summary,
      description: c.notesField.text,
      categories: c.categoryField.text,
      due: c.dueField.text,
      priorityLevel: root.formPriority
    }, root.formParentUid, root.originalTask)
    if (!args.length) { cancelForm(); return }
    run(args, "save")
    Qt.callLater(function() { if (panel.loadedContent) panel.loadedContent.forceActiveFocus() })
  }

  // ---- display helpers ----------------------------------------------------
  function dueLabel(task) {
    if (!task.dueDate) return ""
    var p = task.dueDate.split("-")
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12)
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)
    var days = Math.round((d - today) / 86400000)
    var day = days === 0 ? strings.t("due.today")
      : days === 1 ? strings.t("due.tomorrow")
      : days === -1 ? strings.t("due.yesterday")
      : d.toLocaleDateString(labelLocale, Math.abs(days) < 7 ? "ddd" : (d.getFullYear() === now.getFullYear() ? "d MMM" : "d MMM yyyy"))
    if (task.dueTime && !task.dueAllDay) {
      var tp = task.dueTime.split(":")
      var t = new Date(2000, 0, 1, Number(tp[0]), Number(tp[1]))
      return day + " " + t.toLocaleTimeString(labelLocale, Locale.ShortFormat)
    }
    return day
  }

  function dueColor(task) {
    if (task.done) return root.dim
    var s = Model.dueState(task, now)
    if (s === "overdue") return Commons.Color.urgent
    if (s === "today") return Commons.Color.accent
    if (s === "soon") return Commons.Color.warning
    return root.dim
  }

  function priorityColor(p) {
    var level = Model.priorityLevel(p)
    if (level === "high") return Commons.Color.urgent
    if (level === "medium") return Commons.Color.warning
    return root.dim
  }

  Commons.Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  // ---- panel --------------------------------------------------------------
  KeyboardPanel {
    id: panel
    anchorItem: root.anchorItem
    owner: root.barIdentity
    bar: root.bar
    open: root.opened
    centerOnBar: false
    focusTarget: panel.loadedContent
    contentWidth: panel.fittedContentWidth(Style.space(460))
    contentHeight: panel.fittedContentHeight(panel.loadedContentHeight)

    content: PanelKeyCatcher {
      id: keys
      property alias searchField: searchField
      property alias categoryField: categoryField
      function revealSelection() {
        Qt.callLater(function() { if (root.cursorIndex >= 0) listView.positionViewAtIndex(root.cursorIndex, ListView.Contain) })
      }
      property alias titleField: titleField
      property alias dueField: dueField
      property alias notesField: notesField
      property alias reviewBox: reviewBox
      property alias settingsView: settingsView

      anchors.fill: parent
      implicitHeight: root.mode === "settings" ? settingsView.implicitHeight
        : root.mode === "form" && root.reviewTask ? reviewColumn.implicitHeight
        : root.mode === "form" ? formColumn.implicitHeight
        : listColumn.implicitHeight
      blocked: root.textMode

      onMoveRequested: function(dx, dy) {
        if (root.confirmHref || root.setupProblem) return
        if (dy !== 0) {
          root.cursorIndex = Model.clampIndex(root.cursorIndex + dy, root.visible_.length)
          listView.positionViewAtIndex(root.cursorIndex, ListView.Contain)
        } else if (dx < 0) root.foldOrUp()
        else if (dx > 0) root.unfold()
      }
      onReturnRequested: root.returnPressed = true
      onActivateRequested: function(mods) {
        var wasReturn = root.returnPressed
        root.returnPressed = false
        if (root.confirmHref) { if (wasReturn) root.confirmDelete(); return }
        if (wasReturn) root.startEdit(root.currentTask())
        else root.toggleDone(root.currentTask())
      }
      onDeleteRequested: if (!root.confirmHref) root.askDelete(root.currentTask())
      onCloseRequested: {
        if (root.mode === "settings") root.closeSettings()
        else if (root.confirmHref) root.cancelDelete()
        else if (root.query) root.endSearch(true)
        else root.close()
      }
      onTabRequested: function(direction) { root.switchPanel(direction) }
      onTextKey: function(t) {
        if (root.confirmHref) {
          if (t === "y" || t === "Y") root.confirmDelete()
          else if (t === "n" || t === "N") root.confirmOnlyParent()
          return
        }
        if (root.setupProblem) {
          if (t === "u" && root.doctorReport.suggestedUrl) root.useSuggestedUrl()
          else if (t === "t") root.openDoctorTerminal()
          else if (t === "r") root.recheck()
          return
        }
        if (t === "," ) root.openSettings("connection")
        else if (t === "/") root.beginSearch()
        else if (t === "q") root.startCapture()
        else if (t === "t") root.moveTomorrow()
        else if (t === "n" || t === "a") root.startCreate()
        else if (t === "s") root.startSubtask(root.currentTask())
        else if (t === "e") root.startEdit(root.currentTask())
        else if (t === "r") root.refresh()
        else if (t === "v") root.todayOnly = !root.todayOnly
        else if (t === "d" && !root.todayOnly) root.showDone = !root.showDone
      }

      // ================= LIST =================
      Column {
        id: listColumn
        visible: root.mode === "list"
        width: parent.width
        spacing: Style.space(8)

        PlainText {
          visible: !!root.syncLabel
          width: parent.width
          font.pixelSize: Style.font.caption
          color: root.stale ? Commons.Color.urgent : root.dim
          text: root.syncLabel
        }

        Row {
          spacing: Style.space(6)
          Button {
            selected: !root.todayOnly
            text: strings.t("view.all")
            onClicked: root.todayOnly = false
          }
          Button {
            selected: root.todayOnly
            text: strings.t("view.today")
            onClicked: root.todayOnly = true
          }
          PlainText {
            anchors.verticalCenter: parent.verticalCenter
            font.pixelSize: Style.font.caption
            color: root.dim
            text: strings.t("view.hint")
          }
        }

        TextField {
          id: searchField
          visible: root.searching || !!root.query
          width: parent.width
          maximumLength: 200
          placeholderText: strings.t("search.hint")
          onActiveFocusChanged: if (activeFocus && !root.searching) root.beginSearch()
          onTextEdited: {
            root.query = text
            root.cursorIndex = 0
            listView.positionViewAtBeginning()
          }
          Keys.onPressed: function(e) {
            if (e.key === Qt.Key_Escape) root.endSearch(true)
            else if (e.key === Qt.Key_Enter || e.key === Qt.Key_Return || e.key === Qt.Key_Down) root.endSearch(false)
            else return
            e.accepted = true
          }
        }

        // Header
        Item {
          width: parent.width
          height: Math.max(headerText.implicitHeight, headerButtons.implicitHeight)

          Column {
            id: headerText
            anchors.left: parent.left
            anchors.right: headerButtons.left
            anchors.rightMargin: Style.space(8)
            anchors.verticalCenter: parent.verticalCenter
            spacing: Style.space(2)

            PlainText {
              width: parent.width
              text: strings.t("panel.title")
              font.pixelSize: Style.font.heading
              font.bold: true
            }
            PlainText {
              width: parent.width
              color: root.overdueCount > 0 ? Commons.Color.urgent : root.dim
              font.pixelSize: Style.font.caption
              text: !root.loaded ? (root.busy ? strings.t("panel.loading") : "")
                : root.overdueCount > 0
                  ? strings.t("panel.summaryOverdue").arg(Commons.I18n.formatNumber(root.openCount)).arg(Commons.I18n.formatNumber(root.overdueCount))
                  : strings.tn("panel.summary", root.openCount).arg(Commons.I18n.formatNumber(root.openCount))
            }
          }

          Row {
            id: headerButtons
            anchors.right: parent.right
            anchors.verticalCenter: parent.verticalCenter
            spacing: Style.space(4)

            Button {
              visible: !root.todayOnly
              iconText: root.showDone ? "󰈉" : "󰈈"
              tooltipText: root.showDone ? strings.t("panel.hideDone") : strings.tn("panel.showDone", root.doneCount).arg(Commons.I18n.formatNumber(root.doneCount))
              horizontalPadding: Style.space(6)
              onClicked: root.showDone = !root.showDone
            }
            Button {
              iconText: "󰒓"
              tooltipText: strings.t("settings.open")
              horizontalPadding: Style.space(6)
              onClicked: root.openSettings("connection")
            }
            Button {
              iconText: "󰑐"
              iconSpinning: root.busy
              tooltipText: strings.t("panel.refresh")
              horizontalPadding: Style.space(6)
              onClicked: root.refresh()
            }
            Button {
              iconText: "󰐕"
              text: strings.t("panel.add")
              bordered: true
              onClicked: root.startCreate()
            }
          }
        }

        PanelSeparator { width: parent.width }

        // Setup checklist, when the environment is why sync failed.
        Column {
          id: setupCard
          visible: root.setupProblem || (root.doctorRunning && !root.loaded)
          width: parent.width
          spacing: Style.space(6)

          PlainText {
            width: parent.width
            text: root.doctorRunning ? strings.t("setup.checking") : strings.t("setup.title")
            font.bold: true
          }

          Repeater {
            model: root.doctorReport ? root.doctorReport.checks : []

            Column {
              id: checkRow
              required property var modelData
              readonly property bool failed: modelData.status === "fail"
              readonly property bool first: root.firstFailure && root.firstFailure.id === modelData.id
              width: setupCard.width
              spacing: Style.space(2)

              Row {
                spacing: Style.space(8)
                PlainText {
                  text: checkRow.modelData.status === "ok" ? "󰄬" : checkRow.failed ? "󰅖" : "–"
                  color: checkRow.modelData.status === "ok" ? Commons.Color.accent
                    : checkRow.failed ? Commons.Color.urgent : root.dim
                  width: Style.space(16)
                }
                PlainText {
                  width: setupCard.width - Style.space(24)
                  text: checkRow.modelData.label
                  color: checkRow.modelData.status === "skip" ? root.dim : root.fg
                  font.bold: checkRow.first
                }
              }
              PlainText {
                visible: checkRow.first && checkRow.modelData.detail !== ""
                x: Style.space(24)
                width: setupCard.width - x
                wrapMode: Text.WordWrap
                elide: Text.ElideNone
                color: root.dim
                font.pixelSize: Style.font.bodySmall
                text: checkRow.modelData.detail
              }
              // The fix is a command to copy into a terminal, so it is
              // selectable rather than plain text.
              TextEdit {
                visible: checkRow.first && checkRow.modelData.fix !== ""
                x: Style.space(24)
                width: setupCard.width - x
                readOnly: true
                selectByMouse: true
                textFormat: TextEdit.PlainText
                wrapMode: TextEdit.WrapAtWordBoundaryOrAnywhere
                text: checkRow.modelData.fix
                color: Commons.Color.warning
                selectionColor: Style.selectionFill
                font.family: Style.font.family
                font.pixelSize: Style.font.bodySmall
              }
            }
          }

          Row {
            visible: !root.doctorRunning && root.setupProblem
            spacing: Style.space(6)
            topPadding: Style.space(4)
            Button {
              visible: !!root.doctorReport && root.doctorReport.suggestedUrl !== ""
              iconText: "󰄬"
              text: strings.t("setup.useSuggested")
              tooltipText: "u"
              bordered: true
              selected: true
              onClicked: root.useSuggestedUrl()
            }
            Button {
              iconText: "󰆍"
              text: strings.t("setup.terminal")
              tooltipText: strings.t("setup.terminalTip") + " (t)"
              bordered: true
              onClicked: root.openDoctorTerminal()
            }
            Button {
              iconText: "󰑐"
              text: strings.t("setup.recheck")
              tooltipText: "r"
              bordered: true
              onClicked: root.recheck()
            }
          }
        }

        // Empty / error states
        PlainText {
          visible: root.loaded && root.visible_.length === 0 && !root.setupProblem
          width: parent.width
          horizontalAlignment: Text.AlignHCenter
          topPadding: Style.space(14)
          bottomPadding: Style.space(14)
          color: root.dim
          text: root.query ? strings.t("search.none") : root.todayOnly ? strings.t("view.empty") : root.doneCount > 0 && !root.showDone ? strings.t("panel.allDone") : strings.t("panel.empty")
        }

        ListView {
          id: listView
          width: parent.width
          height: Math.min(root.visible_.length, root.maxRows) * root.rowHeight
          visible: root.visible_.length > 0
          model: root.visible_
          clip: true
          interactive: contentHeight > height
          enabled: !root.setupProblem
          opacity: root.setupProblem ? 0.4 : 1
          boundsBehavior: Flickable.StopAtBounds
          QQC.ScrollBar.vertical: QQC.ScrollBar { policy: listView.interactive ? QQC.ScrollBar.AsNeeded : QQC.ScrollBar.AlwaysOff }

          delegate: Item {
            id: row
            required property var modelData   // a tree row; the task is modelData.task
            required property int index
            readonly property var task: modelData.task
            readonly property bool hot: root.cursorIndex === index
            readonly property string due: root.dueLabel(task)
            width: ListView.view.width
            height: root.rowHeight

            Rectangle {
              anchors.fill: parent
              radius: Style.cornerRadius
              color: row.hot ? Style.hoverFill : "transparent"
            }

            MouseArea {
              anchors.fill: parent
              hoverEnabled: true
              acceptedButtons: Qt.LeftButton | Qt.RightButton
              onEntered: root.cursorIndex = row.index
              onClicked: function(m) {
                if (m.button === Qt.RightButton) root.toggleDone(row.task)
                else root.startEdit(row.task)
              }
            }

            // fold chevron, in a fixed-width gutter after the indent so
            // checkboxes line up per depth whether or not a row has children
            Item {
              id: gutter
              anchors.left: parent.left
              anchors.leftMargin: Style.space(2) + row.modelData.depth * Style.space(18)
              anchors.verticalCenter: parent.verticalCenter
              width: Style.space(16)
              height: parent.height

              Text {
                anchors.centerIn: parent
                visible: row.modelData.hasChildren
                text: row.modelData.collapsed ? "󰅂" : "󰅀"
                color: foldMouse.containsMouse ? Commons.Color.accent : root.dim
                font.family: Style.font.family
                font.pixelSize: Style.font.bodySmall
              }
              MouseArea {
                id: foldMouse
                anchors.fill: parent
                enabled: row.modelData.hasChildren
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onEntered: root.cursorIndex = row.index
                onClicked: root.setCollapsed(row.task.uid, !row.modelData.collapsed)
              }
            }

            // checkbox
            Text {
              id: check
              anchors.left: gutter.right
              anchors.leftMargin: Style.space(2)
              anchors.verticalCenter: parent.verticalCenter
              text: row.task.done ? "󰄵" : "󰄱"
              color: row.task.done ? Commons.Color.accent : (checkMouse.containsMouse ? Commons.Color.accent : root.fg)
              font.family: Style.font.family
              font.pixelSize: Style.font.icon

              MouseArea {
                id: checkMouse
                anchors.fill: parent
                anchors.margins: -Style.space(4)
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onEntered: root.cursorIndex = row.index
                onClicked: root.toggleDone(row.task)
              }
            }

            PlainText {
              id: title
              anchors.left: check.right
              anchors.leftMargin: Style.space(8)
              anchors.right: meta.left
              anchors.rightMargin: Style.space(8)
              anchors.verticalCenter: parent.verticalCenter
              text: row.task.summary + (row.modelData.context ? "  ‹ " + row.modelData.context : "")
              color: row.task.done ? root.dim : root.fg
              font.strikeout: row.task.done
            }

            Row {
              id: meta
              anchors.right: actions.left
              anchors.rightMargin: Style.space(4)
              anchors.verticalCenter: parent.verticalCenter
              spacing: Style.space(6)

              PlainText {
                visible: !!row.modelData.group
                anchors.verticalCenter: parent.verticalCenter
                color: row.modelData.group === "overdue" ? Commons.Color.urgent : root.dim
                font.pixelSize: Style.font.caption
                text: visible ? strings.t("view." + row.modelData.group) : ""
              }
              // subtask progress, e.g. 2/5
              PlainText {
                visible: row.modelData.hasChildren
                anchors.verticalCenter: parent.verticalCenter
                text: Commons.I18n.formatNumber(row.modelData.childDone) + "/" + Commons.I18n.formatNumber(row.modelData.childCount)
                color: row.modelData.childDone === row.modelData.childCount ? Commons.Color.accent : root.dim
                font.pixelSize: Style.font.bodySmall
              }
              PlainText {
                visible: row.task.description !== ""
                anchors.verticalCenter: parent.verticalCenter
                text: "󱇗"
                color: root.dim
              }
              PlainText {
                visible: row.due !== ""
                anchors.verticalCenter: parent.verticalCenter
                text: row.due
                color: root.dueColor(row.task)
                font.pixelSize: Style.font.bodySmall
              }
              PlainText {
                visible: row.task.priority > 0
                anchors.verticalCenter: parent.verticalCenter
                text: "󰈻"
                color: root.priorityColor(row.task.priority)
              }
            }

            Row {
              id: actions
              anchors.right: parent.right
              anchors.verticalCenter: parent.verticalCenter
              // Kept laid out so titles don't jump when the cursor moves.
              opacity: row.hot ? 1 : 0
              enabled: row.hot
              spacing: 0

              Button {
                iconText: "󰐕"
                tooltipText: strings.t("row.subtask")
                horizontalPadding: Style.space(5)
                onClicked: root.startSubtask(row.task)
              }
              Button {
                iconText: "󰏫"
                tooltipText: strings.t("row.edit")
                horizontalPadding: Style.space(5)
                onClicked: root.startEdit(row.task)
              }
              Button {
                iconText: "󰧧"
                tooltipText: strings.t("row.delete")
                horizontalPadding: Style.space(5)
                onClicked: root.askDelete(row.task)
              }
            }
          }
        }

        // Delete confirmation, inline under the list.
        Rectangle {
          visible: root.confirmHref !== ""
          width: parent.width
          height: confirmRow.implicitHeight + Style.space(12)
          radius: Style.cornerRadius
          readonly property color tone: root.confirmKind === "complete" ? Commons.Color.accent : Commons.Color.urgent
          color: Util.alpha(tone, 0.14)
          border.color: Util.alpha(tone, 0.6)
          border.width: Style.normalBorderWidth

          Item {
            id: confirmRow
            anchors.fill: parent
            anchors.margins: Style.space(6)
            implicitHeight: Math.max(confirmText.implicitHeight, confirmButtons.implicitHeight)

            PlainText {
              id: confirmText
              anchors.left: parent.left
              anchors.right: confirmButtons.left
              anchors.rightMargin: Style.space(8)
              anchors.verticalCenter: parent.verticalCenter
              wrapMode: Text.WordWrap
              elide: Text.ElideNone
              text: root.confirmKind === "complete"
                ? strings.tn("confirm.complete", root.confirmCount).arg(root.confirmSummary).arg(Commons.I18n.formatNumber(root.confirmCount))
                : root.confirmCount > 0
                  ? strings.tn("confirm.deleteTree", root.confirmCount).arg(root.confirmSummary).arg(Commons.I18n.formatNumber(root.confirmCount))
                  : strings.t("confirm.delete").arg(root.confirmSummary)
            }
            Row {
              id: confirmButtons
              anchors.right: parent.right
              anchors.verticalCenter: parent.verticalCenter
              spacing: Style.space(6)
              Button {
                visible: root.confirmKind !== "complete"
                text: strings.t("confirm.cancel"); bordered: true; onClicked: root.cancelDelete()
              }
              Button {
                visible: root.confirmKind !== "complete"
                text: strings.t("confirm.ok")
                bordered: true
                foreground: Commons.Color.urgent
                onClicked: root.confirmDelete()
              }
              Button {
                visible: root.confirmKind === "complete"
                text: strings.t("confirm.onlyParent"); tooltipText: "n"; bordered: true
                onClicked: root.confirmOnlyParent()
              }
              Button {
                visible: root.confirmKind === "complete"
                text: strings.t("confirm.completeAll"); tooltipText: "y"
                bordered: true
                selected: true
                onClicked: root.confirmDelete()
              }
            }
          }
        }

        PlainText {
          visible: root.errorText !== "" && !root.setupProblem
          width: parent.width
          wrapMode: Text.WordWrap
          elide: Text.ElideNone
          color: Commons.Color.urgent
          font.pixelSize: Style.font.bodySmall
          text: "󰧠 " + root.errorText
        }

        PlainText {
          width: parent.width
          color: Util.alpha(Commons.Color.popups.text, 0.4)
          font.pixelSize: Style.font.caption
          horizontalAlignment: Text.AlignHCenter
          wrapMode: Text.WordWrap
          elide: Text.ElideNone
          text: root.setupProblem ? strings.t("setup.hints") : strings.t("panel.hints")
        }
      }

      // ================= FORM =================
      Column {
        id: formColumn
        visible: root.mode === "form" && !root.reviewTask
        enabled: !root.busy || root.pendingKind === "list"
        width: parent.width
        spacing: Style.space(6)

        PlainText {
          width: parent.width
          text: root.capturing ? strings.t("capture.title") : root.editingHref ? strings.t("form.editTitle")
            : root.formParentUid ? strings.t("form.newSubtaskTitle") : strings.t("form.newTitle")
          font.pixelSize: Style.font.heading
          font.bold: true
          bottomPadding: root.formParentUid ? 0 : Style.space(4)
        }
        PlainText {
          visible: root.formParentUid !== "" && !root.editingHref
          width: parent.width
          color: root.dim
          font.pixelSize: Style.font.bodySmall
          bottomPadding: Style.space(4)
          text: strings.t("form.subtaskOf").arg(root.formParentSummary)
        }

        PlainText { text: root.originalTask && root.originalTask.summaryClipped ? strings.t("form.clippedTitle") : strings.t("form.title"); color: root.dim; font.pixelSize: Style.font.caption }
        TextField {
          id: titleField
          readOnly: root.copyOnly || (!!root.originalTask && root.originalTask.summaryClipped)
          width: parent.width
          placeholderText: root.capturing ? strings.t("capture.example") : strings.t("form.titlePlaceholder")
          maximumLength: 500
          onTextEdited: if (root.capturing) root.formError = ""
          KeyNavigation.tab: root.capturing ? saveButton : dueField
          Keys.onPressed: function(e) { formKeys.handle(e, true) }
        }

        PlainText {
          visible: root.capturing
          width: parent.width
          color: root.dim
          wrapMode: Text.Wrap
          elide: Text.ElideNone
          readonly property var preview: Model.capture(titleField.text, root.now)
          text: [preview.due || strings.t("capture.noDue"), preview.categories, strings.t("prio." + preview.priorityLevel), preview.summary].filter(Boolean).join(" · ")
        }

        PlainText { visible: !root.capturing; text: strings.t("form.due"); color: root.dim; font.pixelSize: Style.font.caption; topPadding: Style.space(4) }
        TextField {
          id: dueField
          visible: !root.capturing
          readOnly: root.copyOnly
          width: parent.width
          placeholderText: strings.t("form.duePlaceholder")
          maximumLength: 40
          KeyNavigation.tab: priorityGroup
          KeyNavigation.backtab: titleField
          color: Model.dueInputValid(text) ? Commons.Color.foreground : Commons.Color.urgent
          Keys.onPressed: function(e) { formKeys.handle(e, true) }
        }

        PlainText { visible: !root.capturing; text: strings.t("form.priority"); color: root.dim; font.pixelSize: Style.font.caption; topPadding: Style.space(4) }
        ButtonGroup {
          id: priorityGroup
          visible: !root.capturing
          enabled: !root.copyOnly
          value: root.formPriority
          options: [
            { value: "none", label: strings.t("prio.none") },
            { value: "high", label: strings.t("prio.high"), icon: "󰈻" },
            { value: "medium", label: strings.t("prio.medium"), icon: "󰈻" },
            { value: "low", label: strings.t("prio.low"), icon: "󰈻" }
          ]
          onChanged: function(v) { root.formPriority = v }
          KeyNavigation.tab: categoryField
          KeyNavigation.backtab: dueField
          Keys.onEscapePressed: root.cancelForm()
        }

        PlainText {
          visible: !root.capturing
          text: strings.t(root.originalTask && root.originalTask.categoriesClipped ? "form.clippedCategories" : "form.categories")
          color: root.dim
          font.pixelSize: Style.font.caption
        }
        TextField {
          id: categoryField
          visible: !root.capturing
          width: parent.width
          readOnly: root.copyOnly || (!!root.originalTask && root.originalTask.categoriesClipped)
          maximumLength: 32768
          placeholderText: strings.t("form.categoryHint")
          KeyNavigation.tab: notesField
          KeyNavigation.backtab: priorityGroup
          Keys.onPressed: function(e) { formKeys.handle(e, true) }
        }

        PlainText { visible: !root.capturing; text: root.originalTask && root.originalTask.descriptionClipped ? strings.t("form.clippedNotes") : strings.t("form.notes"); color: root.dim; font.pixelSize: Style.font.caption; topPadding: Style.space(4) }
        QQC.ScrollView {
          visible: !root.capturing
          width: parent.width
          height: Style.space(96)

          QQC.TextArea {
            id: notesField
            readOnly: root.copyOnly || (!!root.originalTask && root.originalTask.descriptionClipped)
            wrapMode: TextEdit.Wrap
            textFormat: TextEdit.PlainText
            placeholderText: strings.t("form.notesPlaceholder")
            placeholderTextColor: Qt.darker(Commons.Color.foreground, 1.6)
            color: Commons.Color.foreground
            selectionColor: Style.selectionFill
            selectedTextColor: Commons.Color.foreground
            font.family: Style.font.family
            font.pixelSize: Style.font.body
            leftPadding: Style.spacing.controlPaddingX
            rightPadding: Style.spacing.controlPaddingX
            topPadding: Style.spacing.inputPaddingY
            bottomPadding: Style.spacing.inputPaddingY
            KeyNavigation.priority: KeyNavigation.BeforeItem
            KeyNavigation.tab: saveButton
            KeyNavigation.backtab: categoryField
            Keys.onPressed: function(e) { formKeys.handle(e, false) }
            background: BorderSurface {
              color: Style.controlFill(notesField.activeFocus, notesField.hovered, Commons.Color.foreground, Commons.Color.accent)
              borderSpec: Border.controlSpec(notesField.activeFocus ? "focus" : (notesField.hovered ? "hover-cursor" : "normal"), Commons.Color.foreground, Commons.Color.accent)
              radius: Style.cornerRadius
            }
          }
        }

        PlainText {
          visible: root.formError !== "" || (root.errorText !== "" && root.mode === "form")
          width: parent.width
          wrapMode: Text.WordWrap
          elide: Text.ElideNone
          color: Commons.Color.urgent
          font.pixelSize: Style.font.bodySmall
          text: root.formError || root.errorText
        }

        Item {
          width: parent.width
          height: formButtons.implicitHeight + Style.space(6)

          Row {
            id: formButtons
            anchors.right: parent.right
            anchors.bottom: parent.bottom
            spacing: Style.space(6)
            Button {
              text: strings.t("form.cancel")
              bordered: true
              focusable: true
              onClicked: root.cancelForm()
              Keys.onEscapePressed: root.cancelForm()
            }
            Button {
              id: saveButton
              enabled: !root.copyOnly
              iconText: root.busy ? "󰝲" : "󰄬"
              iconSpinning: root.busy
              text: strings.t("form.save")
              bordered: true
              selected: true
              focusable: true
              KeyNavigation.backtab: root.capturing ? titleField : notesField
              KeyNavigation.tab: titleField
              onClicked: root.saveForm()
              Keys.onEscapePressed: root.cancelForm()
            }
          }
        }

        PlainText {
          width: parent.width
          color: Util.alpha(Commons.Color.popups.text, 0.4)
          font.pixelSize: Style.font.caption
          horizontalAlignment: Text.AlignHCenter
          text: strings.t(root.capturing ? "capture.hints" : "form.hints")
        }

        QtObject {
          id: formKeys
          function handle(e, singleLine) {
            if (e.key === Qt.Key_Escape) { root.cancelForm(); e.accepted = true }
            else if ((e.key === Qt.Key_Return || e.key === Qt.Key_Enter)
                     && (singleLine || (e.modifiers & Qt.ControlModifier))) {
              root.saveForm(); e.accepted = true
            }
          }
        }
      }

      Column {
        id: reviewColumn
        visible: root.mode === "form" && !!root.reviewTask
        width: parent.width
        spacing: Style.space(6)
        readonly property var fields: root.reviewTask ? Model.reviewFields(root.originalTask,
          [titleField.text, dueField.text, root.formPriority, notesField.text, categoryField.text], root.reviewTask) : []
        PlainText {
          width: parent.width
          wrapMode: Text.WordWrap
          elide: Text.ElideNone
          text: strings.t("form.review")
        }
        QQC.ScrollView {
          width: parent.width
          height: Style.space(260)
          QQC.TextArea {
            id: reviewBox
            readOnly: true
            selectByMouse: true
            textFormat: TextEdit.PlainText
            color: Commons.Color.foreground
            wrapMode: TextEdit.Wrap
            text: reviewColumn.fields.map(function(f, i) {
              var label = strings.t(["form.title", "form.due", "form.priority", "form.notes", "form.categories"][i])
              if (f.clipped) label = strings.t(i === 0 ? "form.clippedTitle" : i === 4 ? "form.clippedCategories" : "form.clippedNotes")
              var mark = f.editable ? (root.keepDraft[i] ? "[x] " : "[ ] ") + (i + 1) + " " : ""
              return mark + label + "\n" + strings.t("form.server") + " " + f.server
                + "\n" + strings.t("form.draft") + " " + f.draft
            }).join("\n\n")
            Keys.onPressed: function(e) {
              var i = e.key - Qt.Key_1
              if (i >= 0 && i < 5 && reviewColumn.fields[i].editable) {
                var next = root.keepDraft.slice()
                next[i] = !next[i]
                root.keepDraft = next
              } else if (e.key === Qt.Key_Return || e.key === Qt.Key_Enter) root.finishReview(reviewColumn.fields)
              else if (e.key === Qt.Key_Escape) root.cancelForm()
              else return
              e.accepted = true
            }
          }
        }
      }

      // ================= SETTINGS =================
      SettingsView {
        id: settingsView
        panelRoot: root
        visible: root.mode === "settings"
        width: parent.width
      }
    }
  }
}
