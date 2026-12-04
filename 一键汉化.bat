@echo off
chcp 65001 >nul
title Google Antigravity 一键中文汉化工具
cd /d "%~dp0"

echo ================================================================
echo   Google Antigravity 纯源码安全汉化补丁 - 一键安装 / 刷新词库
echo   安全承诺：100%% 本地纯源码注入 · 零外部二进制 · 自动备份原版
echo ================================================================
echo.

where python >nul 2>nul
if %errorlevel% neq 0 (
    echo [错误] 未检测到 Python 环境，请确认已安装 Python 3 并加入 PATH。
    pause
    exit /b 1
)

python "%~dp0patcher.py" apply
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
