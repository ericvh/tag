# Vampire Tag, native: where it stands and how to carry on

This folder is a Godot 4 project (made and checked with **Godot 4.8 stable**) that turns the web
game in `../site/` into a native app for **Meta Quest** (Pro, 3, 3S) and **Steam Frame**
through OpenXR. It also runs at a desk with a keyboard and mouse, which is how most of it was checked.

It was written in cloud sessions that had Godot but no headset and no sound. The rules are proven,
the picture has been looked at, and GitHub builds an APK of it for each, but **nothing here has ever run on
a headset.** The first job is to install one (see [INSTALL.md](INSTALL.md)) and fix what it shows up.

## What is here

| File | What it is |
| --- | --- |
| `sim/sim.gd` | The game itself: field geometry, physics, the rules, the computer players. A line-for-line port of `../site/sim.js`, same order, same names. |
| `world/field_view.gd` | Draws the playground from the same compiled field the rules use. A port of `buildField` in `../site/world.js`, drawn as a handful of MultiMeshes. |
| `world/figure.gd` | Builds and poses the players. The simple shapes come from the web game as data. |
| `world/figure_parts.gd` | Works out the body for any look: `makeAgent` from `../site/world.js`, number for number. Change one, change both. |
| `people/` | The realistic people (the Game page's "How people look"). `human_kit.gd` turns a look into a person as `../site/people.js` does; `person_build.gd` builds body, hair and clothes; `person.gd` is the figure in the world, which follows the simple figure's pose; `people.gd` builds them one at a time on a spare thread. What it leaves out against the web game, with pictures: `../docs/people/README.md`. |
| `data/people/` | The body, shapes, clothes, hair and pictures for the realistic people. Written from `../site/people/data` by `node tools/people/to-native.mjs`; the `.import` files are committed. |
| `make/field_kit.gd` | Making fields: writing share codes, placing pieces, the designer's checks, the random generator. A port of the rest of `../site/fields.js`. |
| `cast/` | `cast_kit.gd`: looks, lines and cast codes, cleaned as in `../site/cast.js`. `cast_store.gd`: who is kept on the device, in `user://cast.json` and `user://clips/`. `recorder.gd`: the microphone. `cast_file.gd`: cast files in the web game's format (people and their recordings, as WAV), and fitting a picture to a shirt. |
| `ui/fields_page.gd`, `ui/field_map.gd` | The field designer. |
| `ui/cast_page.gd` | The cast editor. |
| `ui/files.gd` | The folder files come in and out through (on a headset `Android/data/io.github.ericvh.vampiretag/files/Documents`, reached over USB), and the device's own file chooser where it has one. |
| `ui/comfort_page.gd` | The Comfort page: turning, darker edges, which stick does what, sitting, eye height, where the words sit, your own body, the frame rate meter, recentre. |
| `ui/meter.gd` | The frame rate meter (`--meter`, or the Comfort page): frames a second, the worst frame, the cost of the rules, draw calls. Prints a `perf:` line every 5 seconds. |
| `xr/hand_menu.gd` | The powers for bare hands: four words beside the left palm, poked with the right forefinger. |
| `audio/clips.gd`, `audio/clips/` | The calls and stock lines as recordings of a computer voice, used when the device has no text-to-speech. Made by `python3 tools/clips/make.py` (needs espeak-ng and ffmpeg); replace them with better ones by keeping the file names. |
| `world/cine.gd` | The cinematic look and the way back to Plain (the Graphics setting). What each part does to the picture, with before and after: `../docs/cinematic/README.md`. |
| `ui/keys.gd` | The on-screen keyboard: `Keys.attach(edit, menu.root)`. |
| `world/scenery.gd`, `world/markers.gd`, `world/hand.gd`, `world/weapons.gd` | Moon, stars, trees; the rings and markers in the world; the hands you see as your own; what they hold. |
| `ui/menu.gd`, `ui/pages.gd`, `ui/look.gd` | The laser menu (a page is a function; `add_page` documents it), the game's own pages, and the colours and fonts. |
| `ui/hud.gd`, `ui/card.gd` | Words in front of you and on the left wrist, the breath bar, prompts; the dealt card. |
| `audio/` | `sounds.gd` makes every sound from arithmetic when the app starts. `speech.gd` paces the device's text-to-speech and puts the sound beds under it. |
| `xr/bare_hands.gd` | Playing without controllers: turns tracked hands into the controller input the game already reads. |
| `fonts/`, `art/` | The web game's typefaces (with their licences) and a few textures. The `.png.import` files are committed on purpose: they turn mipmaps on. |
| `main.gd`, `main.tscn` | The rig, controls (headset and keyboard), the game loop and events. Everything is built in code; the scene file is one node. |
| `data/fields.json` | The five preset fields and 40 random ones, as share codes. Written by `node test/export-native.mjs`. |
| `data/cast.json` | Team Fiasco (looks, descriptions, lines), the stock lines, the strangers' looks. Same script. |
| `data/figures.json`, `data/emblems.json` | The shapes, the shirt emblems, and the figures of the 12 cast and 14 strangers (now only a reference; the game builds its own). Written by `node test/export-figures.mjs` (needs a browser through Playwright). |
| `tests/` | Headless checks: `trace.gd` (for the comparison below), `smoke.gd`, `figure_check.gd`, and the scripted players of the menu, a solo game, the headset controls and the editors. |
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
- **The realistic people match the web game.** `node test/people-parity.mjs $GODOT` works out 72 people both ways
  (what they wear, their build, points of the body). Last result: all the same. `tests/people_check.gd` (part of
  `test/native.sh`) builds the cast and checks feet on the ground in each pose, the hands, the eyes, the ghost and the switch.
- **The designer and the cast editor work** with a simulated laser: `$GODOT --headless --xr-mode off
  --path native --script tests/make_check.gd -- --autoplay --lobby --panel --secs=999`.
- **The menu, a solo game and the headset controls work**, each played by a script. All start with
  `$GODOT --headless --xr-mode off --path native --script`:
  `tests/menu_check.gd -- --check --panel` clicks through the menu with a laser;
  `tests/solo_check.gd -- --check` plays through card, HUD, sounds and the end screen;
  `tests/xr_check.gd -- --check --panel` plays with simulated controllers, then simulated bare hands
  (`--seed=N` for another game). `--check` neither reads nor saves your settings.
- **All of the above in one go:** `sh test/native.sh $GODOT`, and for the web game `npm test` and
  `npm run test:browser`. GitHub runs these on every pull request (`.github/workflows/checks.yml`),
  and also checks that the files in `data/` are what the export scripts write.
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
frame rate, with simple figures or realistic people), sound and speech (there was no audio device), the Android export.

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
put it on a headset. The export presets are in `export_presets.cfg` ("Meta Quest": Gradle, OpenXR,
arm64-v8a, the Meta features of the OpenXR Vendors plugin, internet and microphone).

