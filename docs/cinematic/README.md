# The cinematic look

Both games have a **Graphics** setting: **Cinematic** (the default) and **Plain**, which is the game as it
was drawn before. This page says what each change does to the picture, how it is done, and what was
measured. The code is `site/cine.js` for the web game and `native/world/cine.gd` for the headset game.

The pictures are the same view in both looks, on Castle keep. Plain is on the left.

| | Plain | Cinematic |
| --- | --- | --- |
| Web, before a game | ![](web-lobby-plain.jpg) | ![](web-lobby-cinematic.jpg) |
| Web, Moonlit | ![](web-moonlit-plain.jpg) | ![](web-moonlit-cinematic.jpg) |
| Web, Dark | ![](web-dark-plain.jpg) | ![](web-dark-cinematic.jpg) |
| Web, Pitch dark | ![](web-pitch-plain.jpg) | ![](web-pitch-cinematic.jpg) |
| Headset, Moonlit | ![](headset-moonlit-plain.jpg) | ![](headset-moonlit-cinematic.jpg) |
| Headset, Dark | ![](headset-dark-plain.jpg) | ![](headset-dark-cinematic.jpg) |
| Headset, Pitch dark | ![](headset-pitch-plain.jpg) | ![](headset-pitch-cinematic.jpg) |

The headset pictures are the headset game drawn on a desk, not through lenses.

## 1. Contrast

| Change | What you see | Web | Headset |
| --- | --- | --- | --- |
| A film tone curve | Bright things keep their colour and roll off gently where they used to clip; dark tones fall smoothly to black. | ACES, exposure 1.5 | AgX, exposure 1.15. ACES was tried and bleached pale skin to white. |
| Less fill, more moon | Every post and board has a bright side and a dark side, about 5 to 1 where it was about 2 to 1. Under the decks it is properly dark. | Sky light 0.55 of what it was, moon 1.7 times | Ambient 0.3 from 0.55, moon 1.5 times |
| Moon shadows | Rails and towers throw long shadows across the decks, and people throw them on the boards. | One 2048 shadow map over the lot. Left out on phones, and dropped by itself on a machine that falls under about 26 frames a second with it. | A soft dark patch under each person standing (one draw call for all of them). No shadow map: too dear for a headset. |
| Cool against warm | Blue moonlight on one side, amber by the lamp. | The sky light is a little bluer | The lamp was already amber |

## 2. Rim light

| Change | What you see | Web | Headset |
| --- | --- | --- | --- |
| A moon-coloured edge on people | A pale line along heads, shoulders and arms, strongest with the moon behind them. Someone in black in front of dark trees separates from them. | Worked out in every lit material: the edge-on part of the surface, times how far behind the moon is | The material's own rim, which takes its colour and strength from the lights that reach it |
| The same edge, warm, by the lamp | People pick up an orange edge within about 16 m of the lamp. | A second term from the lamp's place | Comes with the above: the lamp is one of the lights |
| A fainter edge on the wood | Top rails and roof lines are drawn in moonlight. | About a fifth of the strength on people | The same |

The edge is the same for everyone. It never says who is a vampire.

## 3. Atmosphere

| Change | What you see | Web | Headset |
| --- | --- | --- | --- |
| Fog with a direction | The dark is paler low down and towards the moon, and near black overhead and away from it. Looking moonward gives shapes against a glow. | The fog's colour is worked out from the direction of each pixel, and the sky is painted with the same sum | **Not done.** See below. |
| A second line of trees | Taller, further and paler than the first, so the lot sits in a wood with some depth to it. | 70 more cones, one draw call | The same |
| Mist | Long faint bands drifting between the lot and the trees. | 16 soft cards (8 on phones) | 12, in one draw call |
| The lamp lights the air | A soft glow round the lamp. | One card | One card |

Mist is only ever outside the field, never over it, so it hides nobody.

The headset game keeps one fog colour. Godot's Compatibility renderer, which is the one a Quest can
afford, does not carry a sky's colour into its fog: with a shaded sky, a wall that the fog had swallowed
still stood out against the sky by 80 parts in 765. That would show where people are standing when the
rules say they cannot be seen, so it was left out.

## 4. Surface detail

| Change | What you see | Web | Headset |
| --- | --- | --- | --- |
| Relief | Grain on the boards and lumps in the wood chips catch the light when you are close. | The textures double as height maps | Normal maps made from the same textures when the game starts |
| Worn wood shines, fresh wood does not | A broken highlight from the moon that slides along a board as you move. | A highlight scaled by how pale the grain is at that spot | Roughness taken from the grain |
| Dirt low down | Posts and walls are darker in the bottom half metre. | In the material, from height | Not done |
| Relief fades with distance | Detail close up, no crawling far away. | Fades out between 5 and 16 m | The normal maps' smaller copies average to flat |

Edge wear on single boards was not done in either game: the boxes share one picture on every face, and
it needs its own drawing of each board.

## What was measured

**How far off a person is lost in the dark** (the furthest of three people, looking towards the moon and
away from it; lost means no pixel differs by more than 6 in 765 from the picture without them).

| | Web, Plain | Web, Cinematic | Headset, Plain | Headset, Cinematic |
| --- | --- | --- | --- | --- |
| Moonlit | 51.0 to 56.3 m | 53.4 to 56.5 m | 29.7 m | 29.9 m |
| Dark | 21.8 to 21.9 m | 21.9 to 23.6 m | 20.9 m | 21.0 m |
| Pitch dark | 14.4 to 15.3 m | 13.4 to 15.7 m | 14.4 m | 14.2 m |

The web game's numbers are within 9% of each other, and its browser test fails if they drift past 12%.
The fog's thickness is not changed in either game. In the headset game a white wall just past the end
of the fog differs from the sky by 0 in both looks.

**Cost.** Web, in a game with eight players: 90 to 99 draw calls Plain, 102 to 112 Cinematic, plus the
shadow pass (everything solid drawn once more from the moon). Headset: four more draw calls at most
(far trees, mist, lamp glow, patches), and no extra pass. Frame times here mean nothing: this was drawn
in software with no graphics card. **The frame rate on a real headset has not been measured.** Turn on
"Show the frame rate" on the Comfort page and compare the two looks; if Cinematic costs frames, Plain
is one press away.

## Running it again

```
node test/cine.mjs full                 # web: pictures and distances, into $OUT
xvfb-run godot --rendering-driver opengl3 --xr-mode off --path native \
  --script tests/cine_check.gd -- --check --shot-dir=/tmp/shots      # headset game, drawn on a desk
```
