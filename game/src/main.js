// main.js — WAKEWEAVE GRAND PRIX. State machine (title → cup → circuit →
// countdown → race → results), the player kart's physics (drift, boost, wake
// weaving, shortcuts), item effects, collisions, laps and finishing.
// Rendering lives in render.js/hud.js; rivals think in ai.js.

import { CUPS, CIRCUITS, DRIVERS } from './cups.js';
import { buildTrack, segmentAt, clamp, SEG_LEN, MAX_SPEED, seededRng, cutOpenFor, shortcutName } from './track.js';
import { makeKart, updateAI, weaveTarget, packMedian } from './ai.js';
import { WeaveTracker, WEAVE_NEEDED } from './wake.js';
import { rollItem, itemById, comebackTier, slingshotBoost, COIN_MAX, coinTopSpeedFactor, ANCHOR_DELAY } from './items.js';
import { driftTier, rankKarts, ordinal } from './kart.js';
import { drawScene } from './render.js';
import { drawHUD, drawCountdown, drawTitle, drawCupSelect, drawCircuitSelect, drawResults, drawPause } from './hud.js';
import { Input } from './input.js';
import { GameAudio } from './audio.js';
import { setupShot } from './shots.js';
import {
  knockoutSchedule, checkpointDistance, nextCheckpoint, computeCut,
  surgeParams, isFinalLap,
} from './knockout.js';

const W = 1280, H = 800;
const START_Z = 6 * SEG_LEN; // gantry segment
const canvas = document.getElementById('game');
canvas.width = W; canvas.height = H;
const ctx = canvas.getContext('2d');
const status = document.getElementById('status');
window.addEventListener('error', (e) => { status.textContent = 'ERROR: ' + e.message; document.title = 'ERROR: ' + e.message; });

const G = {
  state: 'title', prevState: null, showHelp: false,
  time: 0, raceTime: 0, countdown: 0, laps: 3,
  cup: CUPS[0], cupIndex: 0, circuitIndex: 0, reversed: false,
  track: null, karts: [], player: null,
  weave: new WeaveTracker(),
  mines: [], kites: [], squalls: [], anchors: [], particles: [],
  comebackTier: 0,
  buttons: [], mouse: { x: 0, y: 0 },
  camera: 'chase', skyOffset: 0, flashRed: 0,
  banner: null, toast: null, rouletteFor: 0, itemUpgraded: false,
  playerPosition: 8, kartsAhead: null,
  cupPoints: 0, cupRace: 1, gateOpen: false, shortcutToasted: false,
  rocketCharge: 0, beeped: 4, finishTimer: -1, frozen: false, demo: true,
  // Knockout checkpoints (default on, toggleable on circuit select) and the
  // final-lap Wake Surge. ko.done counts checkpoints already cut.
  knockout: true, surge: false, koOutTimer: -1,
  ko: { active: false, schedule: [], done: 0, survivors: 16, lastCut: null },
  rng: seededRng(20261222),
};
const audio = new GameAudio();
const input = new Input(canvas, (e) => {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
});

// --- race setup ------------------------------------------------------------------
function setupRace(circuitIndex, cupIndex, reversed, demo = false) {
  G.circuitIndex = circuitIndex;
  G.cupIndex = cupIndex;
  G.cup = CUPS[cupIndex];
  G.reversed = reversed;
  G.track = buildTrack(CIRCUITS[circuitIndex], circuitIndex, reversed);
  G.mines = []; G.kites = []; G.squalls = []; G.anchors = []; G.particles = [];
  G.weave.reset();
  G.raceTime = 0; G.rouletteFor = 0; G.itemUpgraded = false; G.comebackTier = 0;
  G.gateOpen = false; G.shortcutToasted = false; G.finishTimer = -1;
  G.surge = false; G.koOutTimer = -1;
  // The demo race behind the menus never cuts anyone; a real race does.
  G.ko = {
    active: G.knockout && !demo,
    schedule: knockoutSchedule(G.laps, DRIVERS.length),
    done: 0, survivors: DRIVERS.length, lastCut: null,
  };
  G.banner = null; G.toast = null; G.demo = demo;
  // Grid: two abreast behind the gantry, player starting 8th with a pack to weave.
  const order = DRIVERS.map((_, i) => i).filter((i) => i !== 0);
  G.karts = DRIVERS.map((driver, i) => makeKart(i, driver, i === 0));
  G.player = G.karts[0];
  const slots = [...order.slice(0, 7), 0, ...order.slice(7)];
  slots.forEach((kartId, slot) => {
    const kart = G.karts[kartId];
    const row = Math.floor(slot / 2);
    kart.total = START_Z - 700 - row * 900;
    kart.z = ((kart.total % G.track.trackLength) + G.track.trackLength) % G.track.trackLength;
    // Staggered lanes so each row can see past the one in front.
    kart.x = (slot % 2 === 0 ? -0.48 : 0.48) + (row % 2 ? 0.1 : -0.1);
    kart.lap = 1; kart.lapStart = 0;
  });
  updatePositions();
}

