#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1

echo "=================================================="
echo "   珊瑚湾 3D · Coral Cove 多人海滨互动空间"
echo "=================================================="
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[提示] 当前电脑未检测到 Node.js，将自动为你打开免安装单文件版！"
  echo "如需开启局域网多设备联机，可前往 https://nodejs.org 安装 Node.js。"
  if command -v open >/dev/null 2>&1; then
    open "珊瑚湾3D_双击直接玩.html"
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "珊瑚湾3D_双击直接玩.html"
  fi
  exit 0
fi

if [ ! -d "node_modules/three" ] || [ ! -d "node_modules/ws" ]; then
  echo "[1/2] 首次运行，正在安装依赖 (three, ws)..."
  npm install --no-audit --no-fund || {
    echo "[警告] 依赖安装失败，将打开免安装单文件版..."
    command -v open >/dev/null 2>&1 && open "珊瑚湾3D_双击直接玩.html"
    command -v xdg-open >/dev/null 2>&1 && xdg-open "珊瑚湾3D_双击直接玩.html"
    exit 1
  }
fi

echo "[2/2] 正在启动本地多人服务器..."
(sleep 2 && (open "http://localhost:3000" 2>/dev/null || xdg-open "http://localhost:3000" 2>/dev/null || true)) &
node server.js
