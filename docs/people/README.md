# Realistic people in the headset game

The headset game (`native/`) can now draw the same realistic people as the web game: the same
bodies, faces, hair and clothes, worked out from the same look. It is the default. **Game, "How
people look"** switches between **Realistic** and **Simple figures**, and the choice is kept.

Nothing here has run on a headset. The pictures below are from the desktop build with software
graphics. What a Quest makes of it, above all the frame rate, is for the first test to show; the
Simple figures are one press away if it is too slow.

![The cast, realistic](cast.png)

The same line-up as simple figures:

![The cast, simple](cast-simple.png)

Standing, walking, running, crouching, lying down, creeping, stunned, shielding, reaching and hanging:

![Poses](poses.png)

![Close](close.png)

## How it works

- `tools/people/to-native.mjs` writes `native/data/people/` from `site/people/data`: the body, its
  shapes, the skeleton, the fitted clothes and hair, and the pictures (about 10 MB). Run it again
  when the web game's data changes; `--check` says whether the folder is up to date, and the
  checks run it.
- `native/people/human_kit.gd` turns a look into a person (height, build, face, skin, what they
  wear) the way `site/people.js` does. `person_build.gd` builds the body and clothes for it,
  `person.gd` is the figure in the world, `people.gd` hands them out.
- A person is built on a spare thread, one at a time, and appears when ready (about 50 ms each on
  a desktop; expect several times that on a headset). Until then the simple figure stands in, so a
  game starts at once and the people arrive over the first seconds.
- The realistic person follows the simple figure, which is still posed underneath every frame:
  16 bones copy its limbs, and the feet are put on the ground. So every pose the game has works,
  and the rules, the hands, the weapons and the shield are where they were.

## What it leaves out, to be fast enough

A Quest draws every person twice, and a full game has 14. So, against the web game:

| | Web game | Headset game |
| --- | --- | --- |
| Clothes | Cloth pictures and surface detail | Plain near-black cloth, shaded; the patterned outfits keep their patterns. All the clothes of one person are one piece. |
| Beards, short hair | Shells of fur | Painted on the skin. The mohawk is a fin. |
| Face | Blinks, changes expression, lashes, teeth | A slight smile, fixed. No lashes or teeth. |
| Walking | Its own gait | Copies the simple figure's limbs |
| Far away (over 14 m) | | Moves every other frame; number and logo hidden |
| Your own body | | Stays the simple figure |
| The bear and the bunny | Simple | Simple |

## What was measured, and what could not be

Measured in the container (desktop processor, software graphics):

- Each person is 15,000 to 24,000 triangles in at most 6 pieces. The simple figure is about
  11,500 triangles in about 23 pieces. So Realistic means **more triangles and fewer draw calls**:
  the 14 in a row came to 247 draws and 283,000 triangles, against 320 draws and 162,000 as simple
  figures.
- Posing one person costs 9 to 14 microseconds a frame on a desktop core.
- 72 people (the cast of 12, 20 strangers and 40 random looks) come out the same as the web game's,
  point for point: `node test/people-parity.mjs $GODOT`.
- `native/tests/people_check.gd` builds the cast and checks feet on the ground in each pose, the
  hands, the glow of a vampire's eyes, the ghost, and the switch.
- The Quest export pack builds with the data, pictures and shaders in it.

Not measured, because it needs a headset:

- **The frame rate.** Turn on "Show the frame rate" on the Comfort page and play with 14, once
  Realistic and once Simple.
- How long people take to appear at the start of a game, and whether a frame is dropped as each
  arrives.
- Whether the skin, hair and cloth shaders look right on the headset's graphics chip (hair is
  cut out with a hard edge, which can shimmer).
- Memory: 53 pictures of 256 to 1024 pixels, compressed, loaded as they are first needed.

## If it is too slow on the headset

In order of what is likely to help most for least loss:

1. Switch to Simple figures, to play at once.
2. Bring in the distance at which people move every other frame (14 m, in `follow` in
   `native/people/person.gd`), or show the simple figure beyond it.
3. Drop the hair cut-out for a solid cap, and the eyebrows, in `native/people/person_build.gd`.
4. Thin the body: the skin is most of the triangles. That needs a lighter body in the data, which
   is a job for `tools/people/to-native.mjs`.

## Known rough edges

The hairline is jagged close up, beards look painted on, eye whites are dull, and the armholes of
the sleeveless top are a little ragged. Weapons sit in the realistic hand by the same guessed
angles as before.

## Pictures again

`xvfb-run $GODOT --rendering-driver opengl3 --xr-mode off --path native --script
tests/people_shot.gd -- out.png cast` (or `close`, `face`, `poses`; add `simple`).
