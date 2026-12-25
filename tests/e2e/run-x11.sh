#!/usr/bin/env bash
# Runs a command on a private X11 desktop with a window manager and a compositor.
# Needs xvfb, openbox, picom, xdotool and x11-utils.
set -euo pipefail

if [[ -z "${PUP_E2E_DISPLAY:-}" ]]; then
  export PUP_E2E_DISPLAY=1
  exec xvfb-run --auto-servernum --server-args='-screen 0 1600x900x24' "$0" "$@"
fi

openbox &
picom --backend xrender --no-vsync &>/dev/null &
trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
until xprop -root _NET_SUPPORTING_WM_CHECK 2>/dev/null | grep -q 'window id'; do sleep 0.1; done
"$@"
