// ai.js — the 15 rivals. They are not traffic: each one runs a corner-aware
// racing line (wide entry, late apex on hairpins, unwind on exit), weaves in
// the wake of the kart ahead to bank the same boost the player banks, and
// holds items until the moment is right — shield when threatened from
// behind, mine on the racing line in a corner, kite only with a target in
// range. They also race each other: drafting in the ribbon ahead, pulling
// out to pass, blocking the inside when a rival lunges from behind. The
// rubber band is a smooth curve around the player and the pack median, so
// the field stays a pack without anyone teleporting.

import { segmentAt, clamp, MAX_SPEED, SEG_LEN, cutOpenFor } from './track.js';
import { ribbonCentre, WeaveTracker, RIBBON_LENGTH } from './wake.js';
import { surgeParams, isFinalLap } from './knockout.js';
import { coinTopSpeedFactor } from './items.js';

export function makeKart(id, driver, isPlayer) {
  return {
    id, driver, isPlayer,
    x: 0, z: 0, total: 0, speed: 0,
    steerVis: 0, driftDir: 0, driftCharge: 0,
    boostFor: 0, boostPower: 0,
    spinFor: 0, spinAngle: 0, spinDur: 1.15, mercyFor: 0,
    shield: false, cometFor: 0, gustFor: 0, magnetFor: 0, anchorFor: 0,
    coins: 0, squallFor: 0, gateFor: 0, cutKind: null,
    item: null, itemTimer: 0, itemHeldFor: 0, tripleFor: 0,
    lap: 1, finished: false, finishTime: 0, bestLap: 0, lapStart: 0,
    // Knockout state: cut at a checkpoint, koRound/koPlace lock the result,
    // koFor ages the pull-aside-and-fade afterwards.
    eliminated: false, koRound: 0, koPlace: 0, koFor: 0,
    // AI temperament, fixed per driver so rivals feel like people.
    lineBias: ((id * 37) % 100) / 100 - 0.5,
    weaveAmp: 0.25 + ((id * 53) % 100) / 100 * 0.5,
    weavePhase: id * 1.7,
    weaveDrive: ((id * 71) % 100) / 100, // how keen this rival is to weave
    weave: new WeaveTracker(),           // rivals count crossings too
    weaveBanked: 0, weaveUpgrade: false,
    itemCooldown: 4 + (id % 5),
    offroad: false,
    // Pack-battle state, rewritten every tick by updateAI. render.js reads
    // `drafting` for slipstream streaks; tests read `battleMode`.
    drafting: false, battleMode: null, battleRivalId: -1,
  };
}

// --- rubber band ---------------------------------------------------------------
// Continuous, capped, monotonic: a kart far ahead of the reference eases off
// by at most 7%, a kart far behind gains at most 10%. The tanh curve means
// small gaps barely register and the help saturates instead of growing with
// the gap, so a runaway leader is reeled in gently and nobody is handed a
// speed they did not earn. `gap` is kart minus reference, in world units.
export function rubberBandFactor(gap) {
  const t = Math.tanh(gap / 24000);
  return t >= 0 ? 1 - 0.07 * t : 1 - 0.10 * t;
}

// Median race distance of the whole field — the pack's centre of gravity.
export function packMedian(karts) {
  const totals = karts.filter((k) => !k.finished && !k.eliminated).map((k) => k.total).sort((a, b) => a - b);
  if (!totals.length) return 0;
  const mid = Math.floor(totals.length / 2);
  return totals.length % 2 ? totals[mid] : (totals[mid - 1] + totals[mid]) / 2;
}

// The band a rival actually runs: mostly around the player (that is the race
// the player feels), partly around the pack median (so the tail does not
// string out even when the player is the one running away).
export function packRubberBand(kart, playerTotal, median) {
  return rubberBandFactor(kart.total - playerTotal) * 0.65
    + rubberBandFactor(kart.total - median) * 0.35;
}

// The nearest kart ahead of / behind this one, by race distance.
function neighbours(G, kart) {
  let ahead = null, behind = null;
  for (const other of G.karts) {
    if (other === kart || other.finished || other.eliminated) continue;
    const gap = other.total - kart.total;
    if (gap > 0 && (!ahead || gap < ahead.gap)) ahead = { kart: other, gap };
    if (gap < 0 && (!behind || gap > behind.gap)) behind = { kart: other, gap };
  }
  return { ahead, behind };
}