function startCountdown() {
  setupRace(G.circuitIndex, G.cupIndex, G.reversed, false);
  G.state = 'countdown';
  G.countdown = 3.6;
  G.beeped = 4;
  G.rocketCharge = 0;
  status.textContent = `Race starting: ${G.track.circuit.name}, ${G.cup.cc}cc.`;
}

function banner(text, sub = '', colour = '#ffd23f', size = 64, dur = 2.2) {
  G.banner = { text, sub, colour, size, for: dur };
}
function toast(text, dur = 2.4) { G.toast = { text, for: dur }; }

function burst(x, y, colour, n = 26, speed = 260, size = 5, confetti = false) {
  for (let i = 0; i < n; i++) {
    const a = G.rng() * Math.PI * 2, v = speed * (0.3 + G.rng() * 0.9);
    G.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120,
      life: 0.7 + G.rng() * 0.8, maxLife: 1.5, colour, size: size * (0.6 + G.rng()),
      rot: G.rng() * 6, vr: (G.rng() - 0.5) * 12, confetti,
    });
  }
}
function confettiRain(n = 160) {
  const colours = ['#ffd23f', '#ff4fd8', '#4cc9f0', '#80ed99', '#ff7a3c', '#ffffff'];
  for (let i = 0; i < n; i++) {
    G.particles.push({
      x: G.rng() * W, y: -30 - G.rng() * 320,
      vx: (G.rng() - 0.5) * 90, vy: 130 + G.rng() * 190,
      life: 2.6 + G.rng() * 1.6, maxLife: 4.2,
      colour: colours[i % colours.length], size: 9 + G.rng() * 8,
      rot: G.rng() * 6, vr: (G.rng() - 0.5) * 14, confetti: true,
    });
  }
}

// --- items -------------------------------------------------------------------------
function useItem(kart, id) {
  const ranked = rankKarts(G.karts);
  const pos = ranked.indexOf(kart) + 1;
  if (kart === G.player) { audio.itemUse(); G.comebackTier = 0; }
  switch (id) {
    case 'mine':
      G.mines.push({ z: wrapZ(kart.z - 900), x: kart.x, owner: kart.id, seed: G.rng(), age: 0 });
      break;
    case 'triple':
      kart.tripleFor = 9;
      break;
    case 'kite': {
      const target = ranked[pos - 2] || ranked[0];
      G.kites.push({ z: wrapZ(kart.z + 700), x: kart.x, total: kart.total + 700, owner: kart.id, targetId: target.id, seed: G.rng(), speed: MAX_SPEED * 1.22 });
      if (target === G.player) toast('Seeker Kite incoming — shield or swerve!');
      break;
    }
    case 'gust':
      kart.gustFor = 2.4; kart.boostFor = Math.max(kart.boostFor, 1.5); kart.boostPower = 0.2;
      if (kart === G.player) { audio.boost(); toast('Gust Sail! Off-road is free — take the Gust Cut!'); }
      break;
    case 'twingust':
      kart.gustFor = 4.8; kart.boostFor = Math.max(kart.boostFor, 2.6); kart.boostPower = 0.22;
      if (kart === G.player) { audio.boost(); toast('Twin Gust! Double sail — the long cut is yours!'); }
      break;
    case 'slingshot': {
      const aheadKart = ranked[pos - 2];
      const gap = aheadKart ? aheadKart.total - kart.total : 0;
      const boost = slingshotBoost(gap);
      kart.boostFor = Math.max(kart.boostFor, boost.duration);
      kart.boostPower = Math.max(kart.boostPower, boost.power);
      if (kart === G.player) { audio.boost(); toast(`Slingshot Band! ${Math.round(gap / 55)}m of gap, converted to speed.`); }
      break;
    }
    case 'squall':
      G.squalls.push({ z: wrapZ(kart.z - 1100), x: kart.x, owner: kart.id, seed: G.rng(), age: 0 });
      if (kart === G.player) toast('Squall Cloud dropped — followers get bogged down.');
      break;
    case 'coins':
      kart.coins = Math.min(COIN_MAX, (kart.coins || 0) + 3);
      if (kart === G.player) toast(`Coin Cache! ${kart.coins} coins — top speed up.`);
      break;
    case 'bubble':
      kart.shield = true;
      break;
    case 'anchor': {
      // The shadow falls first: ANCHOR_DELAY seconds of growing shadow and
      // shrinking ring on the leader before the slow actually lands.
      const leader = ranked[0];
      if (leader && leader !== kart) {
        G.anchors.push({ targetId: leader.id, owner: kart.id, for: ANCHOR_DELAY, total: ANCHOR_DELAY });
        if (leader === G.player) { toast('Anchor shadow on you — it is falling!'); G.flashRed = 0.25; }
        else if (kart === G.player) toast(`Anchor falling on ${leader.driver.name} — watch the shadow!`);
      }
      break;
    }
    case 'comet':
      kart.cometFor = 3.6; kart.boostFor = Math.max(kart.boostFor, 3.4); kart.boostPower = 0.34;
      if (kart === G.player) { audio.boost(); banner('COMET!', 'Invincible — charge through the pack', '#ff4fd8', 72, 1.6); }
      break;
    case 'magnet':
      kart.magnetFor = 4.5;
      if (kart === G.player) toast('Wake Magnet: pulled into the nearest ribbon');
      break;
  }
}
function wrapZ(z) {
  const L = G.track.trackLength;
  return ((z % L) + L) % L;
}

