#!/bin/sh
# Plays the same computer-players-only games in the web engine (Node) and the native one (Godot,
# headless) and compares their traces line for line.   sh test/parity.sh /path/to/godot [games] [first]
# To use several cores, run it several times at once with different ranges: 15 0, 15 15, 15 30.
G=${1:?give the path to the Godot binary}; N=${2:-20}; i=${3:-0}; end=$(( i + N )); same=0; differ=0; T=$(mktemp -d)
while [ $i -lt $end ]; do
  fi=$(( (i * 7) % 45 )); seed=$(( 11 + i * 131 )); players=$(( 5 + (i * 3) % 10 ))
  ps=$(( i % 3 == 0 ? 0 : 1000 + i ))    # two games in three have a player in them, pressing things at random
  gs=$(( i % 5 == 4 ? 500 + i : 0 ))     # and one in five has a guest in the second seat, as in a room
  node test/trace.mjs $fi $seed $players 12000 $ps $gs > $T/tj.txt
  (cd native && "$G" --headless --xr-mode off --path . --script tests/trace.gd -- $fi $seed $players 12000 $ps $gs 2>/dev/null | grep -E "^(nodes |end |[0-9]+ )" > $T/tg.txt)
  if cmp -s $T/tj.txt $T/tg.txt; then same=$((same+1)); else differ=$((differ+1)); echo "DIFFERS field $fi seed $seed players $players player-seed $ps guest-seed $gs: first at $(diff $T/tj.txt $T/tg.txt | sed -n 2p | cut -c1-80)   [$(tail -1 $T/tj.txt) / $(tail -1 $T/tg.txt)]"; fi
  i=$((i+1))
done
rm -r "$T"
echo "$same the same, $differ differ"
[ $differ -eq 0 ]
