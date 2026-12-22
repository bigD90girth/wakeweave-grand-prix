// ai.js — the 15 rivals. Each follows a racing line (inside on corners, wide on
// entry), weaves a little so their wake ribbon is worth chasing, rubber-bands
// mildly so the pack stays a pack, and asks main.js to fire items on a timer
// scaled by the cup's aggression.

import { segmentAt, clamp, MAX_SPEED } from './track.js';
import { ribbonCentre } from './wake.js';

export function makeKart(id, driver, isPlayer) {
  return {
    id, driver, isPlayer,
    x: 0, z: 0, total: 0, speed: 0,
    steerVis: 0, driftDir: 0, driftCharge: 0,
    boostFor: 0, boostPower: 0,
    spinFor: 0, spinAngle: 0, mercyFor: 0,
    shield: false, cometFor: 0, gustFor: 0, magnetFor: 0, anchorFor: 0,
    item: null, itemTimer: 0, tripleFor: 0,
    lap: 1, finished: false, finishTime: 0, bestLap: 0, lapStart: 0,
    // AI temperament, fixed per driver so rivals feel like people.
    lineBias: ((id * 37) % 100) / 100 - 0.5,
    weaveAmp: 0.25 + ((id * 53) % 100) / 100 * 0.5,
    weavePhase: id * 1.7,
    itemCooldown: 4 + (id % 5),
    offroad: false,
  };
}

// Advance one rival. Returns an item id when the rival decides to use one.
export function updateAI(G, kart, dt) {
  const { track, cup, player, time } = G;
  const seg = segmentAt(track, kart.z + 1400);
  const skill = kart.driver.skill;
  // Racing line: apex inside, plus a personal bias and a gentle S-weave so the
  // wake ribbon behind them snakes — that snake is the game.
  let targetX = clamp(-seg.curve * 0.13, -0.62, 0.62) + kart.lineBias * 0.5;
  targetX += Math.sin(time * 0.55 + kart.weavePhase) * kart.weaveAmp * 0.42;
  // Avoid the player and each other at close range instead of ghosting through.
  for (const other of G.karts) {
    if (other === kart) continue;
    const dz = other.total - kart.total;
    if (dz > 0 && dz < 1500 && Math.abs(other.x - kart.x) < 0.45) {
      targetX += (kart.x <= other.x ? -0.55 : 0.55);
    }
  }
  targetX = clamp(targetX, -0.85, 0.85);
  const steerRate = 1.5 * dt;
  kart.x += clamp(targetX - kart.x, -steerRate, steerRate);
  kart.steerVis = clamp((targetX - kart.x) * 2.2, -1, 1);

  // Corner speed: brake for the curve ahead, harder in higher cups they dare more.
  const curveAhead = Math.abs(segmentAt(track, kart.z + 2600).curve);
  const cornerFactor = clamp(1 - Math.max(0, curveAhead - 2.2) * 0.055, 0.62, 1);
  let top = MAX_SPEED * cup.aiSpeed * skill * cornerFactor;
  // Mild rubber-banding: the pack breathes around the player, never teleports.
  const gap = kart.total - player.total;
  if (gap > 26000) top *= 0.94;
  else if (gap < -26000) top *= 1.06;
  if (kart.boostFor > 0) top = MAX_SPEED * (1 + kart.boostPower);
  if (kart.anchorFor > 0) top *= 0.45;
  if (kart.spinFor > 0) top = 0;
  const accel = kart.speed < top ? MAX_SPEED * 0.34 : MAX_SPEED * 0.8;
  kart.speed += clamp(top - kart.speed, -accel * dt, accel * dt);

  // Drift show: rivals visibly drift strong corners in higher cups, and bank
  // the same mini-boost the player does.
  const drifting = Math.abs(seg.curve) > 3.2 && kart.speed > MAX_SPEED * 0.55 && cup.aiDrift > 0.3;
  if (drifting) {
    kart.driftDir = Math.sign(seg.curve);
    kart.driftCharge = Math.min(1, kart.driftCharge + dt * 0.8 * cup.aiDrift);
  } else {
    if (kart.driftCharge > 0.5) { kart.boostFor = Math.max(kart.boostFor, 0.8); kart.boostPower = 0.16; }
    kart.driftDir = 0; kart.driftCharge = 0;
  }

  kart.total += kart.speed * dt;
  kart.z = kart.total % track.trackLength;

  // Item decisions: aggression scales how soon after picking one up they fire.
  kart.itemCooldown -= dt;
  if (kart.item && kart.itemCooldown <= 0 && kart.spinFor <= 0) {
    const id = kart.item;
    kart.item = null;
    kart.itemCooldown = (7 - cup.aiItem * 4) + (kart.id % 3);
    return id;
  }
  return null;
}

// Where the player's weave target is: nearest rival ahead inside ribbon range.
export function weaveTarget(G) {
  const { player, karts, time } = G;
  let best = null;
  for (const kart of karts) {
    if (kart === player || kart.finished) continue;
    const gap = kart.total - player.total;
    if (gap > 500 && gap < 5200 && (!best || gap < best.gap)) best = { kart, gap };
  }
  if (!best) return null;
  const centre = ribbonCentre(best.kart.x, best.gap, time);
  return { kart: best.kart, gap: best.gap, offset: player.x - centre, centre };
}