function hitKart(kart, cause) {
  if (kart.eliminated) return false; // already cut: out of the race, out of the fight
  if (kart.cometFor > 0 || kart.mercyFor > 0 || kart.spinFor > 0) return false;
  if (kart.shield) {
    kart.shield = false;
    kart.mercyFor = 1.6;
    if (kart === G.player) { audio.shieldPop(); toast('Bubble Shield blocked it!'); burst(W / 2, H - 260, '#aef1ff', 30, 300, 6); }
    return true;
  }
  if (kart.tripleFor > 0) {
    kart.tripleFor = Math.max(0, kart.tripleFor - 3);
    kart.mercyFor = 1.2;
    if (kart === G.player) toast('A lantern took the hit for you!');
    return true;
  }
  kart.spinFor = 1.15;
  kart.spinDur = 1.15;
  kart.spinAngle = 0;
  kart.coins = Math.max(0, (kart.coins || 0) - 3); // a spin spills three coins
  kart.speed *= 0.22;
  kart.driftDir = 0; kart.driftCharge = 0;
  kart.mercyFor = 2.4;
  if (kart === G.player) {
    audio.hit(); G.flashRed = 0.4;
    banner('SPUN OUT!', cause, '#ff5964', 58, 1.3);
  }
  return true;
}

// --- per-tick updates ---------------------------------------------------------------
function updatePositions() {
  const ranked = rankKarts(G.karts);
  G.playerPosition = ranked.indexOf(G.player) + 1;
  G.kartsAhead = G.playerPosition > 1 ? ranked[G.playerPosition - 2] : null;
}

