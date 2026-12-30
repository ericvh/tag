# Vampire tag

**Play it: https://ericvh.github.io/tag/**  (a headset browser, a desktop or a phone; rooms, voice
and VR all work from that address)

Seven files, no build step. Put them on any https site (or `python3 -m http.server` on localhost)
and open `index.html`. Single-player works anywhere; rooms and voice need the page opened
directly like this, not inside another site's frame.

## Playing together

One player hosts a room and runs the game in their browser. Guests join with the room code.
Everything travels as JSON through a NATS server's WebSocket listener, on subjects under
`vtag.<ROOM>.` (the list is at the top of `net.js`).

The page defaults to the public demo relay, `wss://demo.nats.io:8443`. That is fine for a
try-out, but it is shared and anyone can subscribe. For real games run your own:

    # nats.conf
    port: 4222
    websocket {
      port: 8443
      tls {
        cert_file: "/path/to/fullchain.pem"
        key_file:  "/path/to/privkey.pem"
      }
      # or, behind a proxy that already terminates TLS:
      # no_tls: true
    }
    # optional shared secret; players type it under "Relay and voice settings"
    # authorization { token: "something-long" }

    nats-server -c nats.conf

A page served over https can only reach a `wss://` relay. `ws://` works from `http://localhost`.

## Voice

(The headset app joins the same calls over a data channel instead of an audio track; `voice.js` says how.)

Voice is WebRTC, peer to peer, with the relay carrying only the handshakes. In a game each
voice comes from where its speaker is standing. The default ICE list is one public STUN
server. Players behind strict NATs will need a TURN server: add it to the ICE servers box as
JSON, for example

    [{"urls":"stun:stun.l.google.com:19302"},{"urls":"turn:turn.example.com:3478","username":"u","credential":"p"}]

## The cast

The Cast tab is where players are made: a name, gender, height and weight, skin, hair, beard,
top and legs, and something on the shirt: one of the built-in emblems, words of your own, or a
picture of your own. Clothes are black, with a few loud exceptions for the legs (checkered,
glitter). There are extras for those who need them: a cape, a mask, streamers on the wrists, a
shield with a word on it, a trench coat, a long robe, far too many layers, or nothing at all
behind a black bar. Not everyone has to be a person: there is a bear, and a stuffed bunny, in
a choice of fur. None of it changes how anyone plays, though glitter is easier to spot in
the dark.

People are kept in groups, and the group chosen (on the Cast tab, or under "Who is playing" on
the Game tab) is the one that plays. One person in a group can be marked as you. The others
take the computer players' places in the order listed; with more people than places, a
different few turn up each game, and any places left over get strangers. "Strangers" plays
with nobody from any group. A group holds fourteen, and there can be eight.

Team Fiasco comes with the game (`teams.js`). It is added once and is then yours to change;
"Bring back the missing" restores anyone removed from it.

Each person has lines. The calls the rules require ("The game is afoot!", "Stake up!",
"Thank you, blessed mortal.") keep their words. The rest are theirs, up to three ways of saying
each: picking up a weapon, biting someone, staking someone, touching the ground, winning,
losing. One more is optional: something to say on being bitten, in place of the howl.
Left empty, they howl like everyone else. Type them in, or describe the person and let Claude write them (that button works in
the copy of the game that runs inside Claude; elsewhere it is switched off).

Any line can be recorded with the microphone, or loaded from a sound clip, and the recording
is then played in place of the computer voice. This is playback of what was recorded, line by
line. It is not a trained or cloned voice: a line that was never recorded is spoken by the
computer.

- The cast is kept in the browser (`localStorage`), recordings in IndexedDB. Nothing is uploaded.
- A cast code (`VTC1~…`) carries one group's looks, names, descriptions and lines between copies of the game.
- A cast file carries the group's recordings as well.
- Loading either updates people of the same name in the same group and adds the rest.
- In a room, each player's own character and the host's computer players are sent to everyone
  with the deal: looks and lines, not recordings and not descriptions. A recording is heard
  only on a device that holds it.

