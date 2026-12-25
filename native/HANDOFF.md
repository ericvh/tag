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
| `world/figure.gd` | Builds and poses the players. The simple shapes come from the web game as data. |
| `world/figure_parts.gd` | Works out the body for any look: `makeAgent` from `../site/world.js`, number for number. Change one, change both. |
| `make/field_kit.gd` | Making fields: writing share codes, placing pieces, the designer's checks, the random generator. A port of the rest of `../site/fields.js`. |
| `cast/` | `cast_kit.gd`: looks, lines and cast codes, cleaned as in `../site/cast.js`. `cast_store.gd`: who is kept on the device, in `user://cast.json` and `user://clips/`. `recorder.gd`: the microphone. |
| `ui/fields_page.gd`, `ui/field_map.gd` | The field designer. |
| `ui/cast_page.gd` | The cast editor. |
| `ui/keys.gd` | The on-screen keyboard: `Keys.attach(edit, menu.root)`. |
| `main.gd`, `main.tscn` | Lobby, controls (headset and keyboard), the game loop, events, sound, speech, words on screen. Everything is built in code; the scene file is one node. |
| `data/fields.json` | The five preset fields and 40 random ones, as share codes. Written by `node test/export-native.mjs`. |
| `data/cast.json` | Team Fiasco (looks, descriptions, lines), the stock lines, the strangers' looks. Same script. |
| `data/figures.json`, `data/emblems.json` | The shapes, the shirt emblems, and the figures of the 12 cast and 14 strangers (now only a reference; the game builds its own). Written by `node test/export-figures.mjs` (needs a browser through Playwright). |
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
- **Fields, casts and figures match the web game.** `node test/fields-parity.mjs $GODOT` (codes, the
  designer's checks, 300 random fields), `node test/cast-parity.mjs $GODOT` (121 casts through cast
  codes both ways) and `node test/figures-parity.mjs $GODOT` (511 figures part by part; needs a
  browser). Last result: all the same.
- **The designer and the cast editor work** with a simulated laser: `$GODOT --headless --xr-mode off
  --path native --script tests/make_check.gd -- --autoplay --lobby --panel --secs=999`.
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

## Rooms and voice

`net/nats.gd` is a small NATS client over a WebSocket, `net/room.gd` is a port of `../site/net.js`
(same messages, so browsers and headsets share a room), `net/voice.gd` is the voice, and
`net/rooms.gd` ties them to the game and brings the "Play together" page of the menu.

- **Voice.** Godot's WebRTC (github.com/godotengine/webrtc-native, fetched by
  `sh native/tools/get-webrtc.sh`) carries data channels only, no audio tracks. So the app sends
  sound over a data channel, as 16 kHz mu-law, and `site/voice.js` answers in kind when the other
  end is the app. Browsers still use ordinary audio tracks with each other. **The published web
  page has to be the version with that change before a browser and a headset can hear each other;**
  rooms themselves work with the older page. Without the extension the app runs and only voice is missing.
- **Checking it.** `GODOT=... NATS=/path/to/nats-server node test/rooms-native.mjs` starts a relay on
  this machine and plays two rooms at once: a native host with a browser and another native player,
  and a browser host with a native guest. Joining, dealing, walking, tagging, weapons, the bat, the
  end, dealing again, leaving, and sound both ways (a made-up tone in place of the microphone).
- **From a desk:** `-- --host=CODE` or `-- --join=CODE`, with `--relay=wss://...` and `--name=...`.
  M mutes in a game.
- **Not checked, because it needs headsets:** the real microphone and the headset's permission question,
  whether a headset's own speakers come back through its microphone as an echo (the app does nothing
  about echo itself), voice between two different networks (only a public STUN server is set; some
  networks need a TURN server), the public relay, and what a room costs in frame rate.

## Getting it onto a Quest

The workflow `.github/workflows/quest.yml` builds an APK for every pull request and every push to
main that touches `native/`, and by hand. [INSTALL.md](INSTALL.md) says where to find it and how to
put it on a headset. The export preset is `export_presets.cfg` ("Meta Quest": Gradle, OpenXR,
arm64-v8a, the Meta features of the OpenXR Vendors plugin, internet and microphone).

To build one here you need Godot 4.8 with its export templates, JDK 17, and the Android SDK with
platform 36, build-tools 36.1.0 and NDK 29.0.14206865, with Editor Settings > Export > Android
pointed at the JDK and the SDK. Then, from the repository root:

    sh native/tools/get-addons.sh          # the vendors plugin, at the version Godot 4.8 names; not committed
    mkdir -p native/build
    godot --headless --path native --import
    godot --headless --path native --install-android-build-template --export-debug "Meta Quest" build/VampireTag.apk
    adb install -r native/build/VampireTag.apk

The workflow uses `--export-release` signed with a debug key instead, because the rules run faster in
the release template. No signing key or password is in the repository.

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

- In the cast editor: no picture of your own on a shirt (one that arrives in a cast code is shown), no
  cast files, so recordings stay on the device they were made on, and nothing to have Claude write lines.
- The picture is plainer than the web game's: no tree line, no drifting lava, railings on
  ramps are level, and there is no dealt-card screen (the card is told in words).
- Words on screen are plain text: a line in front of you for big moments, the rest on the
  left wrist. No breath bar, only a percentage.
- Sound is a howl and a few synthesized cues. No dread or panic beds under the voices.

## Sensible next steps

1. Get it running on the headset and fix what steps 1 to 5 above turn up.
2. Make the hands look like hands, and put weapons in them properly.
3. A wrist or laser menu, so the lobby is not sticks and buttons.
4. Then, in whatever order matters: the dealt card, sound beds.
