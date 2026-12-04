@echo off
chcp 65001 >nul
title Google Antigravity 补丁状态与安全诊断
cd /d "%~dp0"

python "%~dp0patcher.py" status
echo.
pause
