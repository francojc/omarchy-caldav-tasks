import QtQuick
import qs.Commons
import qs.Ui

// Bar icon for CalDAV Tasks. The panel (Panel.qml) owns the data, the
// CalDAV helper and the UI; this widget hosts it, shows a count, and answers
// the bar's panel contract (open/close/opened, closeForPopoutSwitch).
BarWidget {
  id: root
  moduleName: "jeridf.caldav-tasks"

  readonly property var panel: panelLoader.item
  readonly property bool opened: panel ? panel.opened === true : false
  readonly property bool popoutSwitchClosing: panel ? panel.popoutSwitchClosing === true : false

  function open() { if (panel) panel.open() }
  function close() { if (panel) panel.close() }
  function togglePanel() { if (panel) panel.toggle() }
  function refresh() { if (panel) panel.refresh() }
  function closeForPopoutSwitch() { if (panel) panel.closeForPopoutSwitch() }

  function injectPanel() {
    var target = panelLoader.item
    if (!target) return
    if ("bar" in target) target.bar = root.bar
    if ("settings" in target) target.settings = root.settings
    if ("anchorItem" in target) target.anchorItem = button
    if ("hostWidget" in target) target.hostWidget = root
  }

  // "due": overdue + due today, "open": every open task, "none": icon only.
  readonly property string badgeMode: String(setting("badge", "due"))
  readonly property int badgeCount: !panel ? 0
    : badgeMode === "open" ? panel.openCount
    : badgeMode === "due" ? panel.overdueCount + panel.todayCount
    : 0
  // Never connected (no server saved), credentials unreadable, server
  // unreachable, or normal. A fresh install must not look like a network
  // error, so it gets the settings glyph.
  readonly property bool notConnected: !!panel && !panel.loaded && panel.errorKind === "setup"
  readonly property string icon: panel && panel.authFailed ? "󱦃"
    : root.notConnected ? "󰒓"
    : panel && (panel.stale || (panel.errorText !== "" && !panel.loaded)) ? "󰧠"
    : "󰝖"

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  onBarChanged: injectPanel()
  onSettingsChanged: injectPanel()

  Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  Loader {
    id: panelLoader
    active: true
    source: Qt.resolvedUrl("Panel.qml")
    visible: false
    onLoaded: {
      root.injectPanel()
      Qt.callLater(root.injectPanel)
    }
  }

  ShellIpc {
    target: "jeridf.caldav-tasks"

    function open(): void { root.open() }
    function close(): void { root.close() }
    function show(): void { root.open() }
    function hide(): void { root.close() }
    function toggle(): void { root.togglePanel() }
    function refresh(): void { root.broadcast("refresh") }
    function capture(): void { if (root.panel) root.panel.startCapture() }
    function add(): void { root.open(); if (root.panel) root.panel.startCreate() }
  }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: root.badgeCount > 0 && !root.vertical
      ? root.icon + " " + I18n.formatNumber(root.badgeCount)
      : root.icon
    active: !!root.panel && root.panel.overdueCount > 0
    tooltipText: summary + (root.panel && root.panel.syncLabel ? "\n" + root.panel.syncLabel : "")
    readonly property string summary: !root.panel ? ""
      : root.panel.authFailed ? strings.t("bar.tooltipAuth")
      : root.notConnected ? strings.t("bar.tooltipSetup")
      : root.panel.errorText !== "" && !root.panel.loaded ? strings.t("bar.tooltipServer")
      : root.panel.overdueCount > 0
        ? strings.t("bar.tooltipOverdue").arg(I18n.formatNumber(root.panel.openCount)).arg(I18n.formatNumber(root.panel.overdueCount))
        : strings.tn("bar.tooltipOpen", root.panel.openCount).arg(I18n.formatNumber(root.panel.openCount))

    onPressed: function(b) {
      if (b === Qt.MiddleButton) root.refresh()
      else if (b === Qt.RightButton) { root.open(); if (root.panel) root.panel.startCreate() }
      else root.togglePanel()
    }
  }
}