function updatePlayer(dt) {
  const p = G.player;
  const drive = input.drive();
  const seg = segmentAt(G.track, p.z);
  const speedRatio = p.speed / MAX_SPEED;
  const ccTop = 0.93 + (G.cup.cc - 50) / 150 * 0.13; // 50cc 0.93 → 200cc 1.06

  // Steering and drift.
  const steerPower = 2.35 * Math.min(1, speedRatio * 2.2 + 0.12);
  if (p.spinFor > 0) {
    p.steerVis = 0;
  } else if (drive.drift && drive.steer !== 0 && speedRatio > 0.42 && p.driftDir === 0) {
    p.driftDir = drive.steer;
    p.driftCharge = 0.02;
  }
  if (p.driftDir !== 0) {
    if (!drive.drift || speedRatio < 0.3 || p.spinFor > 0) {
      const tier = driftTier(p.driftCharge);
      if (tier.boost > 0 && p.spinFor <= 0) {
        p.boostFor = Math.max(p.boostFor, tier.boost);
        p.boostPower = 0.13 + tier.tier * 0.05;
        audio.boost();
        burst(W / 2, H - 90, tier.colour, 20, 220, 5);
      }
      p.driftDir = 0; p.driftCharge = 0;
    } else {
      const inWake = G.weave.targetId >= 0;
      p.driftCharge = Math.min(1, p.driftCharge + dt * 0.52 * (inWake ? 1.55 : 1));
      // Drift steering: lean into the slide, counter-steer to tighten/widen.
      const driftSteer = p.driftDir * 1.15 + drive.steer * 0.75;
      p.x += driftSteer * steerPower * dt * 0.82;
      p.steerVis = clamp(drive.steer + p.driftDir * 0.5, -1, 1);
    }
  }
  if (p.driftDir === 0 && p.spinFor <= 0) {
    p.x += drive.steer * steerPower * dt;
    p.steerVis += (drive.steer - p.steerVis) * Math.min(1, dt * 10);
  }
  // Centrifugal push out of corners.
  p.x -= speedRatio * seg.curve * dt * 0.62;
  // Wake Magnet pulls toward the ribbon centreline.
  if (p.magnetFor > 0) {
    const target = weaveTarget(G);
    if (target) p.x += clamp(target.centre - p.x, -dt * 1.6, dt * 1.6);
  }
  p.x = clamp(p.x, -2.45, 2.45);

  // Speed.
  let top = MAX_SPEED * ccTop;
  if (p.boostFor > 0) top = MAX_SPEED * (ccTop + p.boostPower);
  top *= coinTopSpeedFactor(p.coins);
  if (p.anchorFor > 0) top *= 0.42;
  if (p.squallFor > 0) top *= 0.55;
  const onRoad = Math.abs(p.x) <= 1.02;
  // Three lines, three unlocks. On the Rail Ledge the planks are narrow:
  // stray past |x| 1.82 and you have fallen off into the rough.
  const cut = seg.cut;
  const inShortcut = Boolean(cut && Math.sign(p.x) === cut.side && Math.abs(p.x) > 1.0);
  const shortcutOpen = inShortcut && cutOpenFor(cut.kind, p, G.gateOpen, G.surge)
    && (cut.kind !== 'rail' || Math.abs(p.x) <= 1.82);
  p.cutKind = inShortcut ? cut.kind : null;
  p.offroad = !onRoad && !shortcutOpen;
  if (p.offroad && p.gustFor <= 0 && p.cometFor <= 0) top = Math.min(top, MAX_SPEED * 0.42);
  if (p.spinFor > 0) top = 0;
  if (drive.accelerate && p.spinFor <= 0) {
    p.speed += MAX_SPEED * 0.36 * dt * (p.speed < top ? 1 : 0);
    if (p.speed > top) p.speed = Math.max(top, p.speed - MAX_SPEED * 0.5 * dt);
  } else if (drive.brake) {
    p.speed -= MAX_SPEED * 0.85 * dt;
  } else {
    p.speed -= MAX_SPEED * 0.16 * dt; // engine braking / drag
  }
  if (p.speed > top && !drive.accelerate) p.speed = Math.max(top, p.speed - MAX_SPEED * 0.55 * dt);
  p.speed = clamp(p.speed, -MAX_SPEED * 0.12, MAX_SPEED * 1.45);

  // Advance. An open cut genuinely skips road: progress comes faster, and
  // fastest on the Rail Ledge where the line is narrowest.
  let advance = p.speed * dt;
  if (inShortcut && shortcutOpen && p.speed > 0) {
    advance *= cut.kind === 'rail' ? 1.65 : 1.5;
    if (!G.shortcutToasted) {
      G.shortcutToasted = true;
      toast(`${shortcutName(cut.kind)}! The line is paying off.`);
    }
    if (G.rng() < 0.5) burst(W / 2 + (G.rng() - 0.5) * 260, H - 60, '#c9a06a', 3, 140, 5);
  }
  const prevTotal = p.total;
  p.total += advance;
  p.z = wrapZ(p.total);

  // Boost pads.
  if (seg.boostPad && Math.abs(p.x - seg.boostPad) < 0.3 && p.speed > MAX_SPEED * 0.3) {
    if (p.boostFor < 0.5) { audio.boost(); toast('Boost pad!'); }
    p.boostFor = Math.max(p.boostFor, 0.9); p.boostPower = Math.max(p.boostPower, 0.18);
  }

  // Item rows.
  if (seg.itemRow && !p.item && G.rouletteFor <= 0) {
    for (const lane of [-0.66, -0.22, 0.22, 0.66]) {
      if (Math.abs(p.x - lane) < 0.3) {
        G.rouletteFor = 0.9;
        // The box breaks: cyan shards and white sparks off the pickup point.
        burst(W / 2, H - 300, '#4cc9f0', 22, 340, 11, true);
        burst(W / 2, H - 300, '#aef1ff', 30, 320, 6);
        burst(W / 2, H - 300, '#ffffff', 14, 230, 4);
        break;
      }
    }
  }
  if (G.rouletteFor > 0) {
    G.rouletteFor -= dt;
    if (G.rouletteFor <= 0) {
      // Position AND gap: stranded off the back, the table itself helps.
      const gap = G.kartsAhead ? G.kartsAhead.total - p.total : 0;
      G.comebackTier = comebackTier(G.playerPosition, gap);
      p.item = rollItem(G.playerPosition, G.rng, G.itemUpgraded, gap);
      audio.itemGet();
      toast(`${itemById(p.item).name} — ${itemById(p.item).blurb} (E)`);
      G.itemUpgraded = false;
    }
  }

  // The Wake Weave itself. In the final-lap surge the ribbon forgives more
  // and two crossings bank instead of three.
  const surge = surgeParams(G.surge);
  G.weave.needed = surge.weaveNeeded;
  G.weave.halfWidth = surge.ribbonHalf;
  const target = weaveTarget(G);
  const inRibbon = target && Math.abs(target.offset) <= (G.surge ? 0.85 : 0.62) && p.speed > MAX_SPEED * 0.35;
  const result = G.weave.update(inRibbon ? target.offset : null, target ? target.kart.id : -1, dt);
  if (result === 'cross') {
    audio.weaveCross(G.weave.count);
    burst(W / 2, H - 330, '#40e0ff', 18, 240, 5);
  } else if (result === 'bank') {
    audio.weaveBank();
    p.boostFor = Math.max(p.boostFor, 1.7);
    p.boostPower = Math.max(p.boostPower, 0.24);
    G.itemUpgraded = true;
    G.gateOpen = true;
    banner(`WEAVE ×${surge.weaveNeeded} BANKED!`, 'Boost + upgraded item + WAKE GATE open', '#40e0ff', 56, 1.8);
    burst(W / 2, H - 320, '#40e0ff', 46, 380, 6);
    burst(W / 2, H - 320, '#ffd23f', 30, 300, 5);
  }

  checkLap(p, prevTotal);
  tickTimers(p, dt);
}

