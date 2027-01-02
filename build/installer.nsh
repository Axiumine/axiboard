; Axiboard among the apps Explorer offers for Markdown files ("Open with"),
; without taking them over: the default value of .md and .markdown (which app
; opens them) is never written, only Axiboard's own ProgID and the lists of
; apps that can open them. The uninstall takes away what the install added.
; Documents (PDF, Word, Excel, PowerPoint) are offered the same way, under one
; ProgID of their own.
; electron-builder includes this file by itself (build/installer.nsh).

!macro offerDocument EXTENSION
  WriteRegStr SHELL_CONTEXT "Software\Classes\.${EXTENSION}\OpenWithProgids" "Axiboard.document" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".${EXTENSION}" ""
!macroend

!macro withdrawDocument EXTENSION
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXTENSION}\OpenWithProgids" "Axiboard.document"
!macroend

!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\Axiboard.md" "" "Markdown document"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Axiboard.md\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Axiboard.md\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\.md\OpenWithProgids" "Axiboard.md" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.markdown\OpenWithProgids" "Axiboard.md" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".md" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".markdown" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Axiboard.document" "" "Document"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Axiboard.document\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Axiboard.document\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  !insertmacro offerDocument "pdf"
  !insertmacro offerDocument "docx"
  !insertmacro offerDocument "dotx"
  !insertmacro offerDocument "docm"
  !insertmacro offerDocument "xlsx"
  !insertmacro offerDocument "xltx"
  !insertmacro offerDocument "xlsm"
  !insertmacro offerDocument "pptx"
  !insertmacro offerDocument "ppsx"
  !insertmacro offerDocument "potx"
  !insertmacro offerDocument "pptm"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Axiboard.md"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.md\OpenWithProgids" "Axiboard.md"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.markdown\OpenWithProgids" "Axiboard.md"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Axiboard.document"
  !insertmacro withdrawDocument "pdf"
  !insertmacro withdrawDocument "docx"
  !insertmacro withdrawDocument "dotx"
  !insertmacro withdrawDocument "docm"
  !insertmacro withdrawDocument "xlsx"
  !insertmacro withdrawDocument "xltx"
  !insertmacro withdrawDocument "xlsm"
  !insertmacro withdrawDocument "pptx"
  !insertmacro withdrawDocument "ppsx"
  !insertmacro withdrawDocument "potx"
  !insertmacro withdrawDocument "pptm"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes"
  DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
