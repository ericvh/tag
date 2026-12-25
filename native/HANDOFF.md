# Vampire Tag, native: where it stands and how to carry on

This folder is a Godot 4 project (made and checked with **Godot 4.8 stable**) that turns the web
game in `../site/` into a native app for **Meta Quest** (Pro, 3, 3S) through OpenXR. It also runs
at a desk with a keyboard and mouse, which is how most of it was checked.

It was written in a cloud session that had Godot but no headset, no Android SDK and no sound.
So: the rules are proven, the picture has been looked at, and **nothing here has ever run on a
headset or been built into an APK.** The first job on a real computer is to do that and fix
what it shows up.

## What is here

| File | What it is |
| --- | --- |
| `sim/sim.gd` | The game itself: field geometry, physics, the rules, the computer players. A line-for-line port of `../site/sim.js`, same order, same names. |
| `world/field_view.gd` | Draws the playground from the same compiled field the rules use. Written fresh (boxes and pyramids in two MultiMeshes), so it is simpler than the web game's but agrees with the collisions. |
| `world/figure.gd` | Builds and poses the players. The figures are not re-coded here: the web game writes them out as data and this reassembles them, so they are the same figures. |
| `main.gd`, `main.tscn` | Lobby, controls (headset and keyboard), the game loop, events, sound, speech, words on screen. Everything is built in code; the scene file is one node. |
| `data/fields.json` | The five preset fields and 40 random ones, as share codes. Written by `node test/export-native.mjs`. |
| `data/cast.json` | Team Fiasco (looks, descriptions, lines), the stock lines, the strangers' looks. Same script. |
| `data/figures.json` | The shapes and the figures: 12 cast, 14 strangers. Written by `node test/export-figures.mjs` (needs a browser through Playwright). |
| `tests/` | Headless checks: `trace.gd` (for the comparison below), `smoke.gd`, `figure_check.gd`. |
| `openxr_action_map.tres` | Godot's default OpenXR action map, unedited. |

`../site/` stays the source of truth for fields, cast and figures. After changing any of them
there, run the two export scripts from the repository root and commit the data.

## What has been checked, and how to check it again

Run these from the repository root. `GODOT` is the path to the Godot 4.8 binary.

- **The rules match the web game exactly.** `sh test/parity.sh $GODOT 45` plays 45 whole games
  (one on every field, 5 to 14 players, 30 of them with a player pressing things at random) in
  the web engine under Node and in `sim.gd` under headless Godot, and compares their traces
  line by line. Last result: 45 the same, 0 differ. If you change `sim.gd` or `site/sim.js`,
  change both and run this.
- **It starts and plays.** `$GODOT --headless --xr-mode off --path native -- --autoplay --secs=8`
  starts a game, walks about and quits, printing one `autoplay:` line. No script errors.
- **It draws.** With software graphics (`xvfb-run $GODOT --rendering-driver opengl3 --path native
  -- --autoplay --lineup --secs=3 --shot=/tmp/lineup.png`) the whole cast stands in a row and
  looks like the web game's: the censor bar, the shield, the checkered and glitter trousers,
  the hat, the bear, the bunny. `--lobby` and plain `--autoplay` (first person, in a game) were
  looked at the same way. Other `--autoplay` switches: `--field=N --players=N --me=N --card=human|vampire`.
- **Speed.** One rules step takes about 0.36 ms on a server core in GDScript. Expect several
  times that on a Quest. It should still fit, but measure it there.

**Not checked at all:** anything in a headset (tracking, controllers, the climbing, comfort,
frame rate), sound and speech (there was no audio device), the Android export.

## Getting it onto a Quest

These are the usual steps; check each against the current Godot documentation for 4.8
("Deploying to Android", and the XR section on Meta Quest), because the details move.

1. Install Godot 4.8 (standard build). Open `native/` once so it imports.
2. Android tools: a JDK (17), the Android SDK with platform-tools, a build-tools and platform
   version Godot asks for, and the NDK and CMake versions it names. Point Editor Settings >
   Export > Android at the SDK and JDK. Godot can make the debug keystore.
3. Editor > Manage Export Templates: download the templates for this Godot version. Then
   Project > Install Android Build Template.