function checkLap(kart, prevTotal) {
  const L = G.track.trackLength;
  const lapBefore = Math.floor((prevTotal - START_Z) / L);
  const lapAfter = Math.floor((kart.total - START_Z) / L);
  if (lapAfter > lapBefore && kart.total > START_Z) {
    kart.lap = lapAfter + 1;
    if (kart === G.player && !G.demo) {
      const lapTime = G.raceTime - kart.lapStart;
      if (lapAfter >= 1 && (kart.bestLap === 0 || lapTime < kart.bestLap)) kart.bestLap = lapTime;
      kart.lapStart = G.raceTime;
      G.gateOpen = false;
      G.shortcutToasted = false;
      if (kart.lap === G.laps) {
        // The transformation: wakes surge, ×2 banks, every gate open.
        G.surge = true;
        G.gateOpen = true;
        banner('FINAL LAP — WAKE SURGE!', 'Weave ×2 banks · every gate open', '#40e0ff', 60, 2.6);
        audio.lap(true);
      }
      else if (kart.lap <= G.laps) { banner(`LAP ${kart.lap}`, formatLap(lapTime), '#ffffff', 56, 1.6); audio.lap(false); }
    }
  }
  if (!kart.finished && !kart.eliminated && kart.total >= START_Z + G.laps * L) {
    kart.finished = true;
    kart.finishTime = G.raceTime;
    if (kart === G.player && !G.demo && G.finishTimer < 0) {
      G.finishTimer = 1.6;
      const pos = rankKarts(G.karts).indexOf(kart) + 1;
      banner(pos === 1 ? 'FINISH — 1ST!' : `FINISH — ${ordinal(pos).toUpperCase()}`, '', '#ffd23f', 80, 2.4);
      audio.fanfare();
      confettiRain(pos <= 3 ? 220 : 110);
      // Cannons either side of the gantry fire with the rain.
      burst(150, H - 90, '#ffd23f', 42, 520, 12, true);
      burst(W - 150, H - 90, '#ff4fd8', 42, 520, 12, true);
      burst(150, H - 90, '#4cc9f0', 26, 430, 10, true);
      burst(W - 150, H - 90, '#80ed99', 26, 430, 10, true);
    }
  }
}
function formatLap(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `lap ${m}:${s.toFixed(1).padStart(4, '0')}`;
}

function tickTimers(kart, dt) {
  for (const key of ['boostFor', 'spinFor', 'mercyFor', 'cometFor', 'gustFor', 'magnetFor', 'anchorFor', 'tripleFor', 'squallFor', 'gateFor']) {
    if (kart[key] > 0) kart[key] -= dt;
  }
  // A spin-out is exactly one full turn, easing out as it ends — for the
  // player and every rival, driven from the same clock.
  if (kart.spinFor > 0) {
    const t = 1 - kart.spinFor / (kart.spinDur || 1.15);
    kart.spinAngle = (t * t * (3 - 2 * t)) * Math.PI * 2;
  } else if (kart.spinAngle !== 0) {
    kart.spinAngle = 0;
  }
}

// --- knockout checkpoints ---------------------------------------------------------
// The cut is taken by live ranking at the moment the leader reaches the
// checkpoint distance. Eliminated rivals slow, pull aside and fade with a ✕
// over the kart; an eliminated player gets the banner, a breath, then the
// results at the place the cut locked in.
function checkKnockout() {
  if (!G.ko.active || G.state !== 'race') return;
  const cp = nextCheckpoint(G.ko.schedule, G.ko.done);
  if (!cp) return;
  const ranked = rankKarts(G.karts);
  const leader = ranked.find((k) => !k.eliminated && !k.finished);
  if (!leader) return;
  if (leader.total < checkpointDistance(cp, START_Z, G.track.trackLength)) return;
  const alive = ranked.filter((k) => !k.eliminated && !k.finished);
  const { survivors, eliminated } = computeCut(alive, cp.survive);
  eliminated.forEach((kart, i) => {
    kart.eliminated = true;
    kart.koRound = cp.index + 1;
    kart.koPlace = cp.survive + i + 1;
    kart.koFor = 0;
    kart.item = null;
    kart.boostFor = 0; kart.driftDir = 0; kart.driftCharge = 0;
  });
  G.ko.done += 1;
  G.ko.survivors = survivors.length;
  G.ko.lastCut = { checkpoint: cp, eliminated: eliminated.map((k) => k.driver.name) };
  updatePositions();
  const playerCut = eliminated.includes(G.player);
  if (playerCut) {
    banner(`KNOCKED OUT — ${ordinal(G.player.koPlace).toUpperCase()}`,
      `Checkpoint cut · ${cp.survive} survive`, '#ff5964', 62, 2.6);
    audio.hit();
    G.flashRed = 0.35;
    G.koOutTimer = 2.6;
  } else {
    banner(`CHECKPOINT — ${eliminated.length} CUT!`,
      `${cp.survive} SURVIVE · cut: ${eliminated.map((k) => k.driver.name).join(', ')} · you are ${ordinal(G.playerPosition)}`,
      '#ff5964', 60, 2.6);
    audio.lap(false);
    burst(W / 2, 210, '#ff5964', 34, 320, 6);
  }
  status.textContent = `Checkpoint: ${eliminated.length} cut, ${cp.survive} survive.`;
}

