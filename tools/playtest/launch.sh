#!/bin/bash
set -euo pipefail

cd -- "$(dirname -- "$0")/../.."
out=tools/playtest/out
port=${PT_PORT:-9333}
url=${PT_URL:-http://127.0.0.1:5173/}
chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

fail() { printf 'playtest: %s\n' "$*" >&2; exit 1; }
[[ $port =~ ^[1-9][0-9]{0,4}$ ]] && (( port <= 65535 )) || fail 'PT_PORT must be 1–65535'
[[ -x $chrome ]] || fail "Chrome not found at $chrome"
mkdir -p "$out"

cdp="http://127.0.0.1:$port/json"
chrome_pidfile="$out/chrome-$port.pid"
chrome_log="$out/chrome-$port.log"
answers() { curl --noproxy '*' --silent --max-time 1 --output /dev/null "$@"; }
wait_for() {
  local deadline=$((SECONDS + 60))
  until answers "$@"; do
    (( SECONDS < deadline )) || return 1
    sleep 0.25
  done
}

if answers --fail "$cdp"; then
  pid=$(cat "$chrome_pidfile" 2>/dev/null || true)
  [[ $pid =~ ^[1-9][0-9]*$ ]] &&
    [[ $(ps -p "$pid" -o command=) == "$chrome "*"--remote-debugging-port=$port "*"--user-data-dir=$PWD/$out/"* ]] ||
    fail "CDP port $port already belongs to another browser"
  printf 'ready port=%s\n' "$port"
  exit 0
fi

vite_started=0
if ! answers "$url"; then
  # Put npm and its children in a separate process group so stop.sh can stop all of them.
  set -m
  nohup npx vite --port 5173 --strictPort --host 127.0.0.1 </dev/null >"$out/vite.log" 2>&1 &
  printf '%s\n' "$!" >"$out/vite.pid"
  set +m
  vite_started=1
  if ! wait_for "$url"; then
    tools/playtest/stop.sh all
    fail "Timed out waiting for $url; see $out/vite.log"
  fi
fi

profile=$(mktemp -d "$PWD/$out/chrome-$port-profile.XXXXXXXX")
nohup "$chrome" --headless=new "--remote-debugging-port=$port" \
  "--user-data-dir=$profile" --window-size=1600,900 --no-first-run \
  --no-default-browser-check --enable-unsafe-swiftshader --use-gl=angle \
  --force-device-scale-factor=1 "$url" </dev/null >"$chrome_log" 2>&1 &
printf '%s\n' "$!" >"$chrome_pidfile"

if ! wait_for --fail "$cdp"; then
  if (( vite_started )); then tools/playtest/stop.sh all; else tools/playtest/stop.sh; fi
  fail "Timed out waiting for Chrome on port $port; see $chrome_log"
fi

printf 'ready port=%s\n' "$port"
