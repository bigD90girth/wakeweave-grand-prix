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

// Cover: TPS mid-weave. Player drifting on Mira's S-ribbon centreline, WEAVE
// x3 just banked (pink sparks, boost flame, DRIFT PINK on the HUD), a
// five-kart pack ahead, the item row just past Mira, a Seeker Kite in flight
// homing on her, Sable shielded on the flank, and the Anchor Sweeper corner
// board roadside where the road bends away. Player sits 6th — mid-pack is
// where weaving happens. The ribbon swings left of Mira's lane, crosses to
// the player, then falls back left in the foreground: the S in one glance.
function coverShot(G, api) {
  api.setupRace(0, 2, false, false); // Lantern Bay, 150cc Ember Cup
  G.state = 'race';
  G.camera = 'chase';
  G.raceTime = 47.3;
  G.time = 11.98; // ribbon phase: left swing, cross at the player, left again
  const L = G.track.trackLength;
  const itemZ = G.track.itemRows[1] * SEG_LEN;
  // Lap 2, item row 2950 ahead. Sitting 400 further back keeps the pink
  // balloon fully in frame while the pack below closes up larger.
  const base = L + (itemZ - 2950);
  const p = G.player;
  place(G, p, base, 0.12, 1.04);
  p.lap = 2; p.bestLap = 38.4; p.item = 'kite';
  p.driftDir = 1; p.driftCharge = 0.92; p.steerVis = 0.8;
  p.boostFor = 1.4; p.boostPower = 0.24;
  G.itemUpgraded = true;
  // Mira ahead-left — her ribbon is the one being woven, centreline under us.
  const mira = G.karts[1];
  place(G, mira, base + 1500, -0.18, 0.96);
  mira.driftDir = -1; mira.driftCharge = 0.6; mira.steerVis = -0.5;
  // The rest of the pack ahead, staggered lanes and distances.
  // Sable and Tobin flank Mira in front of the item row; Pico and Wren read
  // through the gaps between boxes beyond it.
  place(G, G.karts[3], base + 1820, -0.62, 0.98);
  G.karts[3].shield = true;
  place(G, G.karts[2], base + 2120, 0.56, 0.99);
  place(G, G.karts[4], base + 3300, 0.02, 0.97);
  place(G, G.karts[5], base + 3850, -0.8, 0.96);
  // Pressure from behind (off-camera, but honest on the minimap).
  let back = 1500;
  for (let i = 6; i < 16; i++) {
    place(G, G.karts[i], base - back, (i % 2 ? -0.5 : 0.5), 0.92);
    back += 1400;
  }
  for (const kart of G.karts) kart.lap = 2;
  // A Seeker Kite in flight over the pack, homing on Pico — ribbon trail
  // streaming, mid-frame, clear of Mira and the corner board.
  G.kites.push({
    z: (base + 2620) % L, x: 0.44, total: base + 2620,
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
  // A blinking Lantern Mine on the line ahead and a kite homing further up
  // the road — both items read before they can hit you, even in cockpit view.
  G.mines.push({ z: (base + 2150) % L, x: side * 0.08, owner: G.karts[2].id, seed: 0.61, age: 3 });
  G.kites.push({
    z: (base + 3650) % L, x: -side * 0.52, total: base + 3650,
    owner: G.karts[5].id, targetId: G.karts[1].id, seed: 0.73, speed: 0,
  });
  api.toast('Item box! Shortcut gate ahead — Gust or WEAVE ×3 opens it', 9);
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
