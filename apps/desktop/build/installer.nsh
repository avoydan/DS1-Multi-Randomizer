; DS1 Multi Randomizer: what the installer does when the previous version could not be removed (docs/RELEASING.md, "Updating over an installed version").
;
; electron-builder's NSIS template removes an installed version by running that version's own uninstaller. When the uninstaller RUNS and fails, the template stops with a message. When the
; uninstaller cannot be STARTED at all (blocked or ended by security software, missing, damaged), the template only prints a line and goes on: the new files are then written over the old ones
; and files the new version no longer has stay behind. This file replaces that one case:
;
;   1. nothing of the previous version is on the disk          -> a normal installation, as before;
;   2. the folder is, beyond doubt, this application's own      -> the person is asked; on "Yes" the whole folder is set aside under a new name (one rename), the new version is installed into
;                                                                 an empty folder and the set-aside folder is deleted only after the new files were checked; if the check fails the new files
;                                                                 are removed, the old folder is renamed back and the installation entries of the registry are restored;
;   3. anything else (not verified, an unsafe place, a link, a silent installation, "No", a file in use, an earlier run left unfinished) -> a message, exit code 2, NOTHING changed.
;
; It never starts the uninstaller in another way, never retries it, never touches the user data folder or a game folder, and never overwrites or deletes a folder of an earlier unfinished run.
; The normal update (the uninstaller starts) is exactly the template's. What is NOT covered, because the template gives no hook there: the installer being ended, or giving up, WHILE it copies the
; new files (the old version then stays complete in "<folder>.rollback", untouched, and the next run of the Setup says so and stops).
;
; A silent installation behaves like case 3 unless it was started with --accept-clean-reinstall (the same consent, given on the command line; used by the automated test of this path).
;
; The functions are defined through the template's `customHeader` hook (after the template's own includes and variables) and take every key and name from the template's defines, so that
; tools/release/installer-harness/harness.nsi can run the very same code against a scratch folder and a scratch registry key.

!define DS1TR_USER_DATA_FOLDER_NAME "ds1-triple-randomizer-desktop"
!define DS1TR_ROLLBACK_SUFFIX ".rollback"
!define DS1TR_BACKUP_KEY "Software\${APP_GUID}.setup-rollback"
!define DS1TR_CONSENT_SWITCH "--accept-clean-reinstall"

