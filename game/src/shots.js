// shots.js — deterministic screenshot scenes (?shot=cover|grid|cockpit|finish,
// plus night: a render-check scene for the dark circuits, not a shipped shot).
// Each one sets up the real race state — real track, real karts, real HUD —
// composed at the moment that shows the game best, then freezes the sim so the
// headless render is stable. Nothing here is drawn specially for the camera.

import { SEG_LEN, MAX_SPEED } from './track.js';
import { rankKarts } from './kart.js';

const START_Z = 6 * SEG_LEN;

function place(G, kart, total, x, speedRatio = 0.92) {
  kart.total = total;
  kart.z = ((total % G.track.trackLength) + G.track.trackLength) % G.track.trackLength;
  kart.x = x;
  kart.speed = MAX_SPEED * speedRatio;
}

export function setupShot(G, name, api) {
  G.frozen = true;
  G.time = 12.34;
  if (name === 'cover') coverShot(G, api);
  else if (name === 'grid') gridShot(G, api);
  else if (name === 'cockpit') cockpitShot(G, api);
  else if (name === 'finish') finishShot(G, api);
  else if (name === 'night') nightShot(G, api);
  else { G.frozen = false; return; }
  api.updatePositions();
}

// Cover: TPS mid-weave, in the middle of a pack battle, with the Gust Cut
// branching off the road ahead. Player drifting on Mira's S-ribbon
// centreline, WEAVE x3 just banked (pink sparks, boost flame, DRIFT PINK
// on the HUD), a COMEBACK ×2 Slingshot Band in the slot and seven coins on
// the dash — and Mira is drifting pink too, fighting Sable (shield up, mine
// in her bubble) and Tobin (kite in his, orange sparks) wheel to wheel
// ahead, Pico drafting beyond the item row, a Seeker Kite locked onto Pico
// with its bracket painted on, and an Anchor Drop falling on Tobin —
// shadow and shrinking ring under him, gold anchor above. The sand
// cut and its GUST CUT sign branch left past the item boxes, close enough
// that the sand surface itself peels off the road in frame. Player sits
// 6th — mid-pack is where weaving happens. The ribbon swings left of
// Mira's lane, crosses to the player, then falls back left in the
// foreground: the S in one glance.
function coverShot(G, api) {
  api.setupRace(0, 2, false, false); // Lantern Bay, 150cc Ember Cup
  G.state = 'race';
  G.camera = 'chase';
  G.raceTime = 47.3;
  G.time = 11.98; // ribbon phase: left swing, cross at the player, left again
  const L = G.track.trackLength;
  const gustCut = G.track.shortcuts.find((s) => s.kind === 'gust');
  // Lap 2, Gust Cut mouth ~1600 ahead: sign big at frame left, sand surface
  // branching off beside the pack, item row just beyond the mouth.
  const base = L + (gustCut.start * SEG_LEN - 1600);
  const p = G.player;
  place(G, p, base, 0.12, 1.04);
  p.lap = 2; p.bestLap = 38.4; p.item = 'slingshot'; p.coins = 7;
  p.driftDir = 1; p.driftCharge = 0.92; p.steerVis = 0.8;
  p.boostFor = 1.4; p.boostPower = 0.24;
  G.comebackTier = 2; // the gap ahead rolled this slot kind
  G.gateOpen = true;  // the banked weave opened the Wake Gate for the lap
  // Mira ahead-left — her ribbon is the one being woven, centreline under us.
  // She is mid-slide at pink charge, defending the inside from Sable.
  const mira = G.karts[1];
  place(G, mira, base + 1380, -0.18, 0.96);
  mira.driftDir = -1; mira.driftCharge = 0.92; mira.steerVis = -0.65;
  mira.battleMode = 'defend'; mira.battleRivalId = G.karts[3].id;
  // The rest of the pack ahead, staggered lanes and distances, close enough
  // to read as a fight: Sable shielded with a mine telegraphed in her bubble,
  // Tobin drifting orange with a kite held, Pico drafting beyond the boxes.
  place(G, G.karts[3], base + 1680, -0.64, 0.98);
  G.karts[3].shield = true;
  G.karts[3].item = 'mine'; G.karts[3].itemHeldFor = 2.2;
  G.karts[3].battleMode = 'alongside'; G.karts[3].battleRivalId = mira.id;
  place(G, G.karts[2], base + 1980, 0.58, 0.99);
  G.karts[2].item = 'kite'; G.karts[2].itemHeldFor = 1.4;
  G.karts[2].driftDir = 1; G.karts[2].driftCharge = 0.62; G.karts[2].steerVis = 0.55;
  // Pico drafting beyond the boxes; Wren leads up the sand line itself,
  // Twin Gust in her bubble. The anchor telegraph sits on Tobin, the one
  // rival clear of the item boxes — shadow, ring and gold icon all read.
  place(G, G.karts[4], base + 2500, -0.3, 0.97);
  G.karts[4].drafting = true; G.karts[4].battleMode = 'draft'; G.karts[4].battleRivalId = G.karts[2].id;
  place(G, G.karts[5], base + 2950, -0.95, 0.96);
  G.karts[5].item = 'twingust'; G.karts[5].itemHeldFor = 3.1;
  // Anchor Drop mid-fall on the leader, fired from the back of the pack.
  G.anchors.push({ targetId: G.karts[2].id, owner: G.karts[13].id, for: 0.72, total: 1.2 });
  // Pressure from behind (off-camera, but honest on the minimap).
  let back = 1500;
  for (let i = 6; i < 16; i++) {
    place(G, G.karts[i], base - back, (i % 2 ? -0.5 : 0.5), 0.92);
    back += 1400;
  }
  for (const kart of G.karts) kart.lap = 2;
  // A Seeker Kite in flight over the pack, locked onto Pico — ribbon trail
  // streaming, lock bracket painted on its victim, mid-frame.
  G.kites.push({
    z: (base + 2620) % L, x: -0.05, total: base + 2620,
    owner: G.karts[6].id, targetId: G.karts[4].id, seed: 0.37, speed: 0,
  });
  G.weave.count = 0;
  G.weave.flash = 0.9; // third crossing just landed: meter reads WEAVE x3
  G.weave.targetId = mira.id;
  G.weave.banked = 2;
  api.burst(598, 592, '#40e0ff', 26, 300, 5);
  api.burst(598, 592, '#ffd23f', 16, 240, 4);
  // Pre-age the burst so the frozen frame catches it mid-spread.
  for (const pt of G.particles) { pt.x += pt.vx * 0.34; pt.y += pt.vy * 0.34 + 46; }
}

