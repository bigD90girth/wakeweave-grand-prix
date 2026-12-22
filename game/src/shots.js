// shots.js — deterministic screenshot scenes (?shot=cover|grid|cockpit|finish).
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
  else { G.frozen = false; return; }
  api.updatePositions();
}

// Cover: TPS mid-weave. Player drifting in Mira's S-ribbon, WEAVE ×3 just
// banked (pink sparks, boost flame), item row ahead, pack around, full HUD.
function coverShot(G, api) {
  api.setupRace(0, 2, false, false); // Lantern Bay, 150cc Ember Cup
  G.state = 'race';
  G.camera = 'chase';
  G.raceTime = 47.3;
  const L = G.track.trackLength;
  const itemZ = G.track.itemRows[0] * SEG_LEN;
  const base = START_Z + L + (itemZ - 3500); // lap 2, item row 3500 ahead
  const p = G.player;
  place(G, p, base, 0.34, 1.04);
  p.lap = 2; p.bestLap = 38.4; p.item = 'kite';
  p.driftDir = 1; p.driftCharge = 0.92; p.steerVis = 0.8;
  p.boostFor = 1.4; p.boostPower = 0.24;
  G.itemUpgraded = true;
  // Mira dead ahead — her ribbon is the one being woven.
  const mira = G.karts[1];
  place(G, mira, base + 1550, -0.28, 0.96);
  mira.driftDir = -1; mira.driftCharge = 0.6; mira.steerVis = -0.5;
  // Two more ahead so the player sits 4th, offset so all three read apart.
  place(G, G.karts[3], base + 2650, 0.62, 0.98);
  place(G, G.karts[2], base + 3900, -0.55, 0.99);
  G.karts[3].shield = true;
  // Pack pressing from beside and behind.
  place(G, G.karts[4], base - 260, -0.62, 0.97);
  place(G, G.karts[5], base - 520, 0.78, 0.96);
  place(G, G.karts[6], base - 2100, -0.3, 0.95);
  place(G, G.karts[7], base - 2900, 0.35, 0.94);
  let back = 4200;
  for (let i = 8; i < 16; i++) {
    place(G, G.karts[i], base - back, (i % 2 ? -0.5 : 0.5), 0.9);
    back += 1500;
  }
  for (const kart of G.karts) kart.lap = 2;
  G.weave.count = 0;
  G.weave.flash = 0.9; // third crossing just landed: meter reads WEAVE ×3
  G.weave.targetId = mira.id;
  G.weave.banked = 2;
  api.burst(640, 470, '#40e0ff', 30, 330, 6);
  api.burst(640, 470, '#ffd23f', 18, 260, 5);
}

// Grid: 16 karts under the checkered gantry, countdown lights lit.
function gridShot(G, api) {
  api.setupRace(3, 1, false, false); // Harbour Lights at dusk, 100cc
  G.state = 'countdown';
  G.countdown = 1.8; // two red lights
  G.camera = 'chase';
  const order = [1, 3, 2, 4, 6, 0, 5, 8, 7, 10, 9, 12, 11, 14, 13, 15];
  order.forEach((kartId, slot) => {
    const kart = G.karts[kartId];
    const row = Math.floor(slot / 2);
    place(G, kart, START_Z - 600 - row * 1280, (slot % 2 === 0 ? -0.62 : 0.08) + (row % 2 ? 0.07 : -0.03), 0);
    kart.speed = 0;
  });
  G.player.item = null;
  G.player.x = 0.64;
}

// Cockpit: FPS item-box pickup with the shortcut gate off-line ahead.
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
  p.lap = 2; p.bestLap = 41.2; p.steerVis = side * 0.55;
  p.driftDir = side; p.driftCharge = 0.62;
  G.rouletteFor = 0.55; // item slot mid-spin: the pickup moment
  G.weave.count = 2;
  G.weave.targetId = G.karts[2].id;
  place(G, G.karts[2], base + 2900, side * 0.1, 0.97);
  place(G, G.karts[1], base + 5200, -side * 0.5, 0.98);
  place(G, G.karts[3], base + 6800, side * 0.55, 0.99);
  place(G, G.karts[4], base + 8600, -0.2, 1.0);
  place(G, G.karts[5], base + 10400, 0.3, 1.0);
  let back = 1600;
  for (let i = 6; i < 16; i++) {
    place(G, G.karts[i], base - back, (i % 2 ? -0.5 : 0.5), 0.92);
    back += 1600;
  }
  for (const kart of G.karts) kart.lap = 2;
  api.toast('Item box! Shortcut gate ahead — Gust or WEAVE ×3 opens it', 9);
  api.burst(640, 330, '#aef1ff', 40, 360, 6);
  api.burst(640, 330, '#ffffff', 20, 240, 4);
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
  // rankKarts sanity: player must be first for the panel headline.
  if (rankKarts(G.karts)[0] !== p) p.finishTime = 100;
}
