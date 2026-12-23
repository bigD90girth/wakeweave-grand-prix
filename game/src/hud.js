// hud.js — everything readable over the race: position, lap, speed, item slot,
// the WEAVE counter with its S-glyph, minimap, banners, countdown lights, and
// the menu screens (title, cup select with the 50→200cc ramp, circuit select,
// results with standings and medals). Counts sit as a plain subtitle, never a pill.

import { CUPS, CIRCUITS, COUNTS } from './cups.js';
import { ordinal, roundRect, rankKarts, driftTier } from './kart.js';
import { drawItemIcon, itemById, ITEMS } from './items.js';
import { clamp, MAX_SPEED, SEG_LEN } from './track.js';
import { nextCheckpoint, checkpointProgress, cutLineState, surgeParams } from './knockout.js';

export const FONT = 'system-ui, "Segoe UI", Roboto, sans-serif';

export function text(ctx, str, x, y, size, colour = '#ffffff', align = 'center', weight = 900) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(2, size * 0.14);
  ctx.strokeStyle = 'rgba(10,14,38,0.85)';
  ctx.lineJoin = 'round';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = colour;
  ctx.fillText(str, x, y);
}

function panel(ctx, x, y, w, h, r = 18, fill = 'rgba(10,14,38,0.62)') {
  ctx.fillStyle = fill;
  roundRect(ctx, x, y, w, h, r); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2; ctx.stroke();
}

export function button(ctx, G, x, y, w, h, label, action, opts = {}) {
  const hover = G.mouse.x >= x && G.mouse.x <= x + w && G.mouse.y >= y && G.mouse.y <= y + h;
  const colour = opts.colour || '#ffd23f';
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 12; ctx.shadowOffsetY = 5;
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, hover ? '#ffffff' : colour);
  g.addColorStop(1, hover ? colour : shadeHex(colour, 0.72));
  ctx.fillStyle = g;
  roundRect(ctx, x, y, w, h, h * 0.32); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(10,14,38,0.7)'; ctx.lineWidth = 2.5;
  roundRect(ctx, x, y, w, h, h * 0.32); ctx.stroke();
  text(ctx, label, x + w / 2, y + h / 2 + 1, opts.size || 27, '#14172e');
  G.buttons.push({ x, y, w, h, action });
}

