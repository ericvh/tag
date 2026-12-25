# Porting notes (working file)

Godot 4.8 project for Meta Quest in `native/`. The web game in `site/` is the reference.
Godot binary for checks in this session: /home/claude/godotdl/Godot_v4.8-stable_linux.x86_64 (--headless).

Plan, in order:
1. `native/sim/sim.gd`   — port of site/sim.js (rules, physics, bots). Port in file order; marker below says how far.
2. `native/sim/fields.gd` — port of site/fields.js (presets, VT2 codes, random fields).
3. Parity check: `test/trace.mjs` (JS) vs `native/tests/trace.gd` on the same seeds.
4. `native/world/*.gd` — field meshes, figures (port of makeAgent parts lists), poses.
5. `native/main.gd` — XR rig, controls, HUD, sound; keyboard fallback.
6. HANDOFF.md, commit, push.

Progress marker: sim.gd complete and proven: test/parity.sh shows identical traces to the web engine (36 of 36 games, with and without a random-input player). DONE: steps 1-3. Next: step 4 world (native/world/field_view.gd written fresh from the compiled field; figure.gd as a port of makeAgent in site/world.js), then step 5 main.gd.
Note: packed arrays inside Dictionaries are copied on read into a typed local, so write through g.vis / F.x directly or assign back (see perceive).
