#!/usr/bin/env bash
# СВЯЗЬ — запуск чата. Работает в Termux, на Linux и macOS.
#   ./chat/start.sh          порт 8081
#   PORT=3000 ./chat/start.sh
#   ./chat/start.sh --share  ещё и публичная https-ссылка через cloudflared (если установлен)

set -u

PORT="${PORT:-8081}"
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR" || exit 1

# --- зависимости ---
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js не найден."
  if [ -d /data/data/com.termux ]; then
    echo "Termux:  pkg install nodejs-lts"
  else
    echo "Установите Node.js 18+ с https://nodejs.org"
  fi
  exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "Нужен Node.js 18 или новее, сейчас: $(node -v)"
  [ -d /data/data/com.termux ] && echo "Termux:  pkg install nodejs-lts"
  exit 1
fi

# --- терминал должен быть занят сервером, поэтому предупреждаем заранее ---
echo "СВЯЗЬ · Node $(node -v) · порт $PORT"
if [ -d /data/data/com.termux ]; then
  echo "Совет для Termux: включите 'acquire wakelock', иначе Android усыпит сессию."
fi

# --- необязательный публичный туннель ---
SHARE=0
for a in "$@"; do [ "$a" = "--share" ] && SHARE=1; done

if [ "$SHARE" = "1" ]; then
  if command -v cloudflared >/dev/null 2>&1; then
    cloudflared tunnel --url "http://127.0.0.1:$PORT" --no-autoupdate 2>&1 \
      | grep --line-buffered -oE 'https://[a-z0-9-]+\.trycloudflare\.com' \
      | while read -r link; do
          echo ""
          echo "  ПУБЛИЧНАЯ ССЫЛКА: $link/"
          echo "  приглашение:      $link/?room=КОД"
          echo ""
        done &
    TUNNEL_PID=$!
    trap 'kill $TUNNEL_PID 2>/dev/null' EXIT INT TERM
  else
    echo "cloudflared не установлен — запускаю без туннеля."
    if [ -d /data/data/com.termux ]; then
      echo "Termux:  pkg install cloudflared   (затем снова с --share)"
    fi
  fi
fi

PORT="$PORT" exec node "$DIR/server.js"
