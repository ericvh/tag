#!/bin/sh
# Every headless check of the native game that needs nothing but Godot and Node, a few at a time:
#   sh test/native.sh /path/to/godot
# Fails if a check fails or if any script error is printed along the way. (Rooms and figures have checks of
# their own that need more: test/rooms-native.mjs, test/figures-parity.mjs and test/people-parity.mjs.)
G=${1:?give the path to the Godot binary}; cd "$(dirname "$0")/.." || exit 2
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
check() {   # name, then the command. Its output is kept, and shown if something is wrong with it.
  n=$1; shift; t0=$(date +%s)
  timeout 240 "$@" > "$T/$n.txt" 2>&1; code=$?
  if [ $code -ne 0 ] || grep -qE 'SCRIPT ERROR|Parse Error|Failed to load script' "$T/$n.txt"; then echo "FAILED  $n (exit $code)"; tail -40 "$T/$n.txt"; : > "$T/$n.failed"
  else echo "passed  $n  $(( $(date +%s) - t0 )) s"; fi
}
G=$(command -v "$G") || { echo "no Godot at $1"; exit 2; }
timeout 300 "$G" --headless --xr-mode off --path native --import > "$T/import.txt" 2>&1 || { cat "$T/import.txt"; exit 1; }

check smoke     "$G" --headless --xr-mode off --path native --script tests/smoke.gd &
check figures   "$G" --headless --xr-mode off --path native --script tests/figure_check.gd &
check autoplay  "$G" --headless --xr-mode off --path native -- --autoplay --secs=8 &
wait
check menu      "$G" --headless --xr-mode off --path native --script tests/menu_check.gd -- --check --panel &
check solo      "$G" --headless --xr-mode off --path native --script tests/solo_check.gd -- --check &
check controls  "$G" --headless --xr-mode off --path native --script tests/xr_check.gd -- --check --panel &
check editors   "$G" --headless --xr-mode off --path native --script tests/make_check.gd -- --autoplay --lobby --panel --secs=999 &
wait
check fields    node test/fields-parity.mjs "$G" &
check cast      node test/cast-parity.mjs "$G" &
wait
check people    "$G" --headless --xr-mode off --path native --script tests/people_check.gd &
check people-data node tools/people/to-native.mjs --check &
wait
for i in 0 15 30; do check rules-$i sh test/parity.sh "$G" 15 $i & done
wait
[ -f "$T/autoplay.failed" ] || grep -q '^autoplay: mode play' "$T/autoplay.txt" || { echo "FAILED  autoplay: no game was under way at the end"; : > "$T/autoplay.failed"; }
[ -f "$T/autoplay.failed" ] || grep -q '^autoplay: .* people [1-9]' "$T/autoplay.txt" || { echo "FAILED  autoplay: nobody in the game was a realistic person"; : > "$T/autoplay.failed"; }
set -- "$T"/*.failed; [ ! -e "$1" ]
