// ai.js — the 15 rivals. They are not traffic: each one runs a corner-aware
// racing line (wide entry, late apex on hairpins, unwind on exit), weaves in
// the wake of the kart ahead to bank the same boost the player banks, and
// holds items until the moment is right — shield when threatened from
// behind, mine on the racing line in a corner, kite only with a target in
// range. Rubber-banding stays mild so the pack breathes, never teleports.

import { segmentAt, clamp, MAX_SPEED, SEG_LEN } from './track.js';
import { ribbonCentre, WeaveTracker, RIBBON_LENGTH } from './wake.js';

export function makeKart(id, driver, isPlayer) {
  return {
    id, driver, isPlayer,
    x: 0, z: 0, total: 0, speed: 0,
    steerVis: 0, driftDir: 0, driftCharge: 0,
    boostFor: 0, boostPower: 0,
    spinFor: 0, spinAngle: 0, spinDur: 1.15, mercyFor: 0,
    shield: false, cometFor: 0, gustFor: 0, magnetFor: 0, anchorFor: 0,
    item: null, itemTimer: 0, itemHeldFor: 0, tripleFor: 0,
    lap: 1, finished: false, finishTime: 0, bestLap: 0, lapStart: 0,
    // AI temperament, fixed per driver so rivals feel like people.
    lineBias: ((id * 37) % 100) / 100 - 0.5,
    weaveAmp: 0.25 + ((id * 53) % 100) / 100 * 0.5,
    weavePhase: id * 1.7,
    weaveDrive: ((id * 71) % 100) / 100, // how keen this rival is to weave
    weave: new WeaveTracker(),           // rivals count crossings too
    weaveBanked: 0, weaveUpgrade: false,
    itemCooldown: 4 + (id % 5),
    offroad: false,
  };
}

// The nearest kart ahead of / behind this one, by race distance.
function neighbours(G, kart) {
  let ahead = null, behind = null;
  for (const other of G.karts) {
    if (other === kart || other.finished) continue;
    const gap = other.total - kart.total;
    if (gap > 0 && (!ahead || gap < ahead.gap)) ahead = { kart: other, gap };
    if (gap < 0 && (!behind || gap > behind.gap)) behind = { kart: other, gap };
  }
  return { ahead, behind };
}

// Corner-name-aware racing line. The track knows its eight named corners;
// a rival approaching one runs the textbook shape — stay wide on entry,
// clip a late apex on hairpins (the named ones and the strongest curves),
// then unwind to the outside on exit so the next straight starts fast.
// Returns the lateral target plus which corner and phase produced it.
export function racingLineTarget(G, kart) {
  const { track } = G;
  const N = track.N;
  const mySeg = Math.floor(kart.z / SEG_LEN) % N;
  let corner = null;
  for (const segIdx of track.cornerSegs) {
    const distSegs = ((segIdx - mySeg) % N + N) % N;
    const dist = distSegs * SEG_LEN;
    if (dist < 4600 && (!corner || dist < corner.dist)) {
      const seg = track.segments[segIdx];
      corner = { name: seg.corner, curve: seg.curve, dist };
    }
  }
  if (!corner || Math.abs(corner.curve) < 1.2) {
    // Open road: shade toward the inside of whatever bend is coming.
    const mid = segmentAt(track, kart.z + 2100);
    return { x: clamp(-mid.curve * 0.13, -0.62, 0.62), corner: null, phase: 'straight' };
  }
  const apexSide = -Math.sign(corner.curve); // same convention as the base line
  const hairpin = Math.abs(corner.curve) >= 4 || /Hairpin/.test(corner.name || '');
  // Late apex on hairpins: hold the wide entry longer, turn once, late.
  const apexAt = hairpin ? 1150 : 1750;
  let x, phase;
  if (corner.dist > apexAt + 900) { x = -apexSide * 0.58; phase = 'entry'; }
  else if (corner.dist > apexAt - 900) {
    // Sweep from wide entry to a clipped apex, arriving just past apexAt.
    const t = clamp((apexAt + 900 - corner.dist) / 1200, 0, 1);
    x = -apexSide * 0.58 + (apexSide * 0.64 + apexSide * 0.58) * t;
    phase = 'apex';
  } else { x = -apexSide * 0.34; phase = 'exit'; } // unwind, use all the road
  return { x: clamp(x, -0.78, 0.78), corner: corner.name, phase, hairpin };
}