// Grid: the real starting grid under the checkered gantry, countdown lights
// lit — tight rows, staggered lanes, eight karts in frame.
function gridShot(G, api) {
  api.setupRace(3, 1, false, false); // Harbour Lights at dusk, 100cc
  G.state = 'countdown';
  G.countdown = 1.8; // two red lights
  G.camera = 'chase';
  G.player.item = null;
}

// Cockpit: FPS item-box pickup with the Wake Gate branching off-line ahead,
// a mine's danger ring on the road and a kite locked onto a rival.
function cockpitShot(G, api) {
  api.setupRace(4, 2, false, false); // Bamboo Cut, 150cc
  G.state = 'race';
  G.camera = 'cockpit';
  G.raceTime = 83.6;
  const L = G.track.trackLength;
  const gateZ = G.track.shortcut.start * SEG_LEN;
  const side = G.track.shortcut.side;
  const base = START_Z + L + gateZ - 4300;
  const p = G.player;
  place(G, p, base, side * 0.42, 1.0);
  p.lap = 2; p.bestLap = 41.2; p.steerVis = side * 0.55; p.coins = 5;
  p.driftDir = side; p.driftCharge = 0.62;
  G.rouletteFor = 0.55; // item slot mid-spin: the pickup moment
  G.weave.count = 2;
  G.weave.targetId = G.karts[2].id;
  place(G, G.karts[2], base + 2900, side * 0.1, 0.97);
  G.karts[2].drafting = true; G.karts[2].battleMode = 'draft'; G.karts[2].battleRivalId = G.karts[1].id;
  place(G, G.karts[1], base + 5200, -side * 0.5, 0.98);
  G.karts[1].item = 'bubble'; G.karts[1].itemHeldFor = 2.6; // telegraphed in her bubble
  place(G, G.karts[3], base + 6800, side * 0.55, 0.99);
  G.karts[3].driftDir = side; G.karts[3].driftCharge = 0.9; G.karts[3].steerVis = side * 0.6;
  place(G, G.karts[4], base + 8600, -0.2, 1.0);
  place(G, G.karts[5], base + 10400, 0.3, 1.0);
  let back = 1600;
  for (let i = 6; i < 16; i++) {
    place(G, G.karts[i], base - back, (i % 2 ? -0.5 : 0.5), 0.92);
    back += 1600;
  }
  for (const kart of G.karts) kart.lap = 2;
  // A blinking Lantern Mine on the line ahead and a kite homing further up
  // the road — both items read before they can hit you, even in cockpit view.
  G.mines.push({ z: (base + 2150) % L, x: side * 0.08, owner: G.karts[2].id, seed: 0.61, age: 3 });
  G.kites.push({
    z: (base + 3650) % L, x: -side * 0.52, total: base + 3650,
    owner: G.karts[5].id, targetId: G.karts[1].id, seed: 0.73, speed: 0,
  });
  api.toast('Item box! WAKE GATE ahead — bank WEAVE ×3 to open it', 9);
  api.burst(640, 330, '#aef1ff', 40, 360, 6);
  api.burst(640, 330, '#ffffff', 20, 240, 4);
  for (const pt of G.particles) { pt.x += pt.vx * 0.3; pt.y += pt.vy * 0.3 + 40; }
}

