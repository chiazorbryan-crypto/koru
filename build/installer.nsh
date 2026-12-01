; Uninstalling Koru (not updating it) also puts the taskbar back to normal and stops the taskbar helper.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    IfFileExists "$APPDATA\Koru\taskbar\koru-taskbar.exe" 0 +2
      ExecWait '"$APPDATA\Koru\taskbar\koru-taskbar.exe" disable'
  ${endIf}
!macroend

; Closing Koru before installing over it. electron-builder's own way closes everything whose path STARTS with Koru's folder
; ("...\Programs\Koru"), and "...\Programs\Koru Studio" starts with it too, so every Koru update also closed Koru Studio.
; Here the folder has to end there (the \). The rest is like theirs: wait, ask it to close, then force it.
; (Not from inside: the installer's own process is left alone.)
!macro KORU_FIND _RETURN
  nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "if (@(Get-CimInstance Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR\', 'CurrentCultureIgnoreCase') -and $$_.Name -ne '$EXEFILE'}).Count -gt 0) { exit 0 } else { exit 1 }"`
  Pop ${_RETURN}
!macroend
!macro KORU_CLOSE _HOW
  nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "Get-CimInstance Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR\', 'CurrentCultureIgnoreCase') -and $$_.Name -ne '$EXEFILE'} | % { Stop-Process -Id $$_.ProcessId ${_HOW} -ErrorAction SilentlyContinue }"`
  Pop $R2
!macroend
!macro customCheckAppRunning
  ${if} ${isUpdated}
    Sleep 1300   ; it's closing by itself
  ${endIf}
  !insertmacro KORU_FIND $R0
  ${if} $R0 == 0
    ${ifNot} ${isUpdated}
      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK +2
      Quit
    ${endIf}
    DetailPrint "$(appClosing)"
    !insertmacro KORU_CLOSE ""
    StrCpy $R1 0
    ${do}
      Sleep 900
      !insertmacro KORU_FIND $R0
      ${if} $R0 != 0
        ${exitdo}
      ${endIf}
      !insertmacro KORU_CLOSE "-Force"
      IntOp $R1 $R1 + 1
      ${if} $R1 > 6
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY +2
        Quit
        StrCpy $R1 0
      ${endIf}
    ${loop}
  ${endIf}
!macroend
