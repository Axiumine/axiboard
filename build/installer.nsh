; Axiboard among the apps Explorer offers for Markdown files ("Open with"),
; without taking them over: the default value of .md and .markdown (which app
; opens them) is never written, only Axiboard's own ProgID and the lists of
; apps that can open them. The uninstall takes away what the install added.
; electron-builder includes this file by itself (build/installer.nsh).

!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\Axiboard.md" "" "Markdown document"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Axiboard.md\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Axiboard.md\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\.md\OpenWithProgids" "Axiboard.md" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.markdown\OpenWithProgids" "Axiboard.md" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".md" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".markdown" ""
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Axiboard.md"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.md\OpenWithProgids" "Axiboard.md"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.markdown\OpenWithProgids" "Axiboard.md"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes"
  DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