To build one here you need Godot 4.8 with its export templates, JDK 17, and the Android SDK with
platform 36, build-tools 36.1.0 and NDK 29.0.14206865, with Editor Settings > Export > Android
pointed at the JDK and the SDK. Then, from the repository root:

    sh native/tools/get-addons.sh          # the vendors plugin, at the version Godot 4.8 names; not committed
    sh native/tools/get-webrtc.sh          # voice in rooms; not committed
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

## Steam Frame

The same project, exported with the "Steam Frame" preset as an Android APK; the workflow builds it beside the
Quest one. **It has never run on a Steam Frame.** What differs from the Quest:

- **Preset.** Custom feature `steam_frame` (so `OS.has_feature("steam_frame")` in the app), the vendors plugin's
  Khronos option in place of its Meta one, and no Meta entries in the manifest.
- **The launcher.** Lepton, which runs Android apps there, only starts a real `<activity>` in the LAUNCHER category, and
  Godot puts that on an `<activity-alias>`. `addons/steam_frame/plugin.gd` moves it as the APK is exported, for this
  preset only, and `tests/frame_manifest.py` checks the result in the workflow. If Lepton learns to follow aliases, drop both.
- **Controllers.** `openxr_action_map.tres` has Valve's `frame_controller_valve` profile. X, Y and Menu are on the right hand
  there, so they have actions of their own (`x_button`, `y_button`, `start_button`) that no other profile binds. The left
  d-pad's down and up are X and Y again, and View is the left menu button. The bumpers do nothing.
- **Bare hands are off**, because the hands it reports are worked out from the controllers.
- **To find out on one:** whether it starts at all, the microphone permission, whether there is a text-to-speech voice (the
  game plays without one), and the frame rate, since its OpenGL runs on top of Vulkan.

If the APK turns out badly, the other way is a native Linux ARM64 export, which Valve and Godot also support; both
extensions the game uses already come with Linux arm64 libraries.

## Controls

**Headset.** The web game's layout; the menu's Controls table says the same (`ui/pages.gd`).
In the menu, point and pull a trigger. In a game: the left stick moves, less than half way sneaks,
click it to run. The right stick turns in steps (30 or 45 degrees, or smoothly: the Comfort page, which can also swap the sticks); down lowers you, or opens a hatch you stand on; up
rises or jumps. Really crouching and lying down works too. A jumps. A trigger readies before the
call, and then uses that hand: stab, tag, or hold up the cross. Touching counts as well. Grip picks
up, drops, and takes hold of anything solid, so you climb by pulling. X snatches, Y mesmerizes, B
goes as a bat where your right hand points, and a click of the right stick calls a count. An empty
hand close to your face is the shield. The menu button takes a time out.