// A rival weaving in the wake ahead of it: aim for the far side of that
// kart's ribbon centreline, cross, aim back. Three crossings bank the same
// boost (and item upgrade) the player gets. The leader has nobody to weave
// behind and simply defends its line. Returns the lateral target or null.
export function rivalWeaveLine(G, kart, dt) {
  const keen = kart.weaveDrive < 0.25 + G.cup.aiDrift * 0.65;
  if (!keen || kart.spinFor > 0 || kart.cometFor > 0 || kart.boostFor > 0.4) {
    kart.weave.update(null, -1, dt);
    return null;
  }
  const { ahead } = neighbours(G, kart);
  if (!ahead || ahead.gap < 600 || ahead.gap > RIBBON_LENGTH) {
    kart.weave.update(null, -1, dt);
    return null;
  }
  const centre = ribbonCentre(ahead.kart.x, ahead.gap, G.time);
  const offset = kart.x - centre;
  const result = kart.weave.update(offset, ahead.kart.id, dt);
  if (result === 'bank') {
    kart.boostFor = Math.max(kart.boostFor, 1.5);
    kart.boostPower = Math.max(kart.boostPower, 0.22);
    kart.weaveBanked += 1;
    kart.weaveUpgrade = true; // next item roll upgrades, same as the player
  }
  // Aim across the centreline: opposite the side last confirmed, or out to
  // a side first if we have not established one yet.
  const side = kart.weave.side;
  const aim = side !== 0 ? -side : (Math.abs(offset) > 0.05 ? Math.sign(offset) : 1);
  return { x: clamp(centre + aim * 0.37, -0.85, 0.85), centre, gap: ahead.gap, targetId: ahead.kart.id };
}

// Tactical item use: a rival holds its item until the shot is worth taking,
// instead of firing on a blind timer. Every item still goes eventually —
// holding forever helps nobody — but the first choice is the smart one.
export function tacticalItemDecision(G, kart) {
  const id = kart.item;
  if (!id) return false;
  const { ahead, behind } = neighbours(G, kart);
  const held = kart.itemHeldFor || 0;
  const kiteIncoming = (G.kites || []).some((k) => k.targetId === kart.id);
  const threatenedFromBehind = kiteIncoming
    || (behind && behind.gap > -3000 && (behind.kart.item === 'kite' || behind.kart.cometFor > 0));
  const cornerAhead = Math.abs(segmentAt(G.track, kart.z + 1800).curve) > 2.4;
  switch (id) {
    case 'bubble': // shield when threatened from behind, not on pickup
    case 'triple':
      return threatenedFromBehind || held > 7;
    case 'mine': // drop it on the racing line in a corner, where followers must go
      return (cornerAhead && behind && behind.gap > -5600)
        || (behind && behind.gap > -2300)
        || held > 8;
    case 'kite': // only with a target ahead, in range, worth homing on
      return Boolean(ahead && ahead.gap > 1100 && ahead.gap < 15000);
    case 'gust': { // save it for the shortcut gate or a corner exit
      const gateZ = G.track.shortcut.start * SEG_LEN;
      const toGate = ((gateZ - kart.z) % G.track.trackLength + G.track.trackLength) % G.track.trackLength;
      return toGate < 6500 || kart.offroad || held > 5;
    }
    case 'comet': // charge when there is a pack ahead to charge through
      return Boolean(ahead && ahead.gap < 9500) || held > 4;
    case 'anchor': // the leader is always a valid target
    case 'magnet': // a ribbon is almost always ahead in a pack
    default:
      return true;
  }
}

// Advance one rival. Returns an item id when the rival decides to use one.
export function updateAI(G, kart, dt) {
  const { track, cup, player, time } = G;
  const seg = segmentAt(track, kart.z + 1400);
  const skill = kart.driver.skill;
  // Racing line first, then the weave: in a wake, crossing the centreline
  // beats the apex; in a strong corner, the corner wins.
  const line = racingLineTarget(G, kart);
  let targetX = line.x + kart.lineBias * 0.35;
  targetX += Math.sin(time * 0.55 + kart.weavePhase) * kart.weaveAmp * 0.2;
  const weaveLine = rivalWeaveLine(G, kart, dt);
  if (weaveLine && Math.abs(seg.curve) < 3.4) {
    targetX = targetX * 0.22 + weaveLine.x * 0.78;
  }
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

  // Item decisions: aggression scales how soon a rival may fire; tactics
  // decide whether this is the moment. A mine fired here lands on the
  // racing line the kart is already holding through the corner.
  kart.itemCooldown -= dt;
  kart.itemHeldFor = kart.item ? kart.itemHeldFor + dt : 0;
  if (kart.item && kart.itemCooldown <= 0 && kart.spinFor <= 0 && tacticalItemDecision(G, kart)) {
    const id = kart.item;
    kart.item = null;
    kart.itemHeldFor = 0;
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
    if (gap > 500 && gap < RIBBON_LENGTH && (!best || gap < best.gap)) best = { kart, gap };
  }
  if (!best) return null;
  const centre = ribbonCentre(best.kart.x, best.gap, time);
  return { kart: best.kart, gap: best.gap, offset: player.x - centre, centre };
}
