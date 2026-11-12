#!/bin/sh
# Opens the Hearts Test Bench, starting a local server for this repo first if one isn't already running.
# Usage: tools/hearts-test/run.sh
# Uses its own port, so it never lands on another project's server (Rook's bench uses 8765).

cd "$(dirname "$0")/../.." || exit 1
PORT=8766
URL="http://localhost:$PORT/tools/hearts-test/"

if [ "$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT/games/hearts.html")" != "200" ]; then
  python3 -m http.server "$PORT" >/dev/null 2>&1 &
  echo "Started the local server on port $PORT (stop it with: kill $!)"
  sleep 1
fi

echo "Opening $URL"
echo "Single player: http://localhost:$PORT/games/hearts-practice.local.html"
open -a "Google Chrome" "$URL" 2>/dev/null || open "$URL"
