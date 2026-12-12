@echo off
chcp 65001 >nul
title Coral Cove 3D - 海滨多人服务器
cd /d "%~dp0"

echo ==================================================
echo    珊瑚湾 3D · Coral Cove 多人海滨互动空间
echo ==================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [提示] 当前电脑未检测到 Node.js，将自动为你打开免安装单文件版！
    echo 如需开启局域网多设备联机服务器，可前往 https://nodejs.org 下载 LTS 版本。
    echo.
    start "" "珊瑚湾3D_双击直接玩.html"
    pause
    exit /b 0
)

if not exist "node_modules\three" (
    echo [1/2] 首次运行，正在安装依赖 (three, ws)...
    call npm install --no-audit --no-fund
    if %errorlevel% neq 0 (
        echo [警告] 依赖安装失败，正在为你打开免安装单文件版...
        start "" "珊瑚湾3D_双击直接玩.html"
        pause
        exit /b 1
    )
)

echo [2/2] 正在启动本地多人服务器并打开浏览器...
start "" cmd /c "timeout /t 2 >nul && start http://localhost:3000"
node server.js
pause
