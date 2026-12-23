@echo off
chcp 65001 >nul
setlocal
title AttachmentReorder 설치

echo.
echo   ====================================================
echo     AttachmentReorder  (BetterDiscord 플러그인) 설치
echo   ====================================================
echo.

if not exist "%APPDATA%\BetterDiscord" (
  echo   [!] BetterDiscord 가 설치되어 있지 않아요.
  echo       먼저 https://betterdiscord.app 에서 BetterDiscord 를 설치한 뒤
  echo       이 파일을 다시 실행해 주세요.
  echo.
  pause
  exit /b 1
)

echo   플러그인을 내려받는 중...  (잠깐만요)
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12;" ^
  "$ProgressPreference='SilentlyContinue';" ^
  "$u='https://raw.githubusercontent.com/NampleS/AttachmentReorder/main/AttachmentReorder.plugin.js';" ^
  "$p=Join-Path $env:APPDATA 'BetterDiscord\plugins';" ^
  "$t=Join-Path $env:TEMP 'AttachmentReorder.download.js';" ^
  "try { New-Item -ItemType Directory -Force $p | Out-Null;" ^
  "  Invoke-WebRequest -Uri $u -OutFile $t -UseBasicParsing -ErrorAction Stop;" ^
  "  if ((Get-Item $t).Length -lt 5000) { throw '받은 파일이 너무 작아요.' };" ^
  "  $d=Join-Path $p 'AttachmentReorder.plugin.js';" ^
  "  Copy-Item $t $d -Force -ErrorAction Stop; Remove-Item $t -ErrorAction SilentlyContinue;" ^
  "  Write-Host ('  설치 완료: ' + $d) -ForegroundColor Green }" ^
  "catch { Write-Host ('  [실패] ' + $_.Exception.Message) -ForegroundColor Red; exit 1 }"

if errorlevel 1 (
  echo.
  echo   설치에 실패했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.
  echo.
  pause
  exit /b 1
)

echo.
echo   ----------------------------------------------------
echo   다 됐어요!  이제 디스코드에서:
echo     설정 → 플러그인(Plugins) 에서 AttachmentReorder 를 켜세요.
echo.
echo   앞으로 새 버전이 나오면 플러그인이 알아서 업데이트돼요.
echo   ----------------------------------------------------
echo.
pause
exit /b 0