**Bare hands.** Put the controllers down. A pinch is the trigger and a fist is the grip. In a game a
left pinch walks, a right pinch acts, both together jump, and walking over a weapon picks it up. Left
palm to your face with a pinch takes a time out. Turn the left palm to your face without pinching and
four words stand beside it: Bat, Snatch, Mesmerize, Count. Poke one with the right forefinger. Bat then
goes where the right hand points at the next right pinch.

**Keyboard.** W A S D, mouse to look, Space jump, Shift run, X duck, Z sneak, E pick up or
drop, F or click to use, V invoke, R ready, Q shield, C count, 1 bat, 2 snatch, 3 mesmerize,
Esc leave. Lobby: arrows, T, M, N, K, H, Enter.

## What to try first on the headset, in order

1. Does it start in the headset with the menu in front of you, in reach of the laser and readable? (OpenXR start-up is
   in `_build_rig` in `main.gd`.)
2. Start a game. Are you standing on the deck at the right height, facing the way the figure
   would, with hands where your hands are? (`start_game`, and the end of `_process`.)
3. Walk with the stick; walk in the room; snap turn. Does the world stay put and the
   collision hold? (`_input_xr`: `rdx`/`rdz` and `_snap`.)
4. Crouch and lie down for the catacombs; then the same with the right stick.
5. Grip a rail or a ledge and pull. This is the part most likely to need work: the grip test
   is `Sim.handTouch`, the pull goes in as `inp.pull`, letting go as `inp.fling`.
6. Pick up a weapon with the grip, stab with a trigger and by touch, drop with the grip. Do the hands and weapons sit right?
   (Angles and offsets are guesses: `HOLD` and `TIP` in `world/weapons.gd`, `_dress_hands` in `main.gd`.)
7. Play a whole game against the computer. Check that the words can be read, that the howl,
   the call, the footsteps and the lines are heard and balanced (speech uses the device's
   text-to-speech, if it has a voice), and what the frame rate does with 14 players.
8. Put the controllers down and try bare hands. The pinch and fist thresholds are in `xr/bare_hands.gd`.
   Then the palm menu: are the words in reach, and do they stay out of the way? (`NEAR`, `FAR` and the layout in `xr/hand_menu.gd`.)
9. The Comfort page, each option. Look down: is your body where you expect, not in your face? (`OWN_BACK` in `world/figure.gd`.)
   Sitting: press "I am sitting up straight now" and check you stand at full height in the game.
10. Turn on "Show the frame rate" and play with 14. The top line of the wrist shows it. Write down the
   numbers (#19). The app asks the headset for its lowest refresh rate of 72 or more (`_steady_rate` in `main.gd`).
12. Graphics on the Game page: Cinematic against Plain. Which looks better through the lenses, is anything too dark
   to play in, and what does each do to the frame rate? (Every number is at the top of `Cine._apply` and `Cine.use`.)
13. How people look, on the Game page: Realistic against Simple figures, with 14 players and the frame rate showing.
   Write down both sets of numbers. Do people appear one by one in the first seconds without a hitch? Do skin, hair
   and clothes look right, are numbers and logos on the chest and back, and do weapons sit in the hands?
   If Realistic is too slow, the first things to cut are in `../docs/people/README.md`.
11. Cast files: save one on the Cast page's Codes part, find it over USB, load it in the web game, and the other way.
   Does Android's file chooser open from "Load a cast file from this device", and can it be used with the laser?
   If the headset has no text-to-speech voice, are the bundled calls heard instead?

## What the native game does not have yet

- Nothing to have Claude write a character's lines: that works only in the copy of the web game that runs
  inside Claude. Lines written there come over in a cast code or a cast file.
- A recording in a cast file saved by an older copy of the web game (WebM or Ogg) cannot be played here.
  The app says how many it left out. Saving the file again from the web game as it is now fixes it.
- The bundled voice is espeak-ng: clear, plainly a machine. Better clips are a matter of replacing files.
- The realistic people do not blink or change expression, have no cloth pictures or fur, and walk by copying the
  simple figure. Your own body, the bear and the bunny stay simple figures. See `../docs/people/README.md`.
- A store build. Releases for sideloading are built from a tag: see INSTALL.md, "Releases".

## Sensible next steps

1. Get it running on the headset and fix what steps 1 to 5 above turn up.
2. Tune what only a headset can show: hand and weapon angles, where the words sit, comfort, sound levels.
3. Measure the frame rate with 14 players, and in a room.
