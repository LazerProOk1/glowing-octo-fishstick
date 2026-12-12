#!/bin/bash
set -euo pipefail

cd -- "$(dirname -- "$0")/../.."
out=tools/playtest/out
port=${PT_PORT:-9333}

if [[ ! $port =~ ^[1-9][0-9]{0,4}$ ]] || (( port > 65535 )); then
  printf 'playtest: PT_PORT must be 1–65535\n' >&2
  exit 1
fi
if (( $# > 1 )) || [[ ${1:-all} != all ]]; then
  printf 'Usage: %s [all]\n' "$0" >&2
  exit 1
fi

stop_owned() {
  local file=$1 pattern=$2 group=${3:-} pid
  [[ -f $file ]] || return 0
  pid=$(cat "$file")
  if [[ $pid =~ ^[1-9][0-9]*$ && $(ps -p "$pid" -o command=) == $pattern ]]; then
    kill -TERM -- "$group$pid" 2>/dev/null || ! kill -0 "$pid" 2>/dev/null
  fi
  rm -f -- "$file"
}

stop_owned "$out/chrome-$port.pid" "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome *--remote-debugging-port=$port *--user-data-dir=$PWD/$out/chrome-$port-profile.*"
if [[ ${1:-} == all ]]; then
  stop_owned "$out/vite.pid" '*npm exec vite*' -
fi
