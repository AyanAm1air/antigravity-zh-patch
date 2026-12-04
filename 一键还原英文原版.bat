@echo off
chcp 65001 >nul
title Google Antigravity 一键还原英文原版
cd /d "%~dp0"

echo ================================================================
echo   Google Antigravity 一键无损还原官方英文原版
echo ================================================================
echo.

where python >nul 2>nul
if %errorlevel% neq 0 (
    echo [错误] 未检测到 Python 环境，请确认已安装 Python 3 并加入 PATH。
    pause
    exit /b 1
)

python "%~dp0patcher.py" restore
if %errorlevel% equ 0 (
    echo.
    set /p LAUNCH_NOW=是否现在立即启动 Google Antigravity？[Y/n]: 
    if /i "%LAUNCH_NOW%"=="" set LAUNCH_NOW=Y
    if /i "%LAUNCH_NOW%"=="Y" (
        if exist "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe" (
            start "" "%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe"
        )
    )
)

echo.
pause