function shadeHex(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.min(255, Math.max(0, Math.round(v * f)));
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

export function formatTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

// --- in-race HUD ---------------------------------------------------------------
export function drawHUD(ctx, G, W, H) {
  const p = G.player;
  const pos = G.playerPosition;
  // Lap + race clock, top left.
  panel(ctx, 22, 20, 252, 96, 16, 'rgba(10,14,38,0.84)');
  text(ctx, `LAP ${Math.min(p.lap, G.laps)}/${G.laps}`, 44, 52, 40, '#ffffff', 'left');
  text(ctx, formatTime(G.raceTime), 44, 94, 24, '#bfe8ff', 'left', 700);
  if (p.bestLap) text(ctx, `BEST ${formatTime(p.bestLap)}`, 158, 94, 20, '#ffd23f', 'left', 700);
  // Coin count: each coin is top speed, a spin spills three.
  ctx.fillStyle = '#ffd23f';
  ctx.strokeStyle = '#9a6a08'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(206, 50, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#9a6a08';
  ctx.font = `900 17px ${FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('★', 206, 52);
  text(ctx, `×${p.coins || 0}`, 228, 52, 27, '#ffd23f', 'left');

  // WEAVE counter, top centre: S-glyph filling with each crossing.
  drawWeaveMeter(ctx, G, W);
  // Knockout strip under it: who survives the next cut, and are you safe?
  if (G.state === 'race' || G.state === 'paused') drawKnockoutStrip(ctx, G, W);

  // Item slot + cc badge, top right.
  const slotX = W - 150, slotY = 20;
  panel(ctx, slotX, slotY, 128, 128, 20, 'rgba(10,14,38,0.84)');
  if (G.rouletteFor > 0) {
    const spin = ITEMS[Math.floor(G.time * 14) % ITEMS.length];
    drawItemIcon(ctx, spin.id, slotX + 64, slotY + 58, 86, G.time);
    text(ctx, '···', slotX + 64, slotY + 112, 22, '#bfe8ff');
  } else if (p.item) {
    drawItemIcon(ctx, p.item, slotX + 64, slotY + 56, 92, G.time);
    const itemName = itemById(p.item).name;
    text(ctx, itemName, slotX + 64, slotY + 112, itemName.length > 13 ? 16 : 19, '#ffffff');
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 3;
    ctx.setLineDash([8, 8]);
    roundRect(ctx, slotX + 18, slotY + 14, 92, 92, 14); ctx.stroke();
    ctx.setLineDash([]);
    text(ctx, '?', slotX + 64, slotY + 62, 52, 'rgba(255,255,255,0.55)');
  }
  // cc badge under the slot — the difficulty ramp stays visible all race.
  const cup = G.cup;
  ctx.fillStyle = cup.colour;
  roundRect(ctx, slotX + 8, slotY + 138, 112, 40, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(10,14,38,0.8)'; ctx.lineWidth = 2.5; ctx.stroke();
  text(ctx, `${cup.cc}cc`, slotX + 64, slotY + 159, 27, '#14172e');
  // Why this roll was kind: a comeback tier from the gap ahead, or a weave
  // upgrade still waiting on the next box. Named, so the depth reads.
  if (p.item && G.comebackTier > 0) {
    text(ctx, `COMEBACK ×${G.comebackTier}`, slotX + 64, slotY + 206, 21, '#ff7a3c');
  } else if (G.itemUpgraded) {
    text(ctx, 'WEAVE UPGRADE', slotX + 64, slotY + 206, 17, '#7df9ff');
  }

  // Position, huge, bottom left.
  text(ctx, ordinal(pos), 34, H - 86, 104, pos === 1 ? '#ffd23f' : '#ffffff', 'left');
  text(ctx, `/ 16`, 34 + ctx.measureText(ordinal(pos)).width * 0 + measure(ctx, ordinal(pos), 104) + 10, H - 58, 40, '#bfe8ff', 'left');
  // Gap to kart ahead.
  const ahead = G.kartsAhead;
  if (G.state === 'race' && ahead && pos > 1) {
    const gapM = Math.round((ahead.total - p.total) / 55);
    text(ctx, `▲ ${ahead.driver.name}  ${gapM}m`, 36, H - 162, 24, '#ffffff', 'left', 800);
  } else if (G.state === 'race' && pos === 1) {
    text(ctx, 'LEADING — no wake to weave. Defend!', 36, H - 162, 24, '#ffd23f', 'left', 800);
  }

  // Speed, bottom right, with a boost-tinted arc.
  const kmh = Math.round((p.speed / MAX_SPEED) * cup.topKmh);
  text(ctx, String(kmh), W - 150, H - 78, 84, p.boostFor > 0 ? '#7df9ff' : '#ffffff', 'right');
  text(ctx, 'km/h', W - 36, H - 46, 26, '#bfe8ff', 'right', 800);
  if (p.boostFor > 0) text(ctx, 'BOOST!', W - 36, H - 142, 30, '#7df9ff', 'right');
  drawDriftMeter(ctx, G, W, H);

  drawMinimap(ctx, G, W, H);

  // Centre banner (FINAL LAP / FINISH / WEAVE BANKED / item toasts). It
  // sits just under the knockout strip (which ends at y=186) rather than
  // lower over the road, so the headline clears roadside signage — a
  // shortcut board at the frame edge used to clip its first letters.
  if (G.banner && G.banner.for > 0) {
    const a = clamp(G.banner.for / 0.4, 0, 1);
    ctx.save(); ctx.globalAlpha = a;
    const scale = 1 + (1 - a) * 0.25;
    ctx.translate(W / 2, H * 0.278); ctx.scale(scale, scale);
    text(ctx, G.banner.text, 0, 0, G.banner.size || 64, G.banner.colour || '#ffd23f');
    if (G.banner.sub) text(ctx, G.banner.sub, 0, 48, 27, '#ffffff', 'center', 800);
    ctx.restore();
  }
  if (G.toast && G.toast.for > 0) {
    ctx.save(); ctx.globalAlpha = clamp(G.toast.for / 0.35, 0, 1);
    const ty = G.camera === 'cockpit' ? H - 252 : H - 118;
    panel(ctx, W / 2 - 300, ty, 600, 52, 14);
    let size = 24;
    ctx.font = `800 ${size}px ${FONT}`;
    while (ctx.measureText(G.toast.text).width > 560 && size > 14) {
      size -= 1;
      ctx.font = `800 ${size}px ${FONT}`;
    }
    text(ctx, G.toast.text, W / 2, ty + 27, size, '#ffffff', 'center', 800);
    ctx.restore();
  }
  // First-lap control hint, small, bottom centre.
  if (G.raceTime < 14 && G.state === 'race') {
    text(ctx, '←→ steer · ↑ accelerate · SHIFT drift · E item · C cockpit', W / 2, H - 26, 21, 'rgba(255,255,255,0.92)', 'center', 700);
  }
}

// Drift tier label + charge bar above the speed readout: blue, orange, then
// DRIFT PINK · MAX — the tier you will release for, named while you hold it.
function drawDriftMeter(ctx, G, W, H) {
  const p = G.player;
  if (p.driftDir === 0 || G.state !== 'race') return;
  const tier = driftTier(p.driftCharge);
  const names = ['DRIFT…', 'DRIFT BLUE', 'DRIFT ORANGE', 'DRIFT PINK · MAX'];
  const bx = W - 216, bw = 180, by = H - 168;
  text(ctx, names[tier.tier], W - 36, H - 192, 27, tier.colour, 'right');
  ctx.fillStyle = 'rgba(10,14,38,0.66)';
  roundRect(ctx, bx, by, bw, 13, 6); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1.5; ctx.stroke();
  if (p.driftCharge > 0.01) {
    ctx.fillStyle = tier.colour;
    roundRect(ctx, bx + 2, by + 2, (bw - 4) * clamp(p.driftCharge, 0, 1), 9, 4); ctx.fill();
  }
  // Tier thresholds as ticks on the bar.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (const t of [0.22, 0.5, 0.85]) ctx.fillRect(bx + bw * t - 1, by - 3, 2, 19);
}

function measure(ctx, str, size) {
  ctx.font = `900 ${size}px ${FONT}`;
  return ctx.measureText(str).width;
}

function drawWeaveMeter(ctx, G, W) {
  const weave = G.weave;
  const surge = Boolean(G.surge);
  const needed = surgeParams(surge).weaveNeeded;
  const cx = W / 2, cy = 66;
  const active = weave.targetId >= 0 && weave.count > 0 || weave.flash > 0;
  panel(ctx, cx - 190, 18, 380, 96, 20,
    surge ? 'rgba(6,74,96,0.92)' : active ? 'rgba(8,60,90,0.88)' : 'rgba(10,14,38,0.82)');
  if (surge) {
    // Final lap: the meter itself announces the transformation.
    text(ctx, 'WAKE SURGE!', cx - 168, cy - 24, 30, '#7df9ff', 'left');
    const shown = weave.flash > 0 && weave.count === 0 ? needed : weave.count;
    text(ctx, shown > 0 ? `WEAVE ×${shown} — ×${needed} BANKS` : `cross the ribbon ×${needed}`,
      cx - 168, cy + 18, shown > 0 ? 29 : 21, weave.flash > 0 ? '#aef7ff' : '#ffffff', 'left');
  } else {
    text(ctx, 'WAKE WEAVE', cx - 168, cy - 22, 21, '#7df9ff', 'left', 900);
    text(ctx, weave.count > 0 || weave.flash > 0 ? `WEAVE ×${Math.max(weave.count, weave.flash > 0 && weave.count === 0 ? 3 : weave.count)}` : 'cross the ribbon ×3',
      cx - 168, cy + 16, weave.count > 0 ? 34 : 21, weave.flash > 0 ? '#aef7ff' : '#ffffff', 'left');
  }
  // S-curve glyph: one arc per crossing needed, lit as crossings bank.
  const gx = cx + 92, gy = cy;
  for (let i = 0; i < needed; i++) {
    const lit = weave.count > i || (weave.flash > 0 && weave.count === 0);
    ctx.strokeStyle = lit ? '#40e0ff' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = lit ? 9 : 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const x0 = gx + i * 34;
    if (i % 2 === 0) ctx.arc(x0 + 17, gy - 13, 17, Math.PI, 0);
    else ctx.arc(x0 + 17, gy + 13, 17, 0, Math.PI);
    ctx.stroke();
    ctx.fillStyle = lit ? '#aef7ff' : 'rgba(255,255,255,0.4)';
    ctx.beginPath(); ctx.arc(x0 + 17, gy + (i % 2 === 0 ? -30 : 30), 6, 0, Math.PI * 2); ctx.fill();
  }
}

// The knockout strip: next cut, cut line, your standing against it, and a
// progress bar filling as the leader runs toward the checkpoint. Green is
// safe, amber is exactly on the line, red is below it and going home.
function drawKnockoutStrip(ctx, G, W) {
  if (!G.ko || !G.ko.active) return;
  const cx = W / 2, y = 124, w = 660, h = 62;
  const next = nextCheckpoint(G.ko.schedule, G.ko.done);
  const pos = G.playerPosition;
  let headline, state, progress = 1, foot;
  if (G.player.eliminated) {
    headline = `KNOCKOUT · YOU ARE OUT — ${ordinal(G.player.koPlace).toUpperCase()}`;
    state = 'danger';
    foot = `${G.ko.survivors} race on without you`;
  } else if (!next) {
    headline = 'KNOCKOUT · FINAL 4 · RACE TO THE FINISH';
    state = 'safe';
    foot = `you are ${ordinal(pos)} of the last four standing`;
  } else {
    state = cutLineState(pos, next.survive);
    headline = `KNOCKOUT · ${next.survive} SURVIVE · CUT LINE ${ordinal(next.survive).toUpperCase()}`;
    const leader = G.karts.reduce((best, k) =>
      (!k.eliminated && !k.finished && (!best || k.total > best.total)) ? k : best, null);
    progress = leader
      ? checkpointProgress(G.ko.schedule, G.ko.done, leader.total, 6 * SEG_LEN, G.track.trackLength)
      : 0;
    foot = state === 'danger'
      ? `YOU ${ordinal(pos).toUpperCase()} — BELOW THE LINE!`
      : state === 'edge'
        ? `YOU ${ordinal(pos).toUpperCase()} — ON THE LINE, LAST KART THROUGH`
        : `YOU ${ordinal(pos).toUpperCase()} — SAFE, FOR NOW`;
  }
  const colours = {
    safe: ['rgba(10,52,34,0.88)', '#57cc7a'],
    edge: ['rgba(66,44,6,0.9)', '#ffb703'],
    danger: ['rgba(74,12,20,0.9)', '#ff5964'],
  };
  const [fill, accent] = colours[state];
  const pulse = state === 'danger' ? 0.65 + 0.35 * Math.sin(G.time * 6) : 1;
  panel(ctx, cx - w / 2, y, w, h, 16, fill);
  ctx.save();
  ctx.globalAlpha = pulse;
  ctx.strokeStyle = accent; ctx.lineWidth = 3;
  roundRect(ctx, cx - w / 2, y, w, h, 16); ctx.stroke();
  ctx.restore();
  text(ctx, headline, cx, y + 22, 29, '#ffffff');
  text(ctx, foot, cx, y + 45, 19, accent, 'center', 900);
  // Progress to the checkpoint along the strip's foot.
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  roundRect(ctx, cx - w / 2 + 14, y + h - 7, w - 28, 5, 2); ctx.fill();
  ctx.fillStyle = accent;
  roundRect(ctx, cx - w / 2 + 14, y + h - 7, (w - 28) * clamp(progress, 0, 1), 5, 2); ctx.fill();
}

function drawMinimap(ctx, G, W, H) {
  // Small and quiet: the road owns the right side of the frame, not the map.
  const mw = 98, mh = 98;
  const mx = W - mw - 34, my = 270;
  panel(ctx, mx - 8, my - 8, mw + 16, mh + 16, 14, 'rgba(10,14,38,0.68)');
  const pts = G.track.mapNorm;
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 4; ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach(([px, py], i) => {
    const x = mx + px * mw, y = my + py * mh;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath(); ctx.stroke();
  for (const kart of G.karts) {
    const idx = Math.floor((kart.z / G.track.trackLength) * pts.length) % pts.length;
    const [px, py] = pts[idx];
    const x = mx + px * mw, y = my + py * mh;
    if (kart === G.player) {
      ctx.fillStyle = '#ffd23f';
      ctx.strokeStyle = '#14172e'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (kart.eliminated) {
      ctx.fillStyle = 'rgba(160,168,190,0.55)'; // cut: greyed out of the race
      ctx.beginPath(); ctx.arc(x, y, 3.4, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = kart.driver.body;
      ctx.beginPath(); ctx.arc(x, y, 4.2, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// --- countdown -------------------------------------------------------------------
export function drawCountdown(ctx, G, W, H) {
  const t = G.countdown; // 3.6 -> 0, GO flash after
  const lights = t > 2.4 ? 1 : t > 1.2 ? 2 : t > 0 ? 3 : 0;
  panel(ctx, W / 2 - 150, 108, 300, 104, 22, 'rgba(10,14,38,0.72)');
  for (let i = 0; i < 3; i++) {
    const cx = W / 2 - 84 + i * 84, cy = 160;
    const on = t <= 0 ? true : i < lights;
    const colour = t <= 0 ? '#57cc7a' : '#ff5964';
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 44);
    glow.addColorStop(0, on ? colour : 'rgba(90,96,120,0.4)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - 46, cy - 46, 92, 92);
    ctx.fillStyle = on ? colour : '#3a3f52';
    ctx.beginPath(); ctx.arc(cx, cy, 30, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath(); ctx.arc(cx - 10, cy - 11, 9, 0, Math.PI * 2); ctx.fill();
  }
  if (t > 0) {
    text(ctx, `${G.track.circuit.name}${G.track.reversed ? ' · Reverse' : ''} — ${G.cup.cc}cc ${G.cup.name}`, W / 2, 248, 34, '#ffd23f');
    text(ctx, 'Hold ↑ as the lights go green for a rocket start!', W / 2, 292, 26, '#ffffff', 'center', 800);
    if (G.ko && G.ko.active) {
      text(ctx, 'KNOCKOUT CHECKPOINTS: 16 → 12 → 8 → 4 · final lap: WAKE SURGE', W / 2, 332, 24, '#ff8fa3', 'center', 900);
    }
  } else {
    text(ctx, 'GO!', W / 2, 300, 110, '#57cc7a');
  }
}

// --- menus -----------------------------------------------------------------------
export function drawTitle(ctx, G, W, H) {
  // Soft darkening at the top so the title sits on the demo race.
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  g.addColorStop(0, 'rgba(8,10,34,0.66)');
  g.addColorStop(1, 'rgba(8,10,34,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H * 0.72);
  // Chequered ribbon behind the title.
  for (let i = 0; i < 32; i++) {
    for (let j = 0; j < 2; j++) {
      ctx.fillStyle = (i + j) % 2 ? 'rgba(16,18,30,0.9)' : 'rgba(248,249,250,0.9)';
      ctx.fillRect(140 + i * 31.25, 96 + j * 15, 31.25, 15);
    }
  }
  text(ctx, 'WAKEWEAVE', W / 2, 196, 118, '#ffd23f');
  text(ctx, 'G R A N D   P R I X', W / 2, 272, 54, '#ffffff');
  text(ctx, "Weave a rival's wake three times to bank the boost.", W / 2, 322, 31, '#aef7ff', 'center', 800);
  text(ctx, 'Knockout checkpoints cut the field 16 → 12 → 8 → 4. Final lap, the wakes surge.',
    W / 2, 360, 25, '#ff8fa3', 'center', 900);
  // Counts as a plain subtitle line — never a pill.
  text(ctx, `${COUNTS.circuits} circuits both ways · ${COUNTS.drivers} karts · ${COUNTS.items} items · ${COUNTS.shortcuts} shortcut lines · ${COUNTS.corners} named corners · ${COUNTS.cups} cups`,
    W / 2, 396, 24, '#ffffff', 'center', 700);
  button(ctx, G, W / 2 - 190, 436, 380, 76, '▶  RACE', 'toCups', { size: 36 });
  button(ctx, G, W / 2 - 190, 528, 380, 60, 'HOW TO PLAY', 'toHelp', { colour: '#4cc9f0', size: 26 });
  text(ctx, '←→ steer · ↑ accelerate · SHIFT drift for sparks · E item · C cockpit camera', W / 2, H - 34, 22, '#ffffff', 'center', 700);
  if (G.showHelp) drawHelp(ctx, G, W, H);
}

function drawHelp(ctx, G, W, H) {
  ctx.fillStyle = 'rgba(6,8,28,0.78)';
  ctx.fillRect(0, 0, W, H);
  panel(ctx, 190, 74, W - 380, H - 148, 24, 'rgba(13,18,48,0.96)');
  text(ctx, 'HOW TO PLAY', W / 2, 128, 44, '#ffd23f');
  const lines = [
    ['The Wake Weave', "Every rival trails a glowing S-ribbon. Sit in it and cross its centreline"],
    ['', 'left–right–left (×3) to bank a boost and upgrade your next item.'],
    ['Drift', 'Hold SHIFT while steering. Sparks go blue → orange → pink;'],
    ['', 'release to boost. Drifting inside a wake charges faster.'],
    ['Items', 'Drive through ? boxes. 12 items, weighted by position and by'],
    ['', 'the gap ahead: leaders get defence, a stranded kart gets a'],
    ['', 'COMEBACK roll — slingshots, anchors, comets. Press E to use.'],
    ['Shortcuts', 'Three lines per circuit, 36 in all. GUST CUT needs a Gust'],
    ['', 'Sail, WAKE GATE needs a banked WEAVE ×3 that lap, and the'],
    ['', 'RAIL LEDGE planks only hold while you are boosting.'],
    ['Coins', 'Coin Caches stack to ten, each lifting your top speed.'],
    ['', 'A spin-out spills three, so contact costs more than time.'],
    ['Knockout', 'Checkpoints cut the back of the field: 16 → 12 after lap 1,'],
    ['', '→ 8 after lap 2, → 4 halfway through the final lap. Below'],
    ['', 'the cut line when the leader crosses, your race ends there.'],
    ['Wake Surge', 'Final lap: ribbons widen, WEAVE ×2 banks, every gate open.'],
    ['Cups', '50cc → 100cc → 150cc → 200cc. Faster pack, harder drifts.'],
    ['Camera', 'C toggles the first-person cockpit. M mutes. Esc pauses.'],
  ];
  let y = 162;
  for (const [head, body] of lines) {
    if (head) text(ctx, head, 268, y, 23, '#7df9ff', 'left', 900);
    text(ctx, body, 470, y, 22, '#ffffff', 'left', 600);
    y += 29;
  }
  button(ctx, G, W / 2 - 130, H - 136, 260, 54, 'CLOSE', 'closeHelp', { size: 26 });
}

export function drawCupSelect(ctx, G, W, H) {
  shade(ctx, W, H);
  text(ctx, 'CHOOSE YOUR CUP', W / 2, 92, 58, '#ffd23f');
  text(ctx, `The pack gets faster every step · knockout checkpoints ${G.knockout ? 'ON (16→12→8→4)' : 'OFF'}`,
    W / 2, 146, 27, '#ffffff', 'center', 800);
  CUPS.forEach((cup, i) => {
    const x = 92 + i * 282, y = 206, w = 252, h = 380;
    const hover = G.mouse.x >= x && G.mouse.x <= x + w && G.mouse.y >= y && G.mouse.y <= y + h;
    panel(ctx, x, y, w, h, 22, hover ? 'rgba(24,32,76,0.94)' : 'rgba(10,14,38,0.82)');
    ctx.fillStyle = cup.colour;
    roundRect(ctx, x, y, w, 108, 22); ctx.fill();
    ctx.fillRect(x, y + 84, w, 24);
    text(ctx, `${cup.cc}cc`, x + w / 2, y + 52, 58, '#14172e');
    text(ctx, cup.name, x + w / 2, y + 142, 30, '#ffffff');
    text(ctx, cup.blurb, x + w / 2, y + 182, 20, '#bfe8ff', 'center', 600);
    // Ramp bars: speed / drift / items.
    const bars = [['Pack speed', cup.aiSpeed / 1.05], ['Drifting', cup.aiDrift], ['Item fire', cup.aiItem]];
    bars.forEach(([label, v], j) => {
      const by = y + 226 + j * 44;
      text(ctx, label, x + 24, by, 19, '#ffffff', 'left', 700);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      roundRect(ctx, x + 24, by + 14, w - 48, 12, 6); ctx.fill();
      ctx.fillStyle = cup.colour;
      roundRect(ctx, x + 24, by + 14, (w - 48) * clamp(v, 0, 1), 12, 6); ctx.fill();
    });
    text(ctx, `Top speed ${cup.topKmh} km/h`, x + w / 2, y + h - 26, 20, '#ffd23f', 'center', 800);
    G.buttons.push({ x, y, w, h, action: 'cup:' + i });
  });
  // The ramp as one rising strip under the cards.
  const rx = 92, rw = W - 184, ry = 648;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = CUPS[i].colour;
    const segW = rw / 4;
    ctx.beginPath();
    ctx.moveTo(rx + i * segW, ry + 44 - i * 13);
    ctx.lineTo(rx + (i + 1) * segW, ry + 44 - (i + 1) * 13);
    ctx.lineTo(rx + (i + 1) * segW, ry + 52);
    ctx.lineTo(rx + i * segW, ry + 52);
    ctx.closePath(); ctx.fill();
    text(ctx, `${CUPS[i].cc}cc`, rx + i * segW + segW / 2, ry + 30 - i * 13, 24, '#ffffff');
  }
  button(ctx, G, 60, H - 84, 180, 56, '← BACK', 'toTitle', { colour: '#bfe8ff', size: 24 });
}

export function drawCircuitSelect(ctx, G, W, H) {
  shade(ctx, W, H);
  text(ctx, `PICK A CIRCUIT — ${G.cup.cc}cc ${G.cup.name}`, W / 2, 70, 46, '#ffd23f');
  text(ctx, `${COUNTS.circuits} circuits, each drivable both ways (${COUNTS.layouts} layouts) · 8 named corners apiece · three shortcut lines each (${COUNTS.shortcuts} in all)`,
    W / 2, 116, 23, '#ffffff', 'center', 700);
  CIRCUITS.forEach((circuit, i) => {
    const col = i % 4, row = Math.floor(i / 4);
    const x = 72 + col * 292, y = 152 + row * 150, w = 264, h = 132;
    const hover = G.mouse.x >= x && G.mouse.x <= x + w && G.mouse.y >= y && G.mouse.y <= y + h;
    // Mini sky swatch in the circuit's own palette.
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, circuit.sky[0]); g.addColorStop(0.62, circuit.sky[1]);
    g.addColorStop(0.63, circuit.ground[0]); g.addColorStop(1, circuit.ground[1]);
    ctx.fillStyle = g;
    roundRect(ctx, x, y, w, h, 16); ctx.fill();
    // Little road wedge.
    ctx.fillStyle = circuit.road[0];
    ctx.beginPath();
    ctx.moveTo(x + w * 0.38, y + h); ctx.lineTo(x + w * 0.47, y + h * 0.63);
    ctx.lineTo(x + w * 0.56, y + h * 0.63); ctx.lineTo(x + w * 0.68, y + h);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = hover ? '#ffd23f' : 'rgba(255,255,255,0.55)';
    ctx.lineWidth = hover ? 4 : 2;
    roundRect(ctx, x, y, w, h, 16); ctx.stroke();
    ctx.fillStyle = 'rgba(10,14,38,0.72)';
    roundRect(ctx, x, y + h - 46, w, 46, 16); ctx.fill();
    ctx.fillRect(x, y + h - 46, w, 20);
    text(ctx, circuit.name, x + w / 2, y + h - 24, 23, '#ffffff');
    text(ctx, `${CUPS[circuit.cup].name}`, x + 14, y + 22, 17, '#ffffff', 'left', 800);
    G.buttons.push({ x, y, w, h, action: 'circuit:' + i });
  });
  // Direction + knockout toggles, and back.
  const dirLabel = G.reversed ? 'DIRECTION: REVERSE ⇄' : 'DIRECTION: FORWARD ⇄';
  button(ctx, G, W / 2 - 330, H - 88, 400, 58, dirLabel, 'toggleDir', { colour: '#4cc9f0', size: 24 });
  const koLabel = G.knockout ? 'KNOCKOUT: ON 16→12→8→4 ⇄' : 'KNOCKOUT: OFF ⇄';
  button(ctx, G, W / 2 + 90, H - 88, 400, 58, koLabel, 'toggleKnockout',
    { colour: G.knockout ? '#ff8fa3' : '#bfe8ff', size: 24 });
  button(ctx, G, 60, H - 88, 180, 58, '← CUPS', 'toCups', { colour: '#bfe8ff', size: 24 });
}

function shade(ctx, W, H) {
  ctx.fillStyle = 'rgba(7,9,30,0.55)';
  ctx.fillRect(0, 0, W, H);
}

// --- results -----------------------------------------------------------------------
const POINTS = [15, 12, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 0, 0];
export function drawResults(ctx, G, W, H) {
  shade(ctx, W, H);
  const ranked = rankKarts(G.karts);
  const pos = ranked.indexOf(G.player) + 1;
  const headline = G.player.eliminated
    ? `KNOCKED OUT — ${ordinal(pos).toUpperCase()}`
    : pos === 1 ? 'YOU WIN!' : `FINISHED ${ordinal(pos).toUpperCase()}`;
  text(ctx, headline, W / 2, 66, 62, G.player.eliminated ? '#ff5964' : pos === 1 ? '#ffd23f' : '#ffffff');
  const koNote = G.ko && G.ko.active ? ' · knockout 16→12→8→4' : '';
  text(ctx, `${G.track.circuit.name}${G.track.reversed ? ' · Reverse' : ''} — ${G.cup.cc}cc ${G.cup.name} · best lap ${formatTime(G.player.bestLap)} · weaves banked ${G.weave.banked}${koNote}`,
    W / 2, 118, 24, '#bfe8ff', 'center', 700);
  // Standings, two columns of eight.
  panel(ctx, 150, 148, W - 300, 412, 22, 'rgba(10,14,38,0.86)');
  ranked.forEach((kart, i) => {
    const col = i < 8 ? 0 : 1;
    const row = i % 8;
    const x = 196 + col * 500, y = 188 + row * 46;
    const isPlayer = kart === G.player;
    if (isPlayer) {
      ctx.fillStyle = 'rgba(255,210,63,0.22)';
      roundRect(ctx, x - 22, y - 21, 462, 42, 10); ctx.fill();
    }
    const medal = ['#ffd23f', '#e8ecf4', '#e0a370'][i] || null;
    text(ctx, `${i + 1}.`, x, y, 26, i < 3 ? '#ffd23f' : '#ffffff', 'left');
    ctx.fillStyle = kart.driver.body;
    roundRect(ctx, x + 52, y - 13, 34, 26, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
    text(ctx, kart.driver.name, x + 100, y, 26, isPlayer ? '#ffd23f' : '#ffffff', 'left', isPlayer ? 900 : 700);
    if (medal) text(ctx, '★', x + 246, y, 28, medal, 'center');
    if (kart.eliminated) {
      // Elimination order, plain: which checkpoint took them.
      text(ctx, `✕ CUT ${kart.koRound}`, x + 330, y, 23, '#ff8fa3', 'right', 900);
    } else {
      text(ctx, kart.finished ? formatTime(kart.finishTime) : 'DNF', x + 330, y, 23, '#bfe8ff', 'right', 700);
    }
    text(ctx, `+${POINTS[i]}`, x + 420, y, 23, '#80ed99', 'right', 800);
  });
  // Cup progress + the cc ramp, so the climb is visible on the results screen.
  const cupPts = G.cupPoints;
  text(ctx, `Cup points so far: ${cupPts} · Race ${G.cupRace} of 4 in the ${G.cup.name}`, W / 2, 596, 25, '#ffffff', 'center', 800);
  CUPS.forEach((cup, i) => {
    const x = W / 2 - 330 + i * 172, y = 632;
    ctx.fillStyle = cup === G.cup ? cup.colour : 'rgba(255,255,255,0.18)';
    roundRect(ctx, x, y, 150, 44, 12); ctx.fill();
    text(ctx, `${cup.cc}cc${cup === G.cup ? ' ●' : ''}`, x + 75, y + 23, 25, cup === G.cup ? '#14172e' : '#ffffff');
    if (i < 3) text(ctx, '→', x + 160, y + 23, 26, '#ffffff');
  });
  for (const pt of G.particles) {
    if (!pt.confetti) continue;
    ctx.save();
    ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.translate(pt.x, pt.y); ctx.rotate(pt.rot || 0);
    ctx.fillStyle = pt.colour;
    ctx.fillRect(-pt.size / 2, -pt.size / 4, pt.size, pt.size / 2);
    ctx.restore();
  }
  button(ctx, G, W / 2 - 330, H - 92, 300, 62, G.cupRace < 4 ? 'NEXT RACE ▶' : 'CUP COMPLETE ▶', 'nextRace', { size: 27 });
  button(ctx, G, W / 2 + 30, H - 92, 300, 62, 'TITLE', 'toTitle', { colour: '#4cc9f0', size: 27 });
}

export function drawPause(ctx, G, W, H) {
  shade(ctx, W, H);
  text(ctx, 'PAUSED', W / 2, 250, 72, '#ffd23f');
  button(ctx, G, W / 2 - 170, 330, 340, 64, 'RESUME', 'resume', { size: 30 });
  button(ctx, G, W / 2 - 170, 416, 340, 64, 'RESTART RACE', 'restart', { colour: '#4cc9f0', size: 28 });
  button(ctx, G, W / 2 - 170, 502, 340, 64, 'QUIT TO TITLE', 'toTitle', { colour: '#ff8fab', size: 28 });
}