// A cut kart coasts out of the way: speed bleeds off, it pulls to the verge
// on its own side of the road, and render.js fades it under a ✕ marker.
function updateEliminated(kart, dt) {
  kart.koFor += dt;
  const coast = MAX_SPEED * 0.22;
  kart.speed += clamp(coast - kart.speed, -MAX_SPEED * 0.5 * dt, MAX_SPEED * 0.2 * dt);
  const verge = (kart.x >= 0 ? 1 : -1) * 1.95;
  kart.x += clamp(verge - kart.x, -dt * 0.9, dt * 0.9);
  kart.steerVis = clamp((verge - kart.x) * 1.5, -1, 1);
  kart.total += kart.speed * dt;
  kart.z = wrapZ(kart.total);
  tickTimers(kart, dt);
}

// Shared results finalisation: survivors still racing get projected finish
// times; eliminated karts keep the place their cut locked in.
function finalizeResults() {
  for (const kart of G.karts) {
    if (!kart.finished && !kart.eliminated) {
      const remain = START_Z + G.laps * G.track.trackLength - kart.total;
      kart.finishTime = G.raceTime + remain / Math.max(MAX_SPEED * 0.5, kart.speed);
      kart.finished = true;
    }
  }
  const pos = rankKarts(G.karts).indexOf(G.player) + 1;
  G.cupPoints += [15, 12, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 0, 0][pos - 1];
  G.state = 'results';
  status.textContent = G.player.eliminated
    ? `Knocked out ${ordinal(pos)} of 16.`
    : `Finished ${ordinal(pos)} of 16.`;
}

function updateWorld(dt) {
  // One median per tick for the rivals' rubber band, not one per rival.
  G.packMedian = packMedian(G.karts);
  G.surge = isFinalLap(G.player.lap, G.laps) && !G.player.eliminated;
  // Rivals (and the player kart in demo mode).
  for (const kart of G.karts) {
    if (kart.eliminated && kart !== G.player) { updateEliminated(kart, dt); continue; }
    if (kart === G.player && !G.demo) continue;
    const prevTotal = kart.total;
    const use = updateAI(G, kart, dt);
    if (use) useItem(kart, use);
    // Rival item pickup on item rows.
    const seg = segmentAt(G.track, kart.z);
    if (seg.itemRow && !kart.item && G.rng() < dt * 2.2) {
      const ranked = rankKarts(G.karts);
      const pos = ranked.indexOf(kart) + 1;
      const gap = pos > 1 ? ranked[pos - 2].total - kart.total : 0;
      kart.item = rollItem(pos, G.rng, kart.weaveUpgrade, gap);
      kart.weaveUpgrade = false;
      kart.itemHeldFor = 0;
      kart.itemCooldown = Math.max(kart.itemCooldown, 2.5 - G.cup.aiItem * 1.4);
    }
    checkLap(kart, prevTotal);
    tickTimers(kart, dt);
  }
  if (!G.demo && G.state === 'race') updatePlayer(dt);

  // Mines.
  for (const mine of G.mines) mine.age += dt;
  G.mines = G.mines.filter((mine) => {
    if (mine.age > 26) return false;
    for (const kart of G.karts) {
      if (kart.id === mine.owner && mine.age < 1.2) continue;
      const dz = Math.abs(((kart.z - mine.z + G.track.trackLength * 1.5) % G.track.trackLength) - G.track.trackLength / 2);
      if (dz < 420 && Math.abs(kart.x - mine.x) < 0.34 && kart.speed > MAX_SPEED * 0.15) {
        if (hitKart(kart, 'Lantern Mine!')) return false;
      }
    }
    return true;
  });
  // Kites home on their target.
  G.kites = G.kites.filter((kite) => {
    const target = G.karts[kite.targetId];
    kite.total += kite.speed * dt;
    kite.z = wrapZ(kite.total);
    kite.x += clamp(target.x - kite.x, -dt * 2.4, dt * 2.4);
    if (kite.total >= target.total - 200) {
      hitKart(target, 'Seeker Kite!');
      return false;
    }
    if (kite.total - G.player.total > G.track.trackLength * 0.6) return false;
    return true;
  });
  // Anchors fall: the telegraph runs down, then the slow lands.
  G.anchors = G.anchors.filter((anchor) => {
    anchor.for -= dt;
    if (anchor.for > 0) return true;
    const leader = G.karts[anchor.targetId];
    if (leader && !leader.finished) {
      leader.anchorFor = 2.6;
      if (leader === G.player) { toast('Anchor landed — you are slowed!'); G.flashRed = 0.35; }
    }
    return false;
  });
  // Squall clouds bog down whoever drives through — a slow, never a spin,
  // so it stays a tool and not a second mine. The dropper is immune briefly.
  for (const squall of G.squalls) squall.age += dt;
  G.squalls = G.squalls.filter((squall) => {
    if (squall.age > 9) return false;
    for (const kart of G.karts) {
      if (kart.id === squall.owner && squall.age < 1.6) continue;
      const dz = Math.abs(((kart.z - squall.z + G.track.trackLength * 1.5) % G.track.trackLength) - G.track.trackLength / 2);
      if (dz < 700 && Math.abs(kart.x - squall.x) < 0.58 && kart.speed > MAX_SPEED * 0.15) {
        kart.squallFor = Math.max(kart.squallFor, 0.4);
      }
    }
    return true;
  });
  // Kart-to-kart contact: push apart, match speed, comet spins rivals.
  for (let i = 0; i < G.karts.length; i++) {
    for (let j = i + 1; j < G.karts.length; j++) {
      const a = G.karts[i], b = G.karts[j];
      if (a.eliminated || b.eliminated) continue;
      const dz = a.total - b.total;
      if (Math.abs(dz) < 780 && Math.abs(a.x - b.x) < 0.44) {
        const push = (0.44 - Math.abs(a.x - b.x)) * 0.5 * Math.sign(a.x - b.x || 1);
        a.x = clamp(a.x + push, -2.45, 2.45);
        b.x = clamp(b.x - push, -2.45, 2.45);
        if (a.cometFor > 0 && dz < 0) hitKart(b, 'Comet charge!');
        if (b.cometFor > 0 && dz > 0) hitKart(a, 'Comet charge!');
        const behind = dz < 0 ? a : b, ahead = dz < 0 ? b : a;
        if (behind.speed > ahead.speed && behind.cometFor <= 0) behind.speed = Math.max(ahead.speed * 0.96, behind.speed - MAX_SPEED * dt * 1.4);
      }
    }
  }
  updatePositions();
  checkKnockout();
}