4. Add the **Godot OpenXR Vendors** plugin that matches this Godot version (Asset Library, or
   github.com/GodotVR/godot_openxr_vendors releases) so it lands in `native/addons/`, and
   enable it. `native/.gitignore` does not exclude `addons/`; decide whether to commit it.
5. Project > Export > Add > Android. Turn on Use Gradle Build, set XR Mode to OpenXR, enable
   the Meta features of the vendors plugin, keep arm64-v8a only, give it a package name, and
   set the minimum SDK the plugin asks for. No export preset is committed, because one could
   not be tested here.
6. Headset: developer mode on, USB debugging allowed, `adb devices` shows it. Export, then
   `adb install -r <the apk>`, or use the editor's one-click deploy.

Quicker for trying things: with a PC OpenXR runtime (Quest Link or SteamVR) running, pressing
Play in the editor puts the game in the headset with no export at all. On a Mac that route is
not available, so it is export and install each time.

The renderer is set to Compatibility (OpenGL), which is the safe choice on Quest and is what
was looked at here.

## Controls

**Headset.** Left stick moves; push it less than half way and you sneak; click it to run.
Right stick left and right turns in 30 degree steps; down and up on it ducks and rises, for
playing seated (really crouching and lying down works too: posture is read from head height).
Either trigger uses what is in that hand (stab, wave the cross, or reach out as a vampire).
Touching counts as well: a held stake's point, and a vampire's hands. Grip takes hold: of a
weapon within reach, or of anything solid, and then you climb by pulling. A jumps (and climbs
a ledge in front of you). B and Y say "ready" before the call; after it they drop what that
hand holds, or with the hand empty, Y calls a count and B invokes the cross (mesmerize, for a
vampire). X is the shield (snatch, for a vampire). Click the right stick to go as a bat. The
menu button leaves the game. In the lobby the sticks choose and A starts; the words on screen
say which.

**Keyboard.** W A S D, mouse to look, Space jump, Shift run, X duck, Z sneak, E pick up or
drop, F or click to use, V invoke, R ready, Q shield, C count, 1 bat, 2 snatch, 3 mesmerize,
Esc leave. Lobby: arrows, T, M, N, K, H, Enter.

## What to try first on the headset, in order

1. Does it start in the headset and show the lobby text in front of you? (OpenXR start-up is
   in `_build_rig` in `main.gd`.)
2. Start a game. Are you standing on the deck at the right height, facing the way the figure
   would, with hands where your hands are? (`start_game`, and the end of `_process`.)
3. Walk with the stick; walk in the room; snap turn. Does the world stay put and the
   collision hold? (`_input_xr`: `rdx`/`rdz` and `_snap`.)
4. Crouch and lie down for the catacombs; then the same with the right stick.
5. Grip a rail or a ledge and pull. This is the part most likely to need work: the grip test
   is `Sim.handTouch`, the pull goes in as `inp.pull`, letting go as `inp.fling`.
6. Pick up a weapon with the grip, stab with a trigger and by touch, drop with B or Y.
7. Play a whole game against the computer. Check that the words can be read, that the howl,
   the call and the lines are heard (speech uses the device's text-to-speech, if it has a
   voice), and what the frame rate does with 14 players.

## What the native game does not have yet

- Rooms: no multiplayer and no voice chat. The web game's `net.js` and `voice.js` are not
  ported, and `stepPlayer` in `sim.gd` leaves out the branch where a guest reports its own
  position.
- No field designer and no way to type a field code in. Fields come from `data/fields.json`.
- No cast editor, no recordings, no line-writing. Team Fiasco is built in; you can play as any
  of them or as a stranger. New looks need the web game and `test/export-figures.mjs`.
- Figures for strangers exist for numbers 1 to 14, which is every number a game deals.
- The picture is plainer than the web game's: no tree line, no drifting lava, railings on
  ramps are level, and there is no dealt-card screen (the card is told in words).
- Words on screen are plain text: a line in front of you for big moments, the rest on the
  left wrist. No breath bar, only a percentage.
- Sound is a howl and a few synthesized cues. No dread or panic beds under the voices.

## Sensible next steps

1. Get it running on the headset and fix what steps 1 to 5 above turn up.
2. Make the hands look like hands, and put weapons in them properly.
3. A wrist or laser menu, so the lobby is not sticks and buttons.
4. Then, in whatever order matters: rooms, the dealt card, sound beds, a field code entry.
