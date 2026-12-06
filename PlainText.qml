import QtQuick
import qs.Commons
import qs.Commons as Commons

// Every label in this plugin. Task titles and notes come from the server,
// so nothing here may be read as rich text.
Text {
  textFormat: Text.PlainText
  color: Commons.Color.popups.text
  font.family: Style.font.family
  font.pixelSize: Style.font.body
  elide: Text.ElideRight
}
