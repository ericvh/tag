#!/bin/sh
# Plays the same computer-players-only games in the web engine (Node) and the native one (Godot,
# headless) and compares their traces line for line.   sh test/parity.sh /path/to/godot [games]
G=${1:?give the path to the Godot binary}; N=${2:-20}; same=0; differ=0
i=0
while [ $i -lt $N ]; do
  fi=$(( (i * 7) % 45 )); seed=$(( 11 + i * 131 )); players=$(( 5 + (i * 3) % 10 ))
  ps=$(( i % 3 == 0 ? 0 : 1000 + i ))    # two games in three have a player in them, pressing things at random
  node test/trace.mjs $fi $seed $players 12000 $ps > /tmp/vt-tj.txt
  (cd native && "$G" --headless --xr-mode off --path . --script tests/trace.gd -- $fi $seed $players 12000 $ps 2>/dev/null | grep -E "^(nodes |end |[0-9]+ )" > /tmp/vt-tg.txt)
  if cmp -s /tmp/vt-tj.txt /tmp/vt-tg.txt; then same=$((same+1)); else differ=$((differ+1)); echo "DIFFERS field $fi seed $seed players $players player-seed $ps: first at $(diff /tmp/vt-tj.txt /tmp/vt-tg.txt | sed -n 2p | cut -c1-80)   [$(tail -1 /tmp/vt-tj.txt) / $(tail -1 /tmp/vt-tg.txt)]"; fi
  i=$((i+1))
done
echo "$same the same, $differ differ"
[ $differ -eq 0 ]