## Realistic people

Players are drawn as realistic people in black clothes and canvas high tops. *How people look* on
the Game tab switches to the simple figures, which are faster. The people are drawn over the simple
figures: those still work out every pose, stand in until a person has loaded, and stay if nothing
can be loaded. Bears and bunnies are always simple figures, as is everyone in the native game.
*Face and finer points* on the Cast tab changes age, build, face, eyes and hair, and takes a code from the
Avatar workshop. It is kept in `look.fine`, which only holds what was changed; `look.face` is a
number that picks the made-up face for the rest. Everyone in a room should be on the same copy.

`site/people/data` is made from the Avatar workshop's data by `tools/people/build.mjs`: outfits
are cut into tops and trousers that can be mixed, and everything is thinned so that fourteen people
come to about 370,000 triangles with the playground. `site/people/lib` is the workshop's library, unchanged. The meshes are
base64 inside JSON because some places that can show the game serve no other binary files.
The code is based on HumanForge (MIT) and the bodies, hair, clothes and skins are from MakeHuman (CC0); see
`site/people/LICENSE.txt` and `ASSETS.txt`. The high tops were made for this and are CC0 too.

## Graphics

**Graphics** on the Game tab is **Cinematic** or **Plain**. Cinematic has a brighter moon and deeper
shadows, an edge of light on people, mist and a sky with a direction to it, and grain in the wood. Plain
is the game as it was drawn before, and is lighter work for a slow device. How far you can see is the
same in both: the fog is as thick as it was. What each part does, with before and after pictures and the
measurements, is in [docs/cinematic](docs/cinematic/README.md).

## Native, for Meta Quest

`native/` is a Godot 4 project that makes the same game a native app for Meta Quest, with a
keyboard-and-mouse mode for a desk. The rules engine is a line-for-line port and is checked
against this one game for game (`sh test/parity.sh /path/to/godot`); the players are the same
figures, written out from here as data. It has not yet been run on a headset. What it has,
what it lacks, and how to build it are in [native/HANDOFF.md](native/HANDOFF.md).

## Fields

Field codes start `VT2~` and carry everything: pieces, levels, catacombs, hatches. Older `VT1~`
codes still load. Everyone in a room should be on the same copy of these files, since the host
sends the field as a code and the picture of the game in a format that changes between builds.

## In the git repository

The files of the game are in `site/`; serve that folder (`npm run serve`, then
http://localhost:8080). `test/` holds the checks. `npm test` runs the rules tests under plain Node
with nothing installed. The browser tests drive headless Chrome: `npm ci`,
`npx playwright install chromium`, then `npm run test:browser` (or `npm run test:browser -- ui touch` for
some of them). `mp`, the room test, also wants `nats-server`, on the PATH or named by `NATS`; without it
that one is left out. `sh test/native.sh /path/to/godot` runs the native game's checks. GitHub runs all of
these on every pull request.

## Publishing

The playable copy is the `gh-pages` branch, which holds nothing but the contents of `site/`.
GitHub Pages serves that branch. A push to `main` that changes `site/` runs
`.github/workflows/pages.yml`, which copies `site/` onto `gh-pages` and asks Pages to rebuild.
To do the same by hand: `npm run deploy`.

## Files

- `index.html`  the page
- `main.js`     options, designer, input (keyboard, touch, WebXR), HUD, frame loop
- `sim.js`      the rules, physics and computer players; runs under Node as well
- `fields.js`   pieces, presets, the random generator, field codes
- `world.js`    the three.js scene
- `cine.js`     the cinematic look, added to three.js's own shaders, and the way back to Plain
- `people.js`   realistic people, drawn over the simple figures in `world.js`
- `people/`     what they are made of: `lib/` (code) and `data/` (bodies, faces, hair, clothes)
- `net.js`      rooms over the relay, snapshots
- `cast.js`     the cast: looks, lines, codes, stored recordings; the data side runs under Node
- `teams.js`    the casts that come with the game
- `castui.js`   the Cast tab
- `voice.js`    WebRTC voice