// --- actions from menus / keys --------------------------------------------------------
function doAction(action) {
  audio.ensure(); audio.click();
  if (action === 'toCups') { G.state = 'cups'; G.showHelp = false; }
  else if (action === 'toTitle') { setupRace(0, 1, false, true); G.state = 'title'; G.showHelp = false; }
  else if (action === 'toHelp') G.showHelp = true;
  else if (action === 'closeHelp') G.showHelp = false;
  else if (action.startsWith('cup:')) {
    G.cupIndex = Number(action.slice(4));
    G.cup = CUPS[G.cupIndex];
    G.cupPoints = 0; G.cupRace = 1;
    G.state = 'circuits';
  } else if (action.startsWith('circuit:')) {
    G.circuitIndex = Number(action.slice(8));
    startCountdown();
  } else if (action === 'toggleDir') G.reversed = !G.reversed;
  else if (action === 'toggleKnockout') { G.knockout = !G.knockout; toast(G.knockout ? 'Knockout checkpoints ON — 16→12→8→4' : 'Knockout OFF — plain 3-lap race'); }
  else if (action === 'nextRace') {
    if (G.cupRace < 4) {
      G.cupRace += 1;
      const cupCircuits = CIRCUITS.map((c, i) => [c, i]).filter(([c]) => c.cup === G.cupIndex).map(([, i]) => i);
      G.circuitIndex = cupCircuits[(G.cupRace - 1) % cupCircuits.length];
      G.reversed = G.cupRace % 2 === 0;
      startCountdown();
    } else {
      G.state = 'cups';
    }
  } else if (action === 'resume') G.state = 'race';
  else if (action === 'restart') startCountdown();
}

function handleTaps() {
  const taps = input.drainTaps();
  const click = input.takeClick();
  G.mouse = input.mouse;
  for (const code of taps) {
    audio.ensure();
    if (code === 'KeyM') { audio.muted = !audio.muted; toast(audio.muted ? 'Muted' : 'Sound on'); }
    if (G.state === 'race') {
      if (code === 'KeyC') { G.camera = G.camera === 'chase' ? 'cockpit' : 'chase'; toast(G.camera === 'cockpit' ? 'Cockpit camera' : 'Chase camera'); }
      if ((code === 'KeyE' || code === 'Enter') && G.player.item) {
        const id = G.player.item; G.player.item = null; useItem(G.player, id);
      }
      if (code === 'Escape' || code === 'KeyP') G.state = 'paused';
    } else if (G.state === 'paused' && (code === 'Escape' || code === 'KeyP')) {
      G.state = 'race';
    } else if (G.state === 'title' && (code === 'Enter' || code === 'Space')) {
      doAction('toCups');
    }
  }
  if (click) {
    audio.ensure();
    for (const btn of G.buttons) {
      if (click.x >= btn.x && click.x <= btn.x + btn.w && click.y >= btn.y && click.y <= btn.y + btn.h) {
        doAction(btn.action);
        return;
      }
    }
    if (G.state === 'race' && G.player.item) {
      const id = G.player.item; G.player.item = null; useItem(G.player, id);
    }
  }
}

