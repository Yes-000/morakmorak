; UnM Windows 설치 파일(NSIS) 스크립트.
; electron-builder의 nsis 타깃은 Linux에서 wine(32비트)이 필요해
; (설치본에서 제거 프로그램을 꺼내는 단계), makensis로 직접 만든다.
; 빌드: scripts/build-installer.sh 참고.
;
; 설치 위치는 사용자 폴더(%LOCALAPPDATA%\Programs\UnM)라 관리자 권한이
; 필요 없고, 앱 안 자동 업데이트(app.asar 교체)도 그대로 동작한다.
Unicode True
!include "MUI2.nsh"

!ifndef VERSION
  !define VERSION "0.14.22"
!endif
!define APPNAME "UnM"
!define PUBLISHER "UnM"

Name "${APPNAME}"
OutFile "..\dist\UnM Setup ${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\${APPNAME}"
InstallDirRegKey HKCU "Software\${APPNAME}" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "${APPNAME} ${VERSION}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "FileDescription" "UnM 설치 프로그램"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "${PUBLISHER}"

!define MUI_ICON "..\dist\.icon-ico\icon.ico"
!define MUI_UNICON "..\dist\.icon-ico\icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\UnM.exe"
!define MUI_FINISHPAGE_RUN_TEXT "UnM 실행하기"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"

Section "UnM" SecMain
  ; 실행 중이면 먼저 종료한다(파일 교체 충돌 방지). 실패해도 계속 진행.
  nsExec::ExecToLog 'taskkill /IM UnM.exe /F'
  Sleep 500

  SetOutPath "$INSTDIR"
  File /r "..\dist\win-unpacked\*.*"

  CreateShortcut "$DESKTOP\UnM.lnk" "$INSTDIR\UnM.exe"
  CreateDirectory "$SMPROGRAMS\UnM"
  CreateShortcut "$SMPROGRAMS\UnM\UnM.lnk" "$INSTDIR\UnM.exe"
  CreateShortcut "$SMPROGRAMS\UnM\UnM 제거.lnk" "$INSTDIR\Uninstall.exe"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\${APPNAME}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}" "DisplayIcon" "$INSTDIR\UnM.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::ExecToLog 'taskkill /IM UnM.exe /F'
  Sleep 500
  RMDir /r "$INSTDIR"
  Delete "$DESKTOP\UnM.lnk"
  RMDir /r "$SMPROGRAMS\UnM"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}"
  DeleteRegKey HKCU "Software\${APPNAME}"
  ; 사용자 데이터(%APPDATA%)는 지우지 않는다.
SectionEnd