// Finish: crossing first under confetti, standings + cc ramp on the panel.
function finishShot(G, api) {
  api.setupRace(0, 2, false, false);
  G.state = 'results';
  G.camera = 'chase';
  G.raceTime = 118.4;
  const L = G.track.trackLength;
  const finishTotal = START_Z + 3 * L;
  const p = G.player;
  place(G, p, finishTotal + 500, 0.1, 1.02);
  p.lap = 3; p.bestLap = 37.9; p.boostFor = 1.2; p.boostPower = 0.2;
  p.finished = true; p.finishTime = 118.4;
  const order = [1, 3, 2, 6, 4, 8, 5, 10, 7, 12, 9, 14, 11, 15, 13];
  order.forEach((kartId, i) => {
    const kart = G.karts[kartId];
    place(G, kart, finishTotal - 900 - i * 1300, (i % 2 ? -0.48 : 0.48), 0.94);
    kart.lap = 3;
    kart.finished = true;
    kart.finishTime = 119.1 + i * 0.9;
  });
  G.weave.banked = 4;
  G.cupPoints = 27;
  G.cupRace = 2;
  G.banner = null; // the results panel carries the headline
  api.confettiRain(240);
  // Pre-age the confetti so the frozen frame catches it mid-fall.
  for (const pt of G.particles) if (pt.confetti) pt.y = G.rng() * 720;
  // Cannon bursts from both bottom corners, caught mid-spread.
  api.burst(150, 710, '#ffd23f', 34, 520, 12, true);
  api.burst(1130, 710, '#ff4fd8', 34, 520, 12, true);
  for (const pt of G.particles) {
    if (pt.confetti && pt.y > 600) { pt.x += pt.vx * 0.42; pt.y += pt.vy * 0.42 + 90; }
  }
  // rankKarts sanity: player must be first for the panel headline.
  if (rankKarts(G.karts)[0] !== p) p.finishTime = 100;
}

// Night render-check: Neon Alley GP under lights, mid-pack like the cover, so
// fence mesh, grandstand crowd and signage can be judged on a dark circuit
// without shipping a fifth screenshot.
function nightShot(G, api) {
  api.setupRace(7, 2, false, false); // Neon Alley GP, 150cc Ember Cup
  G.state = 'race';
  G.camera = 'chase';
  G.raceTime = 52.1;
  const L = G.track.trackLength;
  const itemZ = G.track.itemRows[1] * SEG_LEN;
  const base = L + (itemZ - 2950);
  const p = G.player;
  place(G, p, base, 0.12, 1.02);
  p.lap = 2; p.bestLap = 39.6; p.item = 'slingshot'; p.coins = 4;
  G.comebackTier = 1;
  p.driftDir = 1; p.driftCharge = 0.92; p.steerVis = 0.8;
  p.boostFor = 1.2; p.boostPower = 0.24;
  const mira = G.karts[1];
  place(G, mira, base + 1380, -0.18, 0.96);
  mira.driftDir = -1; mira.driftCharge = 0.92; mira.steerVis = -0.65;
  place(G, G.karts[3], base + 1680, -0.64, 0.98);
  G.karts[3].shield = true;
  G.karts[3].item = 'mine'; G.karts[3].itemHeldFor = 2.2;
  place(G, G.karts[2], base + 1980, 0.58, 0.99);
  G.karts[2].item = 'kite'; G.karts[2].itemHeldFor = 1.4;
  G.karts[2].driftDir = 1; G.karts[2].driftCharge = 0.62; G.karts[2].steerVis = 0.55;
  place(G, G.karts[4], base + 3380, 0.04, 0.97);
  G.karts[4].drafting = true;
  place(G, G.karts[5], base + 3920, -0.78, 0.96);
  let back = 1500;
  for (let i = 6; i < 16; i++) {
    place(G, G.karts[i], base - back, (i % 2 ? -0.5 : 0.5), 0.92);
    back += 1400;
  }
  for (const kart of G.karts) kart.lap = 2;
  G.weave.count = 0;
  G.weave.flash = 0.9;
  G.weave.targetId = mira.id;
  G.weave.banked = 2;
}
