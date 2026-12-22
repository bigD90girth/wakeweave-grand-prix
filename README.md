# WAKEWEAVE GRAND PRIX

[![make.fun bounty](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/bigD90girth/wakeweave-grand-prix/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/bigD90girth/wakeweave-grand-prix/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)

Entered in the make.fun bounty at
https://make.fun/bounty/best-kart-racer-game-20261222-1600 — play it in the
browser at https://bigd90girth.github.io/wakeweave-grand-prix/game/

Weave a rival's wake three times to bank the boost.

Every kart in the race trails a glowing wake ribbon behind it, an S-curve laid
on the road. If you sit in a rival's ribbon and cross its centreline three
times, left to right to left, you bank a boost burst, your next item roll gets
upgraded, and the shortcut gate opens for the rest of the lap. The leader can
never weave, because there is nobody ahead to weave behind. That is the whole
game in one sentence, and the rest of the racing is built around it: drifting
inside a wake charges your drift faster, the Wake Magnet item pulls you into
the nearest ribbon, and the fast line through a corner is often the line
through somebody else's wake rather than the apex.

## What is in it

12 circuits, each drivable in both directions for 24 layouts, from Lantern Bay
and the Bamboo Cut to Neon Alley GP and the Ember Crucible. 16 karts with
distinct colours and silhouettes race over 3 laps. There are 8 items, weighted
by race position so leaders draw defence and the back of the pack draws
comebacks: Lantern Mine, Seeker Kite, Gust Sail, Bubble Shield, Anchor Drop,
Comet, Triple Lanterns and Wake Magnet. 96 named corners are signposted
in-world, eight per circuit, and every circuit hides one dirt shortcut that
needs a Gust Sail or a banked weave to use at full speed. Four cups run
50cc, 100cc, 150cc and 200cc; each step up the pack is faster, drifts harder
and fires items sooner, and the cc badge stays on the HUD so you always know
which cup you are in.

Drifting works the way it should: hold drift while steering, watch the sparks
go blue, then orange, then pink, and release for a boost that lasts as long as
you held the slide. The HUD names the tier while you hold it, so you know what
you are about to release for. A rocket start is there if you time the throttle
to the lights. Items read before they hit you: mines blink, kites trail
ribbon, and getting hit spins you exactly once, stars and all, before a short
mercy window. The camera is a chase view by default, and C swaps to a
first-person cockpit with a turning wheel, mirrors and a dash.

The rivals are racing the same game you are. They run a proper line through
the named corners, wide on entry and late to the apex on hairpins, and they
weave in each other's wakes to bank boosts of their own, so a ribbon ahead of
you is often already occupied. They also race each other, not just the clock:
a rival tucked into the ribbon ahead drafts there for real speed, then pulls
out to pass when the gap closes; one with a kart lunging from behind moves
across to block the inside before the corner; wheel to wheel, they hold
their room and make the pass be earned. In a pack they start their drifts
earlier and charge them faster, so pink sparks show up mid-field, and what a
rival is holding rides in a bubble above their helmet, so you can see the
kite coming before it launches. A smooth rubber band around you and the pack
keeps the field together — the tail gets help, the leader gets eased off,
nobody teleports. They hold their items for the right moment too: a shield
stays down until something threatens from behind, a mine goes on the racing
line in a corner where you have to follow, and a kite only launches when
there is a target ahead worth homing on.

The circuits are dressed like race days. Grandstands with a dotted crowd and
pennant flags gather around the item rows, banner arches and bunting cross
the road, billboards carry the circuit name, and every named corner has a
chevron board on entry and tyre stacks on the run-off. Catch fencing, flower
beds and cones line the kerbs, direction arrows are painted on the asphalt,
and the WAKEWEAVE blimp drifts over it all.

## Controls

- Arrow keys or A/D to steer, Up or W to accelerate, Down or S to brake
- Shift or Space to drift
- E to use an item (or click)
- C for the cockpit camera, M to mute, Esc to pause
- Menus are clickable; Enter starts from the title

## Running it

The game is plain static files with no build step and no network requests.
Serve the folder and open it:

    node serve.ts
    # then open http://localhost:8080

Sound is procedural WebAudio, so there are no audio files either. Everything
you see is drawn in code: the pseudo-3D road, the karts, the scenery, the
wake ribbons.

## Source layout

Each file in `game/src/` has one job. `cups.js` is the catalogue of cups,
drivers and circuits. `track.js` turns a circuit spec into road segments.
`wake.js` is the signature mechanic and its crossing counter. `items.js`
holds the item table, the position weighting and the icons. `kart.js` draws a
kart and holds the drift tiers and ranking. `ai.js` drives the 15 rivals:
their racing line, their own wake weaving, and their item timing.
`render.js` projects and paints the road, scenery and entities. `hud.js`
draws the race HUD and the menus. `audio.js` and `input.js` do what their
names say, `shots.js` composes the deterministic screenshot scenes, and
`main.js` ties the state machine and race simulation together.

Tests for the pure rules live in `test/` and run with `node --test test/`.
