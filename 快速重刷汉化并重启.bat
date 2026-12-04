@echo off
chcp 65001 >nul
title Google Antigravity 版本更新后一键重刷汉化并重启
cd /d "%~dp0"

echo ================================================================
echo   Google Antigravity 版本升级后 · 全自动重刷汉化并重启客户端
echo ================================================================
echo.

where python >nul 2>nul
if %errorlevel% neq 0 (
    echo [错误] 未检测到 Python 环境，请确认已安装 Python 3 并加入 PATH。
    pause
    exit /b 1
)

python "%~dp0patcher.py" apply --yes
if %errorlevel% equ 0 (
    echo.
    echo [启动] 正在为您重新打开汉化后的 Google Antigravity...
    if exist "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" (
        start "" "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe"
    )
    timeout /t 2 >nul
    exit /b 0
)

echo.
pause
