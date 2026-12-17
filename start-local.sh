#!/usr/bin/env sh
# Restoran POS — lokal server (Linux / macOS / mini-PC)
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Node.js 22+ o'rnating: https://nodejs.org"; exit 1; }
[ -d node_modules ] || npm install || exit 1
[ -f dist/index.html ] || npm run build || exit 1
[ -f local/dist/server.mjs ] || npm run local:build || exit 1
while true; do
  node --no-warnings local/dist/server.mjs
  echo "Server to'xtadi, 5 soniyadan keyin qayta ishga tushadi..."
  sleep 5
done
