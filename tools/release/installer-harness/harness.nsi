; Test program for apps/desktop/build/installer.nsh (the clean reinstall when the previous version's uninstaller cannot be started). Build-time QA only: it ships nowhere.
; It runs the installer's OWN functions against a scratch folder next to itself ("work") and a scratch registry key (HKCU\Software\ds1tr-qa-harness*): no installed application, no real
; installation entry and no user data folder is touched. Compiled and run by tools/release/installer-harness.mjs; one line per check goes to harness-result.log next to the program.
Unicode true
!define DS1TR_HARNESS
!define APP_GUID "ds1tr-qa-harness"
!define INSTALL_REGISTRY_KEY "Software\ds1tr-qa-harness\install"
!define UNINSTALL_REGISTRY_KEY "Software\ds1tr-qa-harness\uninstall"
!define APP_EXECUTABLE_FILENAME "App.exe"
!define UNINSTALL_FILENAME "Uninstall App.exe"
Name "DS1TR installer harness"
OutFile "${OUT}"
RequestExecutionLevel user
SilentInstall silent
!include LogicLib.nsh
!include FileFunc.nsh
!include "${INSTALLER_NSH}"
!insertmacro customHeader

Var root
Var log
Var failed
Var count

!macro expect NAME ACTUAL EXPECTED
  IntOp $count $count + 1
  ${If} "${ACTUAL}" == "${EXPECTED}"
    FileWrite $log "PASS ${NAME}$\r$\n"
  ${Else}
    FileWrite $log "FAIL ${NAME}: got [${ACTUAL}], expected [${EXPECTED}]$\r$\n"
    IntOp $failed $failed + 1
  ${EndIf}
!macroend

!macro expectExists NAME PATH EXPECTED
  ${If} ${FileExists} "${PATH}"
    StrCpy $7 "yes"
  ${Else}
    StrCpy $7 "no"
  ${EndIf}
  !insertmacro expect "${NAME}" "$7" "${EXPECTED}"
!macroend

!macro touch PATH
  FileOpen $9 "${PATH}" w
  FileWrite $9 "x"
  FileClose $9
!macroend

; What the template leaves after an installation: the files every installation has, one marker file, and the installation entries of the registry.
!macro fakeInstall DIR MARKER VERSION
  CreateDirectory "${DIR}\resources"
  !insertmacro touch "${DIR}\App.exe"
  !insertmacro touch "${DIR}\resources\app.asar"
  !insertmacro touch "${DIR}\Uninstall App.exe"
  !insertmacro touch "${DIR}\${MARKER}"
  WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "${DIR}"
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString '"${DIR}\Uninstall App.exe" /currentuser'
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" DisplayVersion "${VERSION}"
!macroend

!macro unsafe NAME PATH
  StrCpy $ds1trA "${PATH}"
  Call ds1trCanonicalA
  Call ds1trUnsafeLocation
  ${If} $ds1trR != ""
    StrCpy $6 "refused"
  ${Else}
    StrCpy $6 "accepted"
  ${EndIf}
  !insertmacro expect "unsafe place refused: ${NAME}" "$6" "refused"
!macroend

!macro check NAME EXPECTED
  Call ds1trCheck
  !insertmacro expect "${NAME}" "$ds1trR" "${EXPECTED}"
!macroend

Section
  StrCpy $root "$EXEDIR\work"
  StrCpy $failed 0
  StrCpy $count 0
  ${If} ${FileExists} "$root\*.*"
    SetErrorLevel 3
    Quit
  ${EndIf}
  FileOpen $log "$EXEDIR\harness-result.log" w
  CreateDirectory "$root"
  DeleteRegKey HKCU "Software\ds1tr-qa-harness"
  DeleteRegKey HKCU "${DS1TR_BACKUP_KEY}"
  StrCpy $ds1trInstallMode "CurrentUser"

  ; --- places the installer never renames or deletes
  !insertmacro unsafe "a drive root" "C:\"
  !insertmacro unsafe "the Windows folder" "$WINDIR"
  !insertmacro unsafe "a folder inside Windows" "$WINDIR\System32\drivers"
  !insertmacro unsafe "the user profile" "$PROFILE"
  !insertmacro unsafe "the roaming application data" "$APPDATA"
  !insertmacro unsafe "the local application data" "$LOCALAPPDATA"
  !insertmacro unsafe "the folder of all per-user programs" "$LOCALAPPDATA\Programs"
  !insertmacro unsafe "the temp folder" "$TEMP"
  !insertmacro unsafe "the desktop" "$DESKTOP"
  !insertmacro unsafe "Program Files" "$PROGRAMFILES64"
  !insertmacro unsafe "a network path" "\\server\share\app"
  CreateDirectory "$root\game"
  !insertmacro touch "$root\game\DarkSoulsRemastered.exe"
  StrCpy $ds1trA "$root\game"
  Call ds1trUnsafeLocation
  !insertmacro expect "a game folder is refused" "$ds1trR" "game-folder"
  CreateDirectory "$root\plain"
  StrCpy $ds1trA "$root\plain"
  Call ds1trUnsafeLocation
  !insertmacro expect "an ordinary folder is accepted" "$ds1trR" ""

  ; --- the consent of a silent installation is read from the command line
  StrCpy $ds1trA "/S ${DS1TR_CONSENT_SWITCH}"
  Call ds1trConsentGiven
  !insertmacro expect "silent with the consent switch: consent" "$ds1trR" "1"
  StrCpy $ds1trA "${DS1TR_CONSENT_SWITCH} /S /D=C:\somewhere"
  Call ds1trConsentGiven
  !insertmacro expect "the consent switch first: consent" "$ds1trR" "1"
  StrCpy $ds1trA "/S"
  Call ds1trConsentGiven
  !insertmacro expect "silent without the switch: no consent" "$ds1trR" "0"
  StrCpy $ds1trA "/S --updated --force-run /currentuser"
  Call ds1trConsentGiven
  !insertmacro expect "other switches are not consent" "$ds1trR" "0"
  StrCpy $ds1trA ""
  Call ds1trConsentGiven
  !insertmacro expect "no arguments: no consent" "$ds1trR" "0"

  ; --- inside / not inside
  StrCpy $ds1trA "$root"
  StrCpy $ds1trB "$root\plain"
  Call ds1trCovers
  !insertmacro expect "a folder covers what is inside it" "$ds1trT1" "1"
  StrCpy $ds1trA "$root\plain"
  StrCpy $ds1trB "$root\plain-other"
  Call ds1trCovers
  !insertmacro expect "a folder does not cover a sibling whose name begins the same" "$ds1trT1" "0"
  StrCpy $ds1trA "$root\plain"
  StrCpy $ds1trB "$root\PLAIN"
  Call ds1trCovers
  !insertmacro expect "the comparison ignores case" "$ds1trT1" "1"

  ; --- links
  CreateDirectory "$root\links\target"
  CreateDirectory "$root\links\tree\sub"
  !insertmacro touch "$root\links\target\outside.txt"
  nsExec::Exec '"$SYSDIR\cmd.exe" /c mklink /J "$root\links\tree\sub\link" "$root\links\target"'
  Pop $0
  !insertmacro expect "the test junction was created" "$0" "0"
  Push "$root\links\tree"
  Call ds1trTreeHasLink
  Pop $0
  !insertmacro expect "a link deep in a folder is found" "$0" "1"
  Push "$root\links\target"
  Call ds1trTreeHasLink
  Pop $0
  !insertmacro expect "a folder without links is clean" "$0" "0"
  Push "$root\links\missing"
  Call ds1trTreeHasLink
  Pop $0
  !insertmacro expect "a folder that cannot be read counts as unsafe" "$0" "1"

  ; --- nothing of a previous version on the disk
  WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$root\gone"
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString '"$root\gone\Uninstall App.exe" /currentuser'
  StrCpy $INSTDIR "$root\gone"
  !insertmacro check "a recorded folder that no longer exists: a normal installation" ""
  CreateDirectory "$root\gone"
  !insertmacro check "an empty folder: a normal installation" ""
  RMDir "$root\gone"

  ; --- the clean reinstall that succeeds
  !insertmacro fakeInstall "$root\app" "stale.dll" "1.1.0"
  StrCpy $INSTDIR "$root\app"
  !insertmacro check "the application's own folder is verified" "ok"
  Call ds1trSetAside
  !insertmacro expect "the folder is set aside" "$ds1trR" "set-aside"
  !insertmacro expect "the clean reinstall is marked active" "$ds1trActive" "1"
  !insertmacro expectExists "set aside: the program folder is gone" "$root\app\*.*" "no"
  !insertmacro expectExists "set aside: the old files are in the rollback folder" "$root\app.rollback\stale.dll" "yes"
  ReadRegStr $0 HKCU "${DS1TR_BACKUP_KEY}\uninstall" DisplayVersion
  !insertmacro expect "set aside: the uninstall entry was copied" "$0" "1.1.0"
  ReadRegStr $0 HKCU "${DS1TR_BACKUP_KEY}\install" InstallLocation
  !insertmacro expect "set aside: the installation entry was copied" "$0" "$root\app"
  !insertmacro fakeInstall "$root\app" "new.dll" "1.2.0"
  Call ds1trVerifyInstalled
  !insertmacro expect "a complete new installation is recognised" "$ds1trR" ""
  ; a link inside the set-aside folder: nothing is deleted through it, the folder is kept
  nsExec::Exec '"$SYSDIR\cmd.exe" /c mklink /J "$root\app.rollback\link" "$root\links\target"'
  Pop $0
  Call ds1trCommit
  !insertmacro expect "commit with a link in the old folder: the folder is kept, not deleted" "$ds1trR" "kept"
  !insertmacro expectExists "commit with a link: the old files are still there" "$root\app.rollback\stale.dll" "yes"
  !insertmacro expectExists "commit with a link: what the link points at is untouched" "$root\links\target\outside.txt" "yes"
  RMDir "$root\app.rollback\link"
  StrCpy $ds1trRollbackDir "$root\app.rollback"
  Call ds1trCommit
  !insertmacro expect "commit: the old folder is deleted" "$ds1trR" ""
  !insertmacro expectExists "commit: no rollback folder is left" "$root\app.rollback\*.*" "no"
  !insertmacro expectExists "commit: no file of the old version is in the program folder" "$root\app\stale.dll" "no"
  !insertmacro expectExists "commit: the new files are in place" "$root\app\new.dll" "yes"
  ClearErrors
  ReadRegStr $0 HKCU "${DS1TR_BACKUP_KEY}\uninstall" DisplayVersion
  !insertmacro expect "commit: the registry copy is gone" "$0" ""
  !insertmacro expect "commit: no longer active" "$ds1trActive" "0"

  ; --- the installation that fails: rollback
  !insertmacro check "the installed 1.2.0 is verified" "ok"
  Call ds1trSetAside
  !insertmacro expect "the folder is set aside again" "$ds1trR" "set-aside"
  CreateDirectory "$root\app"
  !insertmacro touch "$root\app\App.exe"
  !insertmacro touch "$root\app\partial.bin"
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" DisplayVersion "9.9.9"
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" AddedByTheFailedRun "x"
  WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$root\wrong"
  Call ds1trVerifyInstalled
  !insertmacro expect "an incomplete new installation is recognised" "$ds1trR" "incomplete"
  ; a file of the partial installation is in use: the rollback says so, deletes nothing more and keeps the old folder and the registry copy
  FileOpen $8 "$root\app\partial.bin" r
  Call ds1trRollback
  !insertmacro expect "rollback with a file in use: reported as inconsistent" "$ds1trR" "inconsistent:new-files"
  !insertmacro expectExists "rollback with a file in use: the old folder is kept" "$root\app.rollback\new.dll" "yes"
  ReadRegStr $0 HKCU "${DS1TR_BACKUP_KEY}\uninstall" DisplayVersion
  !insertmacro expect "rollback with a file in use: the registry copy is kept" "$0" "1.2.0"
  FileClose $8
  Call ds1trRollback
  !insertmacro expect "rollback: the previous state is back" "$ds1trR" ""
  !insertmacro expectExists "rollback: the previous files are in the program folder" "$root\app\new.dll" "yes"
  !insertmacro expectExists "rollback: the partial files are gone" "$root\app\partial.bin" "no"
  !insertmacro expectExists "rollback: no rollback folder is left" "$root\app.rollback\*.*" "no"
  ReadRegStr $0 HKCU "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
  !insertmacro expect "rollback: the uninstall entry is the previous one" "$0" "1.2.0"
  ClearErrors
  ReadRegStr $0 HKCU "${UNINSTALL_REGISTRY_KEY}" AddedByTheFailedRun
  !insertmacro expect "rollback: a value the failed run added is gone" "$0" ""
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  !insertmacro expect "rollback: the installation entry is the previous one" "$0" "$root\app"
  ClearErrors
  ReadRegStr $0 HKCU "${DS1TR_BACKUP_KEY}\uninstall" DisplayVersion
  !insertmacro expect "rollback: the registry copy is gone" "$0" ""

  ; --- an earlier run left its folder: never overwritten, nothing changed
  CreateDirectory "$root\app.rollback"
  !insertmacro touch "$root\app.rollback\keep.txt"
  !insertmacro check "verified, with an older rollback folder present" "ok"
  Call ds1trSetAside
  !insertmacro expect "an existing rollback folder stops the run" "$ds1trR" "refused:earlier-run-unfinished"
  !insertmacro expectExists "existing rollback folder: the program folder is untouched" "$root\app\new.dll" "yes"
  !insertmacro expectExists "existing rollback folder: it is untouched" "$root\app.rollback\keep.txt" "yes"
  Delete "$root\app.rollback\keep.txt"
  RMDir "$root\app.rollback"

  ; --- a file in use: the rename fails as a whole, nothing changed
  FileOpen $8 "$root\app\new.dll" r
  !insertmacro check "verified, with a file in use" "ok"
  Call ds1trSetAside
  !insertmacro expect "a file in use stops the run" "$ds1trR" "refused:in-use"
  FileClose $8
  !insertmacro expectExists "file in use: the program folder is untouched" "$root\app\new.dll" "yes"
  !insertmacro expectExists "file in use: no rollback folder was made" "$root\app.rollback\*.*" "no"
  ClearErrors
  ReadRegStr $0 HKCU "${DS1TR_BACKUP_KEY}\uninstall" DisplayVersion
  !insertmacro expect "file in use: no registry copy is left" "$0" ""

  ; --- what is not verified is refused
  CreateDirectory "$root\elsewhere"
  StrCpy $INSTDIR "$root\elsewhere"
  !insertmacro check "another folder than the recorded one is refused" "refused:different-folder"
  StrCpy $INSTDIR "$root\app"
  StrCpy $ds1trInstallMode "all"
  !insertmacro check "an installation for all users is refused" "refused:all-users"
  StrCpy $ds1trInstallMode "CurrentUser"
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString '"$root\elsewhere\Uninstall App.exe" /currentuser'
  !insertmacro check "an uninstall entry that points elsewhere is refused" "refused:not-recognised"
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString '"$root\app\Uninstall App.exe" /currentuser'
  !insertmacro touch "$root\app\DarkSoulsRemastered.exe"
  !insertmacro check "a folder that holds the game is refused" "refused:game-folder"
  Delete "$root\app\DarkSoulsRemastered.exe"
  CreateDirectory "$root\unknown"
  !insertmacro touch "$root\unknown\something.txt"
  WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$root\unknown"
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString '"$root\unknown\Uninstall App.exe" /currentuser'
  StrCpy $INSTDIR "$root\unknown"
  !insertmacro check "a folder without any file of the application is refused" "refused:not-recognised"
  nsExec::Exec '"$SYSDIR\cmd.exe" /c mklink /J "$root\applink" "$root\app"'
  Pop $0
  WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$root\applink"
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString '"$root\applink\Uninstall App.exe" /currentuser'
  StrCpy $INSTDIR "$root\applink"
  !insertmacro check "a program folder that is a link is refused" "refused:link"
  RMDir "$root\applink"
  DeleteRegValue HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  WriteRegStr HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString '"$root\app\Uninstall App.exe" /currentuser'
  StrCpy $INSTDIR "$root\app"
  !insertmacro check "a folder that exists but is not on record is refused" "refused:not-recorded"
  !insertmacro expectExists "after every refusal the program folder is untouched" "$root\app\new.dll" "yes"

  ; --- leave nothing behind
  RMDir "$root\links\tree\sub\link"
  DeleteRegKey HKCU "Software\ds1tr-qa-harness"
  DeleteRegKey HKCU "${DS1TR_BACKUP_KEY}"
  SetOutPath "$EXEDIR"
  Push "$root"
  Call ds1trTreeHasLink
  Pop $0
  !insertmacro expect "the work folder holds no link before it is deleted" "$0" "0"
  ${If} $0 == "0"
    RMDir /r "$root"
  ${EndIf}
  FileWrite $log "SUMMARY checks $count failed $failed$\r$\n"
  FileClose $log
  ${If} $failed > 0
    SetErrorLevel 1
  ${EndIf}
SectionEnd