// How crowded it is around this kart: rivals within a ribbon's length either
// way. Pack density drives weave keenness and how early rivals start
// drifting — in a pack everybody is braver and busier.
export function packDensity(G, kart) {
  let n = 0;
  for (const other of G.karts) {
    if (other === kart || other.finished || other.eliminated) continue;
    if (Math.abs(other.total - kart.total) < 6000) n += 1;
  }
  return n;
}

// Pack battles: what a rival does about the karts immediately around it,
// instead of driving its line through them. Returns a lateral target plus a
// mode, or null when the road around it is empty.
//   alongside — wheel to wheel: hold a kart's width of room, squeeze gently
//               toward the rival's lane so the pass has to be earned.
//   defend    — a rival is lunging from behind on one side: move across to
//               block that side before the corner, once, early.
//   draft     — tucked into the ribbon ahead: sit on its centreline and take
//               the slipstream (updateAI adds the speed).
//   pass      — the draft has closed the gap: pull out to the side with room
//               and go, rather than rear-ending the kart ahead.
export function packBattleTarget(G, kart) {
  if (kart.spinFor > 0 || kart.cometFor > 0) return null;
  let alongside = null, lunging = null, ahead = null;
  for (const other of G.karts) {
    if (other === kart || other.finished || other.eliminated) continue;
    const dz = other.total - kart.total;
    const dx = other.x - kart.x;
    if (Math.abs(dz) < 950 && Math.abs(dx) < 0.85 && Math.abs(dx) > 0.32) {
      if (!alongside || Math.abs(dz) < Math.abs(alongside.dz)) alongside = { kart: other, dz, dx };
    } else if (dz < -350 && dz > -2100 && Math.abs(dx) > 0.18 && Math.abs(dx) < 0.95
      && other.speed >= kart.speed * 0.97) {
      if (!lunging || dz > lunging.dz) lunging = { kart: other, dz, dx };
    }
    if (dz > 0 && (!ahead || dz < ahead.dz)) ahead = { kart: other, dz, dx };
  }
  if (alongside) {
    const side = Math.sign(kart.x - alongside.kart.x) || 1;
    return {
      x: clamp(alongside.kart.x + side * 0.5, -0.85, 0.85),
      mode: 'alongside', rivalId: alongside.kart.id, draft: false,
    };
  }
  // Defend only when the lunge is close enough to matter and there is a
  // corner coming worth defending into; on a long straight, let them come
  // and take the draft back instead.
  const cornerSoon = Math.abs(segmentAt(G.track, kart.z + 2400).curve) > 1.8;
  if (lunging && (lunging.dz > -1300 || cornerSoon)) {
    return {
      x: clamp(lunging.kart.x * 0.85, -0.8, 0.8),
      mode: 'defend', rivalId: lunging.kart.id, draft: false,
    };
  }
  if (ahead && ahead.dz > 500 && ahead.dz < 3600) {
    const centre = ribbonCentre(ahead.kart.x, ahead.dz, G.time);
    if (Math.abs(kart.x - centre) < 0.62) {
      if (ahead.dz < 1150 && kart.speed >= ahead.kart.speed * 0.98) {
        // Closed right up: pull out to whichever side has road left.
        const side = ahead.kart.x > 0.1 ? -1 : ahead.kart.x < -0.1 ? 1
          : (kart.x >= ahead.kart.x ? 1 : -1);
        return {
          x: clamp(ahead.kart.x + side * 0.66, -0.88, 0.88),
          mode: 'pass', rivalId: ahead.kart.id, draft: true,
        };
      }
      return { x: clamp(centre, -0.85, 0.85), mode: 'draft', rivalId: ahead.kart.id, draft: true };
    }
  }
  return null;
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
  // In a pack the wake is right there and everybody wants it: rivals who
  // would not bother weaving on an empty road join in when it is crowded.
  const inPack = packDensity(G, kart) >= 2;
  const keen = kart.weaveDrive < 0.25 + G.cup.aiDrift * 0.65 + (inPack ? 0.3 : 0);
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
  // Final-lap Wake Surge applies to rivals too: ×2 banks, wider ribbon.
  const surge = surgeParams(isFinalLap(kart.lap, G.laps || 3));
  kart.weave.needed = surge.weaveNeeded;
  kart.weave.halfWidth = surge.ribbonHalf;
  const result = kart.weave.update(offset, ahead.kart.id, dt);
  if (result === 'bank') {
    kart.boostFor = Math.max(kart.boostFor, 1.5);
    kart.boostPower = Math.max(kart.boostPower, 0.22);
    kart.weaveBanked += 1;
    kart.weaveUpgrade = true; // next item roll upgrades, same as the player
    kart.gateFor = 25;        // and its Wake Gate stands open, same as the player's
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
    case 'gust':
    case 'twingust': { // save it for the Gust Cut mouth, not the open road
      const cut = (G.track.shortcuts || []).find((s) => s.kind === 'gust');
      const cutZ = (cut ? cut.start : G.track.shortcut.start) * SEG_LEN;
      const toCut = ((cutZ - kart.z) % G.track.trackLength + G.track.trackLength) % G.track.trackLength;
      const reach = id === 'twingust' ? 9500 : 6500; // twin sail carries further
      return toCut < reach || kart.offroad || held > 6;
    }
    case 'slingshot': // only worth firing with a real gap to close
      return Boolean(ahead && ahead.gap > 2600 && ahead.gap < 22000) || held > 6;
    case 'squall': // drop the cloud where a follower must drive through it
      return (behind && behind.gap > -5200) || held > 8;
    case 'coins': // bank them; top speed now beats top speed later
      return held > 0.8;
    case 'comet': // charge when there is a pack ahead to charge through
      return Boolean(ahead && ahead.gap < 9500) || held > 4;
    case 'anchor': // the leader is always a valid target
    case 'magnet': // a ribbon is almost always ahead in a pack
    default:
      return true;
  }
}