// --- main loop ---------------------------------------------------------------------------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (G.frozen) { draw(); return; }
  G.time += dt;
  handleTaps();

  if (G.state === 'title' || G.state === 'cups' || G.state === 'circuits') {
    // Demo race behind the menus.
    G.raceTime += dt;
    updateWorld(dt);
    if (G.player.total > START_Z + G.track.trackLength * 2.6) setupRace(G.circuitIndex, G.cupIndex, G.reversed, true);
  } else if (G.state === 'countdown') {
    const before = Math.ceil(G.countdown);
    G.countdown -= dt;
    const after = Math.ceil(G.countdown);
    if (after !== before && after >= 1 && after <= 3) audio.beep(false);
    if (input.drive().accelerate) G.rocketCharge += dt; else G.rocketCharge = 0;
    if (G.countdown <= 0) {
      G.state = 'race';
      G.raceTime = 0;
      for (const kart of G.karts) kart.lapStart = 0;
      audio.beep(true);
      if (G.rocketCharge > 0 && G.rocketCharge < 0.85) {
        G.player.boostFor = 1.4; G.player.boostPower = 0.22;
        banner('ROCKET START!', '', '#57cc7a', 64, 1.4);
        audio.boost();
      } else if (G.rocketCharge >= 0.85) {
        G.player.spinFor = 0.9; G.player.spinDur = 0.9; G.player.spinAngle = 0; G.player.mercyFor = 1.5;
        banner('BURNOUT!', 'Too early on the throttle', '#ff5964', 58, 1.4);
      } else {
        banner('GO!', '', '#57cc7a', 84, 1.0);
      }
    }
  } else if (G.state === 'race') {
    G.raceTime += dt;
    updateWorld(dt);
    if (G.finishTimer > 0) {
      G.finishTimer -= dt;
      if (G.finishTimer <= 0) finalizeResults();
    }
    if (G.koOutTimer > 0) {
      G.koOutTimer -= dt;
      if (G.koOutTimer <= 0) finalizeResults();
    }
  } else if (G.state === 'results') {
    updateWorld(dt * 0.6);
  }

  // Sky parallax follows the curve the player is in.
  const seg = segmentAt(G.track, G.player.z);
  G.skyOffset += seg.curve * (G.player.speed / MAX_SPEED) * dt * 26;
  if (G.banner) { G.banner.for -= dt; if (G.banner.for <= 0) G.banner = null; }
  if (G.toast) { G.toast.for -= dt; if (G.toast.for <= 0) G.toast = null; }
  if (G.flashRed > 0) G.flashRed -= dt;
  for (const pt of G.particles) {
    pt.life -= dt;
    pt.x += pt.vx * dt; pt.y += pt.vy * dt;
    pt.vy += (pt.confetti ? 60 : 520) * dt;
    if (pt.confetti) { pt.vx *= 0.99; pt.vy = Math.min(pt.vy, 240); }
    pt.rot += (pt.vr || 0) * dt;
  }
  G.particles = G.particles.filter((pt) => pt.life > 0);
  audio.setEngine(G.player.speed / MAX_SPEED, G.player.driftDir !== 0, G.state === 'race' || G.state === 'countdown');
  draw();
}

function draw() {
  G.buttons = [];
  drawScene(ctx, G, W, H);
  if (G.state === 'title') drawTitle(ctx, G, W, H);
  else if (G.state === 'cups') drawCupSelect(ctx, G, W, H);
  else if (G.state === 'circuits') drawCircuitSelect(ctx, G, W, H);
  else if (G.state === 'countdown') { drawHUD(ctx, G, W, H); drawCountdown(ctx, G, W, H); }
  else if (G.state === 'race' || G.state === 'paused') {
    drawHUD(ctx, G, W, H);
    if (G.state === 'paused') drawPause(ctx, G, W, H);
  } else if (G.state === 'results') { drawResults(ctx, G, W, H); }
}

// Boot: demo race behind the title, or a deterministic screenshot scene.
setupRace(0, 1, false, true);
const params = new URLSearchParams(location.search);
if (params.has('shot')) {
  setupShot(G, params.get('shot'), {
    setupRace, startCountdown, banner, toast, confettiRain, burst,
    updateWorld, updatePositions, useItem, W, H,
  });
}
requestAnimationFrame(frame);
