import QtQuick
import QtQuick.Controls as QQC
import qs.Commons
import qs.Commons as Commons
import qs.Ui

// The panel's settings surface: how to reach the task list (and where the
// password lives), what the bar shows, where else the list can be read, and
// the setup check. Panel.qml owns the state and the helper processes; this
// file only lays them out and calls back, so nothing here handles a secret
// beyond handing it to Panel.saveConnection().
Item {
  id: root

  // Panel.qml root: state properties and the functions that run the helper.
  property Item panelRoot: null

  readonly property color fg: Commons.Color.popups.text
  readonly property color dim: Util.alpha(Commons.Color.popups.text, 0.55)
  readonly property color ok: Commons.Color.accent
  readonly property color bad: Commons.Color.urgent

  implicitHeight: column.implicitHeight
  width: parent ? parent.width : Style.space(460)

  Commons.Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  function section(name) { return strings.t("settings.section." + name) }

  function focusFirst() {
    if (root.panelRoot.settingsSection === "connection") urlField.forceActiveFocus()
    else if (root.panelRoot.settingsSection === "display") badgeDropdown.forceActiveFocus()
    else checkAgain.forceActiveFocus()
  }

  // A saved password never goes back into the field: it stays in the keyring
  // or the settings file, and an empty field means "keep the saved one".
  function clearFields() {
    passwordField.text = ""
    root.panelRoot.passwordTyped = false
  }

  function authLabel(mode) {
    return mode === "keyring" ? strings.t("settings.auth.keyring")
      : mode === "file" ? strings.t("settings.auth.file")
      : mode === "pass" ? strings.t("settings.auth.pass")
      : strings.t("settings.auth.auto")
  }

  Column {
    id: column
    width: parent.width
    spacing: Style.space(8)

    // ---- header -----------------------------------------------------------
    Item {
      width: parent.width
      height: Math.max(titleText.implicitHeight, doneButton.implicitHeight)

      PlainText {
        id: titleText
        anchors.left: parent.left
        anchors.right: doneButton.left
        anchors.rightMargin: Style.space(8)
        anchors.verticalCenter: parent.verticalCenter
        text: strings.t("settings.title")
        font.pixelSize: Style.font.heading
        font.bold: true
      }

      Button {
        id: doneButton
        anchors.right: parent.right
        anchors.verticalCenter: parent.verticalCenter
        iconText: "󰄬"
        text: strings.t("settings.done")
        bordered: true
        onClicked: root.panelRoot.closeSettings()
        Keys.onEscapePressed: root.panelRoot.closeSettings()
      }
    }

    // ---- section tabs -----------------------------------------------------
    Row {
      width: parent.width
      spacing: Style.space(4)

      Repeater {
        model: ["connection", "display", "terminal", "checks"]

        Button {
          required property var modelData
          text: root.section(modelData)
          bordered: true
          selected: root.panelRoot.settingsSection === modelData
          focusable: true
          onClicked: root.panelRoot.openSection(modelData)
        }
      }
    }

    PanelSeparator { width: parent.width }

    // ================= CONNECTION =================
    Column {
      id: connection
      visible: root.panelRoot.settingsSection === "connection"
      width: parent.width
      spacing: Style.space(6)

      PlainText {
        width: parent.width
        color: root.dim
        font.pixelSize: Style.font.caption
        wrapMode: Text.WordWrap
        elide: Text.ElideNone
        text: strings.t("settings.authHint")
      }

      Dropdown {
        id: authDropdown
        width: parent.width
        label: strings.t("settings.authLabel")
        value: root.panelRoot.formAuth
        options: [
          { value: "auto", label: root.authLabel("auto") },
          { value: "keyring", label: root.authLabel("keyring") },
          { value: "file", label: root.authLabel("file") },
          { value: "pass", label: root.authLabel("pass") }
        ]
        onChanged: function(v) { root.panelRoot.formAuth = v }
      }

      PlainText { text: strings.t("settings.url"); color: root.dim; font.pixelSize: Style.font.caption; topPadding: Style.space(2) }
      TextField {
        id: urlField
        width: parent.width
        text: root.panelRoot.formUrl
        placeholderText: "https://server.example/user/tasks/"
        maximumLength: 400
        KeyNavigation.tab: userField
        onTextChanged: if (text !== root.panelRoot.formUrl) root.panelRoot.formUrl = text
        onAccepted: root.panelRoot.saveConnection(passwordField.text)
      }

      PlainText { text: strings.t("settings.username"); color: root.dim; font.pixelSize: Style.font.caption; topPadding: Style.space(2) }
      TextField {
        id: userField
        width: parent.width
        text: root.panelRoot.formUser
        placeholderText: strings.t("settings.usernamePlaceholder")
        maximumLength: 200
        KeyNavigation.tab: passwordField
        KeyNavigation.backtab: urlField
        onTextChanged: if (text !== root.panelRoot.formUser) root.panelRoot.formUser = text
        onAccepted: root.panelRoot.saveConnection(passwordField.text)
      }

      PlainText {
        text: root.panelRoot.formAuth === "pass" ? strings.t("settings.passEntries")
          : strings.t("settings.password")
        color: root.dim
        font.pixelSize: Style.font.caption
        topPadding: Style.space(2)
      }

      Row {
        visible: root.panelRoot.formAuth !== "pass"
        width: parent.width
        spacing: Style.space(4)

        TextField {
          id: passwordField
          width: parent.width - revealButton.width - Style.space(4)
          password: true
          placeholderText: root.panelRoot.hasSavedPassword
            ? strings.t("settings.passwordSaved")
            : strings.t("settings.passwordPlaceholder")
          maximumLength: 400
          KeyNavigation.tab: saveButton
          KeyNavigation.backtab: userField
          onTextChanged: root.panelRoot.passwordTyped = text.length > 0
          onAccepted: root.panelRoot.saveConnection(text)
        }
        Button {
          id: revealButton
          iconText: passwordField.revealed ? "󰈉" : "󰈈"
          tooltipText: strings.t("settings.reveal")
          bordered: true
          onClicked: passwordField.revealed = !passwordField.revealed
        }
      }

      Row {
        visible: root.panelRoot.formAuth === "pass"
        width: parent.width
        spacing: Style.space(4)

        Column {
          width: (parent.width - Style.space(4)) / 2
          spacing: Style.space(2)
          PlainText { text: strings.t("settings.userEntry"); color: root.dim; font.pixelSize: Style.font.caption }
          TextField {
            width: parent.width
            text: root.panelRoot.formUserEntry
            placeholderText: "caldav/user"
            maximumLength: 200
            onTextChanged: if (text !== root.panelRoot.formUserEntry) root.panelRoot.formUserEntry = text
            onAccepted: root.panelRoot.saveConnection("")
          }
        }
        Column {
          width: (parent.width - Style.space(4)) / 2
          spacing: Style.space(2)
          PlainText { text: strings.t("settings.passEntry"); color: root.dim; font.pixelSize: Style.font.caption }
          TextField {
            width: parent.width
            text: root.panelRoot.formPassEntry
            placeholderText: "caldav/password"
            maximumLength: 200
            onTextChanged: if (text !== root.panelRoot.formPassEntry) root.panelRoot.formPassEntry = text
            onAccepted: root.panelRoot.saveConnection("")
          }
        }
      }

      PlainText {
        width: parent.width
        visible: root.panelRoot.settingsError !== ""
        wrapMode: Text.WordWrap
        elide: Text.ElideNone
        color: root.bad
        font.pixelSize: Style.font.bodySmall
        text: root.panelRoot.settingsError
      }

      PlainText {
        width: parent.width
        visible: root.panelRoot.settingsNotice !== ""
        wrapMode: Text.WordWrap
        elide: Text.ElideNone
        color: root.ok
        font.pixelSize: Style.font.bodySmall
        text: root.panelRoot.settingsNotice
      }

      Item {
        width: parent.width
        height: connectionButtons.implicitHeight

        Row {
          id: connectionButtons
          anchors.right: parent.right
          spacing: Style.space(6)

          Button {
            iconText: root.panelRoot.settingsBusy ? "󰝲" : "󰍉"
            iconSpinning: root.panelRoot.settingsBusy
            text: strings.t("settings.findLists")
            bordered: true
            focusable: true
            onClicked: root.panelRoot.findLists(passwordField.text)
          }
          Button {
            id: saveButton
            iconText: root.panelRoot.settingsBusy ? "󰝲" : "󰄬"
            iconSpinning: root.panelRoot.settingsBusy
            text: strings.t("settings.save")
            bordered: true
            selected: true
            focusable: true
            KeyNavigation.backtab: passwordField
            KeyNavigation.tab: authDropdown
            onClicked: root.panelRoot.saveConnection(passwordField.text)
          }
        }
      }

      Dropdown {
        id: listDropdown
        width: parent.width
        visible: root.panelRoot.listChoices.length > 0
        label: strings.t("settings.pickList")
        value: ""
        options: root.panelRoot.listChoices
        onChanged: function(url) { root.panelRoot.chooseList(url) }
      }

      PlainText {
        width: parent.width
        visible: root.panelRoot.configPath !== ""
        color: root.dim
        font.pixelSize: Style.font.caption
        wrapMode: Text.WordWrap
        elide: Text.ElideNone
        text: strings.t("settings.storedAt").arg(root.panelRoot.configPath)
      }
    }

    // ================= DISPLAY =================
    Column {
      id: display
      visible: root.panelRoot.settingsSection === "display"
      width: parent.width
      spacing: Style.space(6)

      Dropdown {
        id: badgeDropdown
        width: parent.width
        label: strings.t("settings.badge")
        value: root.panelRoot.badgeMode
        options: [
          { value: "due", label: strings.t("settings.badge.due") },
          { value: "open", label: strings.t("settings.badge.open") },
          { value: "none", label: strings.t("settings.badge.none") }
        ]
        onChanged: function(v) { root.panelRoot.applyPrefs(v, root.panelRoot.refreshMinutes, root.panelRoot.showDone) }
      }

      NumberField {
        label: strings.t("settings.refresh")
        value: root.panelRoot.refreshMinutes
        from: 0
        to: 1440
        stepSize: 5
        onModified: function(v) { root.panelRoot.applyPrefs(root.panelRoot.badgeMode, v, root.panelRoot.showDone) }
      }

      Toggle {
        width: parent.width
        label: strings.t("settings.showCompleted")
        description: strings.t("settings.showCompletedHint")
        checked: root.panelRoot.showDone
        onClicked: root.panelRoot.applyPrefs(root.panelRoot.badgeMode, root.panelRoot.refreshMinutes, !root.panelRoot.showDone)
      }

      PlainText {
        width: parent.width
        color: root.dim
        font.pixelSize: Style.font.caption
        wrapMode: Text.WordWrap
        elide: Text.ElideNone
        text: strings.t("settings.displayHint")
      }
    }

    // ================= TERMINAL =================
    Column {
      id: terminal
      visible: root.panelRoot.settingsSection === "terminal"
      width: parent.width
      spacing: Style.space(6)

      PlainText { width: parent.width; text: strings.t("settings.mirador"); font.bold: true }
      PlainText {
        width: parent.width
        color: root.dim
        font.pixelSize: Style.font.caption
        wrapMode: Text.WordWrap
        elide: Text.ElideNone
        text: strings.t("settings.miradorHint")
      }

      TextField {
        id: miradorField
        width: parent.width - copyMirador.width - Style.space(4)
        readOnly: true
        text: root.panelRoot.miradorCommand
        selectByMouse: true
      }
      Button {
        id: copyMirador
        anchors.right: parent.right
        iconText: "󰆏"
        tooltipText: strings.t("settings.copy")
        bordered: true
        onClicked: root.panelRoot.copyText(miradorField.text)
      }

      PlainText {
        width: parent.width
        color: root.dim
        font.pixelSize: Style.font.caption
        font.family: Style.font.family
        wrapMode: Text.WordWrap
        elide: Text.ElideNone
        text: root.panelRoot.miradorSnippet
      }

      Item { width: parent.width; height: Style.space(4) }
      PanelSeparator { width: parent.width }

      Toggle {
        width: parent.width
        label: strings.t("settings.calin")
        description: strings.t("settings.calinHint")
        checked: root.panelRoot.mirrorTasks
        onClicked: root.panelRoot.setMirror(!root.panelRoot.mirrorTasks)
      }

      PlainText {
        width: parent.width
        color: root.dim
        font.pixelSize: Style.font.caption
        wrapMode: Text.WordWrap
        elide: Text.ElideNone
        text: strings.t("settings.calinSetup")
      }

      TextField {
        id: calinField
        width: parent.width - copyCalin.width - Style.space(4)
        readOnly: true
        text: root.panelRoot.mirrorAccountCommand
        selectByMouse: true
      }
      Button {
        id: copyCalin
        anchors.right: parent.right
        iconText: "󰆏"
        tooltipText: strings.t("settings.copy")
        bordered: true
        onClicked: root.panelRoot.copyText(calinField.text)
      }

      Row {
        spacing: Style.space(6)

        Button {
          iconText: "󰑐"
          text: strings.t("settings.mirrorNow")
          bordered: true
          focusable: true
          enabled: root.panelRoot.mirrorTasks
          onClicked: root.panelRoot.runMirror()
        }
      }

      PlainText {
        width: parent.width
        visible: root.panelRoot.mirrorNotice !== ""
        wrapMode: Text.WordWrap
        elide: Text.ElideNone
        color: root.ok
        font.pixelSize: Style.font.bodySmall
        text: root.panelRoot.mirrorNotice
      }

      PlainText {
        width: parent.width
        visible: root.panelRoot.mirrorError !== ""
        wrapMode: Text.WordWrap
        elide: Text.ElideNone
        color: root.bad
        font.pixelSize: Style.font.bodySmall
        text: root.panelRoot.mirrorError
      }
    }

    // ================= CHECKS =================
    Column {
      id: checks
      visible: root.panelRoot.settingsSection === "checks"
      width: parent.width
      spacing: Style.space(6)

      PlainText {
        width: parent.width
        color: root.dim
        font.pixelSize: Style.font.caption
        wrapMode: Text.WordWrap
        elide: Text.ElideNone
        text: root.panelRoot.doctorRunning ? strings.t("setup.checking") : strings.t("settings.checksHint")
      }

      Repeater {
        model: root.panelRoot.doctorReport ? root.panelRoot.doctorReport.checks.slice(0, 8) : []

        Column {
          required property var modelData
          readonly property bool failed: modelData.status === "fail"
          readonly property bool first: root.panelRoot.firstFailure && root.panelRoot.firstFailure.id === modelData.id
          width: checks.width
          spacing: Style.space(2)

          Row {
            spacing: Style.space(8)
            PlainText {
              text: modelData.status === "ok" ? "󰄬" : modelData.status === "fail" ? "󰅖" : "–"
              color: modelData.status === "ok" ? root.ok : modelData.status === "fail" ? root.bad : root.dim
              width: Style.space(16)
            }
            PlainText {
              width: checks.width - Style.space(24)
              text: modelData.label
              color: modelData.status === "skip" ? root.dim : root.fg
              font.bold: first
            }
          }
          PlainText {
            visible: first && modelData.detail !== ""
            x: Style.space(24)
            width: checks.width - x
            wrapMode: Text.WordWrap
            elide: Text.ElideNone
            color: root.dim
            font.pixelSize: Style.font.bodySmall
            text: modelData.detail
          }
          TextEdit {
            visible: first && modelData.fix !== ""
            x: Style.space(24)
            width: checks.width - x
            readOnly: true
            selectByMouse: true
            textFormat: TextEdit.PlainText
            wrapMode: TextEdit.WrapAtWordBoundaryOrAnywhere
            text: modelData.fix
            color: Commons.Color.warning
            selectionColor: Style.selectionFill
            font.family: Style.font.family
            font.pixelSize: Style.font.bodySmall
          }
        }
      }

      Row {
        spacing: Style.space(6)
        topPadding: Style.space(4)

        Button {
          id: checkAgain
          iconText: "󰑐"
          text: strings.t("setup.recheck")
          tooltipText: "r"
          bordered: true
          focusable: true
          onClicked: root.panelRoot.recheck()
        }
        Button {
          iconText: "󰆍"
          text: strings.t("setup.terminal")
          tooltipText: strings.t("setup.terminalTip")
          bordered: true
          focusable: true
          onClicked: root.panelRoot.openDoctorTerminal()
        }
      }
    }

    PlainText {
      width: parent.width
      color: Util.alpha(Commons.Color.popups.text, 0.4)
      font.pixelSize: Style.font.caption
      horizontalAlignment: Text.AlignHCenter
      text: strings.t("settings.hints")
    }
  }

  Keys.onEscapePressed: root.panelRoot.closeSettings()
}