// Shortcut lines, rival edition: a rival that holds the unlock for the cut
// coming up — gust sail for the Gust Cut, a banked weave for the Wake Gate,
// any boost for the Rail Ledge — peels off the road and takes the line, the
// same choice the player gets. Not every rival every lap: temperament
// decides, so the pack splits at the sign instead of queueing through it.
export function shortcutTarget(G, kart) {
  if (kart.spinFor > 0 || !G.track.shortcuts) return null;
  const keen = kart.weaveDrive < 0.74 || kart.cometFor > 0;
  if (!keen) return null;
  for (const cut of G.track.shortcuts) {
    if (!cutOpenFor(cut.kind, kart, false, isFinalLap(kart.lap, G.laps || 3))) continue; // surge: every gate open
    const startZ = cut.start * SEG_LEN;
    let toStart = (startZ - kart.z) % G.track.trackLength;
    if (toStart < 0) toStart += G.track.trackLength;
    const inCut = toStart > G.track.trackLength - cut.len * SEG_LEN;
    if (inCut || toStart < 5600) {
      return { x: cut.side * (cut.kind === 'rail' ? 1.42 : 1.48), kind: cut.kind, side: cut.side, inCut };
    }
  }
  return null;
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
  // Pack battle beats the line but not a strong corner: defending into a
  // hairpin by driving off the apex helps nobody. Drafting is the exception
  // — the ribbon is the line, so it holds even mid-corner.
  const battle = packBattleTarget(G, kart);
  kart.battleMode = battle ? battle.mode : null;
  kart.battleRivalId = battle ? battle.rivalId : -1;
  kart.drafting = Boolean(battle && battle.draft);
  if (battle && (battle.draft || Math.abs(seg.curve) < 3.6)) {
    const weight = battle.mode === 'alongside' ? 0.85 : 0.72;
    targetX = targetX * (1 - weight) + battle.x * weight;
  }
  // Avoid the player and each other at close range instead of ghosting through.
  for (const other of G.karts) {
    if (other === kart) continue;
    const dz = other.total - kart.total;
    if (dz > 0 && dz < 1500 && Math.abs(other.x - kart.x) < 0.45) {
      targetX += (kart.x <= other.x ? -0.55 : 0.55);
    }
  }
  targetX = clamp(targetX, -0.88, 0.88);
  // An open shortcut beats the line and the weave — the whole point of
  // holding the unlock — but not a wheel-to-wheel fight already joined.
  const cutLine = battle && battle.mode === 'alongside' ? null : shortcutTarget(G, kart);
  kart.cutKind = cutLine ? cutLine.kind : null;
  if (cutLine) targetX = cutLine.x;
  // Battles are steered harder than lines: a block or a pull-out that takes
  // two seconds to happen is just traffic.
  const steerRate = (battle || cutLine ? 2.1 : 1.5) * dt;
  kart.x += clamp(targetX - kart.x, -steerRate, steerRate);
  kart.steerVis = clamp((targetX - kart.x) * 2.2, -1, 1);

  // Corner speed: brake for the curve ahead, harder in higher cups they dare more.
  const curveAhead = Math.abs(segmentAt(track, kart.z + 2600).curve);
  const cornerFactor = clamp(1 - Math.max(0, curveAhead - 2.2) * 0.055, 0.62, 1);
  let top = MAX_SPEED * cup.aiSpeed * skill * cornerFactor;
  // Smooth rubber band around the player and the pack median (see
  // rubberBandFactor): the tail is helped, the leader is eased, the middle
  // is left alone to race.
  top *= packRubberBand(kart, player.total, G.packMedian ?? kart.total);
  // Slipstream: sitting in the ribbon ahead is worth real speed, which is
  // what closes the gap until the pull-out pass triggers.
  if (kart.drafting) top *= 1.05;
  if (kart.boostFor > 0) top = MAX_SPEED * (1 + kart.boostPower);
  top *= coinTopSpeedFactor(kart.coins); // Coin Cache top speed, rivals too
  if (kart.anchorFor > 0) top *= 0.45;
  if (kart.squallFor > 0) top *= 0.55;   // bogged in somebody's rain cloud
  // On a cut without its unlock the surface itself slows you, rival or not.
  const segNow = segmentAt(track, kart.z);
  const onCut = segNow.cut && Math.sign(kart.x) === segNow.cut.side && Math.abs(kart.x) > 1.0;
  const cutOpen = onCut && cutOpenFor(segNow.cut.kind, kart, false, isFinalLap(kart.lap, G.laps || 3))
    && (segNow.cut.kind !== 'rail' || Math.abs(kart.x) <= 1.82);
  if (onCut && !cutOpen && kart.gustFor <= 0 && kart.cometFor <= 0) top = Math.min(top, MAX_SPEED * 0.42);
  if (kart.spinFor > 0) top = 0;
  const accel = kart.speed < top ? MAX_SPEED * 0.34 : MAX_SPEED * 0.8;
  kart.speed += clamp(top - kart.speed, -accel * dt, accel * dt);

  // Drift show: rivals visibly drift strong corners in higher cups, and bank
  // the same mini-boost the player does. In a pack they start the slide
  // earlier and charge it faster — a battle for the apex is drifted, not
  // driven around — so pink sparks show up mid-field, not just on the player.
  const inPack = packDensity(G, kart) >= 2;
  const driftAt = inPack ? 2.5 : 3.2;
  const drifting = Math.abs(seg.curve) > driftAt && kart.speed > MAX_SPEED * 0.55 && cup.aiDrift > 0.3;
  if (drifting) {
    kart.driftDir = Math.sign(seg.curve);
    // A strong corner is only ~0.3s of peak curve at racing speed, so the
    // charge rate is set against that: a held slide through a hairpin in a
    // pack reaches pink, a brush past a kink does not.
    kart.driftCharge = Math.min(1, kart.driftCharge + dt * 2.6 * cup.aiDrift * (inPack ? 1.6 : 1));
  } else {
    if (kart.driftCharge >= 0.85) { kart.boostFor = Math.max(kart.boostFor, 1.3); kart.boostPower = 0.2; }
    else if (kart.driftCharge > 0.5) { kart.boostFor = Math.max(kart.boostFor, 0.8); kart.boostPower = 0.16; }
    kart.driftDir = 0; kart.driftCharge = 0;
  }

  // The cut genuinely skips road for rivals too — progress comes faster on
  // an open line, fastest on the Rail Ledge where the planks are narrowest.
  const cutMult = cutOpen && kart.speed > 0 ? (segNow.cut.kind === 'rail' ? 1.65 : 1.5) : 1;
  kart.total += kart.speed * dt * cutMult;
  kart.z = ((kart.total % track.trackLength) + track.trackLength) % track.trackLength;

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
    if (kart === player || kart.finished || kart.eliminated) continue;
    const gap = kart.total - player.total;
    if (gap > 500 && gap < RIBBON_LENGTH && (!best || gap < best.gap)) best = { kart, gap };
  }
  if (!best) return null;
  const centre = ribbonCentre(best.kart.x, best.gap, time);
  return { kart: best.kart, gap: best.gap, offset: player.x - centre, centre };
}