; English, or Polish when the installer runs in Polish (the installer's two languages, apps/desktop/electron-builder.yml).
!macro ds1trSay VAR EN PL
  ${If} $LANGUAGE == 1045
    StrCpy ${VAR} "${PL}"
  ${Else}
    StrCpy ${VAR} "${EN}"
  ${EndIf}
!macroend

; Refuses (reason CODE) when the folder in $ds1trA is PROTECTED itself or holds it.
!macro ds1trProtect PROTECTED CODE
  StrCpy $ds1trB "${PROTECTED}"
  Call ds1trCovers
  ${If} $ds1trT1 == "1"
    StrCpy $ds1trR "${CODE}"
    Return
  ${EndIf}
!macroend

; Refuses (reason CODE) when the folder in $ds1trA lies inside PROTECTED (or is it).
!macro ds1trNotInside PROTECTED CODE
  StrCpy $ds1trT5 $ds1trA
  StrCpy $ds1trB $ds1trA
  StrCpy $ds1trA "${PROTECTED}"
  Call ds1trCanonicalA
  Call ds1trCovers
  StrCpy $ds1trA $ds1trT5
  ${If} $ds1trT1 == "1"
    StrCpy $ds1trR "${CODE}"
    Return
  ${EndIf}
!macroend

!macro ds1trRegExec ARGUMENTS
  nsExec::Exec '"$SYSDIR\reg.exe" ${ARGUMENTS}'
  Pop $ds1trT1
!macroend

!macro customHeader
!ifndef BUILD_UNINSTALLER
  !include LogicLib.nsh
  !include FileFunc.nsh

  Var ds1trA
  Var ds1trB
  Var ds1trR
  Var ds1trT1
  Var ds1trT2
  Var ds1trT3
  Var ds1trT4
  Var ds1trT5
  Var ds1trOldDir
  Var ds1trRollbackDir
  Var ds1trActive
  Var ds1trInstallMode

  ; $ds1trA := its full path without a trailing backslash ("" when it does not exist).
  Function ds1trCanonicalA
    ${If} $ds1trA != ""
      GetFullPathName $ds1trA "$ds1trA"
      ClearErrors
      StrCpy $ds1trT1 $ds1trA 1 -1
      ${If} $ds1trT1 == "\"
        StrCpy $ds1trA $ds1trA -1
      ${EndIf}
    ${EndIf}
  FunctionEnd

  ; $ds1trT1 := "1" when the path $ds1trB is the folder $ds1trA or lies inside it (both compared without regard to case), else "0". $ds1trA is canonical; $ds1trB is made canonical when it exists.
  Function ds1trCovers
    StrCpy $ds1trT1 "0"
    ${If} $ds1trA == ""
    ${OrIf} $ds1trB == ""
      Return
    ${EndIf}
    GetFullPathName $ds1trT2 "$ds1trB"
    ClearErrors
    ${If} $ds1trT2 != ""
      StrCpy $ds1trB $ds1trT2
    ${EndIf}
    StrCpy $ds1trT2 $ds1trB 1 -1
    ${If} $ds1trT2 == "\"
      StrCpy $ds1trB $ds1trB -1
    ${EndIf}
    StrLen $ds1trT2 $ds1trA
    StrCpy $ds1trT3 $ds1trB $ds1trT2
    StrCpy $ds1trT4 $ds1trB 1 $ds1trT2
    ${If} $ds1trT3 == $ds1trA
      ${If} $ds1trT4 == ""
      ${OrIf} $ds1trT4 == "\"
        StrCpy $ds1trT1 "1"
      ${EndIf}
    ${EndIf}
  FunctionEnd

  ; $ds1trR := "" when the canonical folder in $ds1trA may be renamed and later deleted by the installer, else why not.
  Function ds1trUnsafeLocation
    StrCpy $ds1trR ""
    StrLen $ds1trT1 $ds1trA
    ${If} $ds1trT1 < 4
      StrCpy $ds1trR "unsafe-location"
      Return
    ${EndIf}
    StrCpy $ds1trT1 $ds1trA 2
    ${If} $ds1trT1 == "\\"
      StrCpy $ds1trR "unsafe-location"
      Return
    ${EndIf}
    StrCpy $ds1trT1 $ds1trA 2 1
    ${If} $ds1trT1 != ":\"
      StrCpy $ds1trR "unsafe-location"
      Return
    ${EndIf}
    ; A folder that is, or holds, a place that is not the application's own.
    !insertmacro ds1trProtect "$WINDIR" "unsafe-location"
    !insertmacro ds1trProtect "$PROGRAMFILES" "unsafe-location"
    !insertmacro ds1trProtect "$PROGRAMFILES64" "unsafe-location"
    !insertmacro ds1trProtect "$COMMONFILES" "unsafe-location"
    !insertmacro ds1trProtect "$PROFILE" "unsafe-location"
    !insertmacro ds1trProtect "$APPDATA" "unsafe-location"
    !insertmacro ds1trProtect "$LOCALAPPDATA" "unsafe-location"
    !insertmacro ds1trProtect "$LOCALAPPDATA\Programs" "unsafe-location"
    !insertmacro ds1trProtect "$DESKTOP" "unsafe-location"
    !insertmacro ds1trProtect "$DOCUMENTS" "unsafe-location"
    !insertmacro ds1trProtect "$TEMP" "unsafe-location"
    !insertmacro ds1trProtect "$SMPROGRAMS" "unsafe-location"
    !insertmacro ds1trProtect "$STARTMENU" "unsafe-location"
    ; The user data (settings, history, restore points, keys) is never inside what is set aside, and the program folder is never inside the user data or Windows.
    !insertmacro ds1trProtect "$APPDATA\${DS1TR_USER_DATA_FOLDER_NAME}" "user-data"
    !insertmacro ds1trNotInside "$APPDATA\${DS1TR_USER_DATA_FOLDER_NAME}" "user-data"
    !insertmacro ds1trNotInside "$WINDIR" "unsafe-location"
    ; A game folder is never the program folder.
    ${If} ${FileExists} "$ds1trA\DarkSoulsRemastered.exe"
    ${OrIf} ${FileExists} "$ds1trA\DATA\DarkSoulsRemastered.exe"
      StrCpy $ds1trR "game-folder"
    ${EndIf}
  FunctionEnd

  ; Stack: a folder -> "1" when the folder, or anything in it at any depth, is a link (a junction, a symbolic link, any reparse point) or cannot be read; else "0".
  ; Nothing is ever deleted recursively before this has answered "0": a recursive delete must not be able to leave the folder through a link.
  Function ds1trTreeHasLink
    Exch $R0
    Push $R1
    Push $R2
    Push $R3
    System::Call 'kernel32::GetFileAttributesW(w R0) i .s'
    Pop $R3
    ${If} $R3 = -1
      StrCpy $R3 "1"
      Goto ds1tr_link_done
    ${EndIf}
    IntOp $R3 $R3 & 0x400
    ${If} $R3 <> 0
      StrCpy $R3 "1"
      Goto ds1tr_link_done
    ${EndIf}
    StrCpy $R3 "0"
    ClearErrors
    FindFirst $R1 $R2 "$R0\*.*"
    ${If} ${Errors}
      StrCpy $R3 "1"
      Goto ds1tr_link_done
    ${EndIf}
    ds1tr_link_loop:
      StrCmp $R2 "" ds1tr_link_close
      StrCmp $R2 "." ds1tr_link_next
      StrCmp $R2 ".." ds1tr_link_next
      Push "$R0\$R2"
      System::Call 'kernel32::GetFileAttributesW(w s) i .s'
      Pop $R3
      ${If} $R3 = -1
        StrCpy $R3 "1"
        Goto ds1tr_link_close
      ${EndIf}
      IntOp $R3 $R3 & 0x410
      ${If} $R3 >= 0x400
        StrCpy $R3 "1"
        Goto ds1tr_link_close
      ${EndIf}
      ${If} $R3 = 0x10
        Push "$R0\$R2"
        Call ds1trTreeHasLink
        Pop $R3
        StrCmp $R3 "1" ds1tr_link_close
      ${EndIf}
      StrCpy $R3 "0"
    ds1tr_link_next:
      ClearErrors
      FindNext $R1 $R2
      ${If} ${Errors}
        StrCpy $R2 ""
      ${EndIf}
      Goto ds1tr_link_loop
    ds1tr_link_close:
      FindClose $R1
    ds1tr_link_done:
    StrCpy $R0 $R3
    Pop $R3
    Pop $R2
    Pop $R1
    Exch $R0
  FunctionEnd

  ; $ds1trA := the canonical folder of the uninstaller that the registry's uninstall entry names ("" when there is none or it does not exist).
  Function ds1trUninstallerFolder
    ReadRegStr $ds1trT1 HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString
    ClearErrors
    StrCpy $ds1trT2 $ds1trT1 1
    ${If} $ds1trT2 == '"'
      StrCpy $ds1trT1 $ds1trT1 "" 1
      StrCpy $ds1trT3 0
      ${Do}
        StrCpy $ds1trT2 $ds1trT1 1 $ds1trT3
        ${If} $ds1trT2 == ""
          ${ExitDo}
        ${EndIf}
        ${If} $ds1trT2 == '"'
          StrCpy $ds1trT1 $ds1trT1 $ds1trT3
          ${ExitDo}
        ${EndIf}
        IntOp $ds1trT3 $ds1trT3 + 1
      ${Loop}
    ${EndIf}
    ${GetParent} "$ds1trT1" $ds1trA
    Call ds1trCanonicalA
  FunctionEnd

  ; Looks only. $ds1trR := "" (nothing of a previous version is on the disk: install normally), "ok" (the folder in $ds1trOldDir is verified and may be set aside) or "refused:<why>".
  ; Verified means: a per-user installation; the folder is the one the application's own registry entry names AND the one being installed into; the uninstaller entry of the registry points
  ; into it; it holds at least one of the application's own files; it is no link; it is no unsafe place.
  Function ds1trCheck
    StrCpy $ds1trActive "0"
    StrCpy $ds1trRollbackDir ""
    ReadRegStr $ds1trOldDir HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
    ClearErrors
    ${If} $ds1trOldDir == ""
      ; No folder on record: the uninstaller's own folder only decides whether anything is on the disk at all. A folder that exists but is not on record is not verified.
      Call ds1trUninstallerFolder
      ${If} $ds1trA == ""
      ${OrIfNot} ${FileExists} "$ds1trA\*.*"
        StrCpy $ds1trR ""
        Return
      ${EndIf}
      StrCpy $ds1trOldDir $ds1trA
      StrCpy $ds1trR "refused:not-recorded"
      Return
    ${EndIf}
    ${IfNot} ${FileExists} "$ds1trOldDir\*.*"
      StrCpy $ds1trR ""
      Return
    ${EndIf}
    ${If} $ds1trInstallMode == "all"
      StrCpy $ds1trR "refused:all-users"
      Return
    ${EndIf}
    StrCpy $ds1trA $ds1trOldDir
    Call ds1trCanonicalA
    StrCpy $ds1trOldDir $ds1trA
    ; an empty folder holds nothing to set aside
    StrCpy $ds1trT3 "empty"
    ClearErrors
    FindFirst $ds1trT1 $ds1trT2 "$ds1trOldDir\*.*"
    ${IfNot} ${Errors}
      ${DoWhile} $ds1trT2 != ""
        ${If} $ds1trT2 != "."
        ${AndIf} $ds1trT2 != ".."
          StrCpy $ds1trT3 "used"
          ${ExitDo}
        ${EndIf}
        ClearErrors
        FindNext $ds1trT1 $ds1trT2
        ${If} ${Errors}
          ${ExitDo}
        ${EndIf}
      ${Loop}
      FindClose $ds1trT1
    ${EndIf}
    ClearErrors
    ${If} $ds1trT3 == "empty"
      StrCpy $ds1trR ""
      Return
    ${EndIf}
    ; the folder being installed into is the same folder
    StrCpy $ds1trA $INSTDIR
    Call ds1trCanonicalA
    ${If} $ds1trA != $ds1trOldDir
      StrCpy $ds1trR "refused:different-folder"
      Return
    ${EndIf}
    ; no link
    Push "$ds1trOldDir"
    System::Call 'kernel32::GetFileAttributesW(w s) i .s'
    Pop $ds1trT1
    ${If} $ds1trT1 = -1
      StrCpy $ds1trR "refused:link"
      Return
    ${EndIf}
    IntOp $ds1trT1 $ds1trT1 & 0x400
    ${If} $ds1trT1 <> 0
      StrCpy $ds1trR "refused:link"
      Return
    ${EndIf}
    ; no unsafe place
    StrCpy $ds1trA $ds1trOldDir
    Call ds1trUnsafeLocation
    ${If} $ds1trR != ""
      StrCpy $ds1trR "refused:$ds1trR"
      Return
    ${EndIf}
    ; the uninstaller entry of the registry points into this folder
    Call ds1trUninstallerFolder
    ${If} $ds1trA == ""
    ${OrIf} $ds1trA != $ds1trOldDir
      StrCpy $ds1trR "refused:not-recognised"
      Return
    ${EndIf}
    ; at least one of the application's own files
    ${IfNot} ${FileExists} "$ds1trOldDir\${APP_EXECUTABLE_FILENAME}"
    ${AndIfNot} ${FileExists} "$ds1trOldDir\resources\app.asar"
    ${AndIfNot} ${FileExists} "$ds1trOldDir\${UNINSTALL_FILENAME}"
      StrCpy $ds1trR "refused:not-recognised"
      Return
    ${EndIf}
    StrCpy $ds1trR "ok"
  FunctionEnd

  ; After ds1trCheck answered "ok" and the person agreed. $ds1trR := "set-aside" (the folder is now $ds1trRollbackDir, $ds1trActive is "1") or "refused:<why>" with NOTHING changed.
  Function ds1trSetAside
    StrCpy $ds1trRollbackDir "$ds1trOldDir${DS1TR_ROLLBACK_SUFFIX}"
    ; A folder of an earlier run that did not finish is never overwritten, renamed or deleted here.
    ${If} ${FileExists} "$ds1trRollbackDir"
    ${OrIf} ${FileExists} "$ds1trRollbackDir\*.*"
      StrCpy $ds1trR "refused:earlier-run-unfinished"
      Return
    ${EndIf}
    ; The installation entries of the registry, copied before anything is renamed (a copy of an earlier run whose folder is gone is of no use any more).
    DeleteRegKey HKCU "${DS1TR_BACKUP_KEY}"
    ClearErrors
    !insertmacro ds1trRegExec 'copy "HKCU\${UNINSTALL_REGISTRY_KEY}" "HKCU\${DS1TR_BACKUP_KEY}\uninstall" /s /f'
    ${If} $ds1trT1 != "0"
      DeleteRegKey HKCU "${DS1TR_BACKUP_KEY}"
      StrCpy $ds1trR "refused:registry-copy"
      Return
    ${EndIf}
    !insertmacro ds1trRegExec 'copy "HKCU\${INSTALL_REGISTRY_KEY}" "HKCU\${DS1TR_BACKUP_KEY}\install" /s /f'
    ${If} $ds1trT1 != "0"
      DeleteRegKey HKCU "${DS1TR_BACKUP_KEY}"
      StrCpy $ds1trR "refused:registry-copy"
      Return
    ${EndIf}
    ; One rename of the whole folder: it fails as a whole when a file in it is in use.
    SetOutPath "$TEMP"
    ClearErrors
    Rename "$ds1trOldDir" "$ds1trRollbackDir"
    ${If} ${Errors}
    ${OrIf} ${FileExists} "$ds1trOldDir\*.*"
      ClearErrors
      DeleteRegKey HKCU "${DS1TR_BACKUP_KEY}"
      StrCpy $ds1trR "refused:in-use"
      Return
    ${EndIf}
    StrCpy $ds1trActive "1"
    StrCpy $ds1trR "set-aside"
  FunctionEnd

  ; $ds1trR := "" when the files every installation must have are in $INSTDIR, else "incomplete".
  Function ds1trVerifyInstalled
    StrCpy $ds1trR ""
    ${IfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ${OrIfNot} ${FileExists} "$INSTDIR\resources\app.asar"
    ${OrIfNot} ${FileExists} "$INSTDIR\${UNINSTALL_FILENAME}"
      StrCpy $ds1trR "incomplete"
    ${EndIf}
  FunctionEnd

  ; The new version is in place: the set-aside folder is deleted (only when no link is in it). $ds1trR := "" or "kept" (the folder is still there; the installation itself is complete).
  Function ds1trCommit
    StrCpy $ds1trActive "0"
    StrCpy $ds1trR ""
    Push "$ds1trRollbackDir"
    Call ds1trTreeHasLink
    Pop $ds1trT1
    ${If} $ds1trT1 == "0"
      RMDir /r "$ds1trRollbackDir"
    ${EndIf}
    ClearErrors
    ${If} ${FileExists} "$ds1trRollbackDir\*.*"
      StrCpy $ds1trR "kept"
    ${EndIf}
    DeleteRegKey HKCU "${DS1TR_BACKUP_KEY}"
    ClearErrors
  FunctionEnd

  ; The new version is NOT in place: what was written is removed, the set-aside folder is renamed back, the installation entries of the registry are restored.
  ; $ds1trR := "" (the previous state is back) or "inconsistent:<what could not be put back>" (then nothing more is deleted and the set-aside folder and the registry copy are kept).
  Function ds1trRollback
    StrCpy $ds1trR ""
    SetOutPath "$TEMP"
    ${If} ${FileExists} "$INSTDIR\*.*"
      Push "$INSTDIR"
      Call ds1trTreeHasLink
      Pop $ds1trT1
      ${If} $ds1trT1 == "0"
        RMDir /r "$INSTDIR"
      ${EndIf}
      ClearErrors
    ${EndIf}
    ${If} ${FileExists} "$INSTDIR\*.*"
      StrCpy $ds1trR "inconsistent:new-files"
      Return
    ${EndIf}
    ClearErrors
    Rename "$ds1trRollbackDir" "$ds1trOldDir"
    ${If} ${Errors}
      ClearErrors
      StrCpy $ds1trR "inconsistent:rename-back"
      Return
    ${EndIf}
    !insertmacro ds1trRegExec 'delete "HKCU\${UNINSTALL_REGISTRY_KEY}" /f'
    !insertmacro ds1trRegExec 'copy "HKCU\${DS1TR_BACKUP_KEY}\uninstall" "HKCU\${UNINSTALL_REGISTRY_KEY}" /s /f'
    ${If} $ds1trT1 != "0"
      StrCpy $ds1trR "inconsistent:registry"
      Return
    ${EndIf}
    !insertmacro ds1trRegExec 'delete "HKCU\${INSTALL_REGISTRY_KEY}" /f'
    !insertmacro ds1trRegExec 'copy "HKCU\${DS1TR_BACKUP_KEY}\install" "HKCU\${INSTALL_REGISTRY_KEY}" /s /f'
    ${If} $ds1trT1 != "0"
      StrCpy $ds1trR "inconsistent:registry"
      Return
    ${EndIf}
    DeleteRegKey HKCU "${DS1TR_BACKUP_KEY}"
    ClearErrors
    StrCpy $ds1trActive "0"
  FunctionEnd

  ; $ds1trR := "1" when the command line in $ds1trA carries the consent switch of a silent installation, else "0".
  Function ds1trConsentGiven
    StrCpy $ds1trR "0"
    ClearErrors
    ${GetOptions} "$ds1trA" "${DS1TR_CONSENT_SWITCH}" $ds1trT2
    ${IfNot} ${Errors}
      StrCpy $ds1trR "1"
    ${EndIf}
    ClearErrors
  FunctionEnd

!ifndef DS1TR_HARNESS
  ; Says why the installation stops, with exit code 2. Nothing was changed when this is called from ds1trOnUninstallerNotStarted.
  Function ds1trStop
    !insertmacro ds1trSay $ds1trT2 "Setup could not start the uninstaller of the previous version (security software may have blocked it, or the file is missing)." "Instalator nie mógł uruchomić deinstalatora poprzedniej wersji (mogło go zablokować oprogramowanie zabezpieczające albo brakuje pliku)."
    !insertmacro ds1trSay $ds1trT3 "Nothing was changed. The previous version is still installed." "Nic nie zostało zmienione. Poprzednia wersja jest nadal zainstalowana."
    !insertmacro ds1trSay $ds1trT4 "Setup did not replace the program folder itself because" "Instalator nie zastąpił folderu programu samodzielnie, ponieważ"
    ${If} $ds1trR == "refused:declined"
      !insertmacro ds1trSay $ds1trT5 "you chose not to." "wybrano „Nie”."
    ${ElseIf} $ds1trR == "refused:silent"
      !insertmacro ds1trSay $ds1trT5 "a silent installation does not replace a program folder without consent (run Setup normally, or pass ${DS1TR_CONSENT_SWITCH})." "instalacja cicha nie zastępuje folderu programu bez zgody (uruchom instalator normalnie albo podaj ${DS1TR_CONSENT_SWITCH})."
    ${ElseIf} $ds1trR == "refused:in-use"
      !insertmacro ds1trSay $ds1trT5 "a file in the program folder is in use, or the folder cannot be renamed. Close DS1 Multi Randomizer and run Setup again." "plik w folderze programu jest w użyciu albo folderu nie można przemianować. Zamknij DS1 Multi Randomizer i uruchom instalator ponownie."
    ${ElseIf} $ds1trR == "refused:earlier-run-unfinished"
      !insertmacro ds1trSay $ds1trT5 "an earlier update was not finished. The version before it is kept in:$\n$ds1trRollbackDir$\nSetup never touches that folder. Rename it back to restore that version, or move or delete it, then run Setup again." "wcześniejsza aktualizacja nie została dokończona. Pliki wersji sprzed niej są zachowane w:$\n$ds1trRollbackDir$\nInstalator nigdy nie rusza tego folderu. Przywróć mu poprzednią nazwę, aby odzyskać tamtą wersję, albo przenieś go lub usuń i uruchom instalator ponownie."
    ${ElseIf} $ds1trR == "refused:different-folder"
      !insertmacro ds1trSay $ds1trT5 "the previous version is in another folder than the one chosen now:$\n$ds1trOldDir$\nInstall into that folder, or uninstall the previous version first." "poprzednia wersja jest w innym folderze niż wybrany teraz:$\n$ds1trOldDir$\nZainstaluj do tamtego folderu albo najpierw odinstaluj poprzednią wersję."
    ${ElseIf} $ds1trR == "refused:all-users"
      !insertmacro ds1trSay $ds1trT5 "this is supported only for an installation for the current user." "jest to obsługiwane tylko dla instalacji dla bieżącego użytkownika."
    ${ElseIf} $ds1trR == "refused:registry-copy"
      !insertmacro ds1trSay $ds1trT5 "the installation entries of the registry could not be copied first, so a failed installation could not be undone." "nie udało się najpierw skopiować wpisów instalacyjnych rejestru, więc nieudanej instalacji nie dałoby się cofnąć."
    ${Else}
      !insertmacro ds1trSay $ds1trT5 "the folder could not be verified as this application's own program folder in a safe place ($ds1trR):$\n$ds1trOldDir" "folderu nie udało się zweryfikować jako własnego folderu programu tej aplikacji w bezpiecznym miejscu ($ds1trR):$\n$ds1trOldDir"
    ${EndIf}
    !insertmacro ds1trSay $ds1trT1 "You can uninstall the previous version in Windows Settings, or use the Portable build." "Możesz odinstalować poprzednią wersję w Ustawieniach systemu Windows albo użyć wersji Portable."
    DetailPrint "The previous version was not removed and the installation stops ($ds1trR). Nothing was changed."
    MessageBox MB_OK|MB_ICONSTOP "$ds1trT2$\n$\n$ds1trT3$\n$\n$ds1trT4 $ds1trT5$\n$\n$ds1trT1" /SD IDOK
    SetErrorLevel 2
    Quit
  FunctionEnd

  ; The previous version's uninstaller could not be started (the template's error flag).
  Function ds1trOnUninstallerNotStarted
    Call ds1trCheck
    ${If} $ds1trR == ""
      DetailPrint "The previous version's uninstaller could not be started; nothing of that version is in the folder, so this is a normal installation."
      Return
    ${EndIf}
    ${If} $ds1trR != "ok"
      Call ds1trStop
    ${EndIf}
    ${If} ${Silent}
      ${GetParameters} $ds1trA
      Call ds1trConsentGiven
      ${If} $ds1trR != "1"
        StrCpy $ds1trR "refused:silent"
        Call ds1trStop
      ${EndIf}
    ${Else}
      !insertmacro ds1trSay $ds1trT2 "The uninstaller of the previous version could not be started (security software may have blocked it), so the previous version was not removed.$\n$\nSetup can set the previous program folder aside, install this version into a clean folder, and then delete the old program files. If the installation fails, the previous folder is put back.$\n$\nFolder: $ds1trOldDir$\n$\nYour settings, history, restore points and game files are not in this folder and are not touched.$\n$\nReplace the program folder?" "Nie udało się uruchomić deinstalatora poprzedniej wersji (mogło go zablokować oprogramowanie zabezpieczające), więc poprzednia wersja nie została usunięta.$\n$\nInstalator może odłożyć poprzedni folder programu, zainstalować tę wersję do czystego folderu, a następnie usunąć stare pliki programu. Jeśli instalacja się nie powiedzie, poprzedni folder zostanie przywrócony.$\n$\nFolder: $ds1trOldDir$\n$\nUstawienia, historia, punkty przywracania i pliki gry nie znajdują się w tym folderze i nie są ruszane.$\n$\nZastąpić folder programu?"
      MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "$ds1trT2" IDYES ds1tr_agreed
        StrCpy $ds1trR "refused:declined"
        Call ds1trStop
      ds1tr_agreed:
    ${EndIf}
    Call ds1trSetAside
    ${If} $ds1trR != "set-aside"
      Call ds1trStop
    ${EndIf}
    DetailPrint "The previous program folder was set aside: $ds1trRollbackDir"
  FunctionEnd

  ; After the template has written the files, the registry entries and the shortcuts of an installation whose previous folder was set aside.
  Function ds1trFinish
    Call ds1trVerifyInstalled
    ${If} $ds1trR == ""
      Call ds1trCommit
      ${If} $ds1trR == "kept"
        !insertmacro ds1trSay $ds1trT2 "The new version is installed. The old program files could not be deleted and are kept in:$\n$ds1trRollbackDir$\nYou can delete that folder." "Nowa wersja jest zainstalowana. Starych plików programu nie udało się usunąć; są zachowane w:$\n$ds1trRollbackDir$\nMożesz usunąć ten folder."
        DetailPrint "The old program files are kept: $ds1trRollbackDir"
        MessageBox MB_OK|MB_ICONINFORMATION "$ds1trT2" /SD IDOK
      ${EndIf}
      Return
    ${EndIf}
    Call ds1trRollback
    ${If} $ds1trR == ""
      !insertmacro ds1trSay $ds1trT2 "The new version could not be installed completely. Its files were removed and the previous program folder and installation entries were put back.$\n$\nThe previous version is installed as it was before." "Nowej wersji nie udało się zainstalować w całości. Jej pliki zostały usunięte, a poprzedni folder programu i wpisy instalacyjne przywrócone.$\n$\nPoprzednia wersja jest zainstalowana tak jak wcześniej."
      DetailPrint "The installation was incomplete; the previous state was restored."
      MessageBox MB_OK|MB_ICONSTOP "$ds1trT2" /SD IDOK
      SetErrorLevel 2
      Quit
    ${EndIf}
    !insertmacro ds1trSay $ds1trT2 "The new version could not be installed completely, and the previous state could not be restored automatically ($ds1trR).$\n$\nThe files of the previous version are kept in:$\n$ds1trRollbackDir$\n$\nThe program folder may be incomplete:$\n$ds1trOldDir$\n$\nDo not use the application from that folder. Delete it and rename the kept folder back to its name, or delete both and run Setup again." "Nowej wersji nie udało się zainstalować w całości, a poprzedniego stanu nie udało się przywrócić automatycznie ($ds1trR).$\n$\nPliki poprzedniej wersji są zachowane w:$\n$ds1trRollbackDir$\n$\nFolder programu może być niekompletny:$\n$ds1trOldDir$\n$\nNie używaj aplikacji z tego folderu. Usuń go i przywróć zachowanemu folderowi jego nazwę albo usuń oba i uruchom instalator ponownie."
    DetailPrint "The installation was incomplete and the previous state could NOT be restored ($ds1trR). Kept: $ds1trRollbackDir"
    MessageBox MB_OK|MB_ICONSTOP "$ds1trT2" /SD IDOK
    SetErrorLevel 3
    Quit
  FunctionEnd
!endif
!endif
!macroend

; The template's result check for the removal of the previous version (its default: go on without a word when the uninstaller could not be started).
!macro customUnInstallCheck
  ${If} ${Errors}
    StrCpy $ds1trInstallMode $installMode
    Call ds1trOnUninstallerNotStarted
  ${ElseIf} $R0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0"
    DetailPrint `Uninstall was not successful. Uninstaller error code: $R0.`
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend

; The second pass of an installation for all users, over a per-user installation of the same person: not a case the clean reinstall covers, so it stops instead of going on.
!macro customUnInstallCheckCurrentUser
  ${If} ${Errors}
    StrCpy $ds1trInstallMode "all"
    Call ds1trOnUninstallerNotStarted
  ${ElseIf} $R0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0"
    DetailPrint `Uninstall was not successful. Uninstaller error code: $R0.`
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend

!macro customInstall
  ${If} $ds1trActive == "1"
    Call ds1trFinish
  ${EndIf}
!macroend
