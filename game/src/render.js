// render.js — pseudo-3D road renderer. Segments project near-to-far with a clip
// line (hills hide what's behind them), then scenery, items and karts paint
// far-to-near on top. Everything is drawn shapes: no image assets, no network.

import { SEG_LEN, ROAD_W, CAMERA_H, CAMERA_DEPTH, PLAYER_Z, DRAW_DIST, segmentAt, lapDelta, clamp } from './track.js';
import { drawKart, roundRect } from './kart.js';
import { drawWakeRibbons } from './wake.js';
import { drawItemIcon, anchorTelegraph } from './items.js';

let frameId = 0;

function polygon(ctx, x1, y1, x2, y2, x3, y3, x4, y4, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}

function projectPoint(seg, frac, lateral) {
  const sx = seg.sx1 + (seg.sx2 - seg.sx1) * frac;
  const sy = seg.sy1 + (seg.sy2 - seg.sy1) * frac;
  const sw = seg.sw1 + (seg.sw2 - seg.sw1) * frac;
  return { x: sx + lateral * sw, y: sy, w: sw };
}

// Project an arbitrary lap position; null when outside this frame's road.
export function makeProjector(G) {
  const { track } = G;
  return (z, lateral) => {
    const zz = ((z % track.trackLength) + track.trackLength) % track.trackLength;
    const seg = track.segments[Math.floor(zz / SEG_LEN) % track.N];
    if (seg.frame !== frameId) return null;
    return projectPoint(seg, (zz % SEG_LEN) / SEG_LEN, lateral);
  };
}

export function drawScene(ctx, G, W, H) {
  const { track, player, time } = G;
  const theme = track.circuit;
  frameId += 1;
  const boostKick = player.boostFor > 0 ? 0.05 : 0;
  const depth = CAMERA_DEPTH - boostKick;
  const position = ((player.z - PLAYER_Z) % track.trackLength + track.trackLength) % track.trackLength;
  const baseSeg = segmentAt(track, position);
  const basePct = (position % SEG_LEN) / SEG_LEN;
  const playerSeg = segmentAt(track, player.z);
  const playerPct = (player.z % SEG_LEN) / SEG_LEN;
  const playerY = playerSeg.y1 + (playerSeg.y2 - playerSeg.y1) * playerPct;
  const camY = CAMERA_H + playerY;

  drawSky(ctx, G, W, H, theme);

  // --- project + paint the road, near to far -------------------------------
  let maxy = H;
  let x = 0;
  let dx = -(baseSeg.curve * basePct);
  const drawn = [];
  for (let n = 0; n < DRAW_DIST; n++) {
    const seg = track.segments[(baseSeg.index + n) % track.N];
    seg.frame = frameId;
    seg.looped = seg.index < baseSeg.index;
    seg.fog = Math.pow(n / DRAW_DIST, 2.2);
    seg.clip = maxy;
    const camZ = position - (seg.looped ? track.trackLength : 0);
    projectSeg(seg, '1', player.x * ROAD_W - x, camY, camZ, depth, W, H);
    projectSeg(seg, '2', player.x * ROAD_W - x - dx, camY, camZ, depth, W, H);
    x += dx;
    dx += seg.curve;
    if (seg.sy2 >= seg.sy1 || seg.sy2 >= maxy) { seg.visible = false; continue; }
    seg.visible = true;
    drawn.push(seg);
    drawSegment(ctx, G, seg, theme, W);
    maxy = seg.sy1;
  }
  // Horizon haze where the road vanishes.
  const horizon = ctx.createLinearGradient(0, H * 0.32, 0, H * 0.58);
  horizon.addColorStop(0, hexA(theme.fog, 0));
  horizon.addColorStop(1, hexA(theme.fog, 0.55));
  ctx.fillStyle = horizon;
  ctx.fillRect(0, H * 0.32, W, H * 0.26);

  const project = makeProjector(G);
  if (G.state !== 'countdown') drawWakeRibbons(ctx, G, project); // no wake before the start
  // Name tags only on the two nearest rivals ahead — identity without clutter.
  G.tagIds = new Set(G.karts
    .filter((k) => k !== player && !k.eliminated && k.total > player.total && k.total - player.total < 6500)
    .sort((a, b) => a.total - b.total)
    .slice(0, 2)
    .map((k) => k.id));

  // --- entities far to near -------------------------------------------------
  const bySegment = new Map();
  const add = (z, item) => {
    const idx = Math.floor((((z % track.trackLength) + track.trackLength) % track.trackLength) / SEG_LEN) % track.N;
    if (!bySegment.has(idx)) bySegment.set(idx, []);
    bySegment.get(idx).push(item);
  };
  for (const kart of G.karts) if (kart !== player) add(kart.z, { kind: 'kart', kart });
  for (const mine of G.mines) add(mine.z, { kind: 'mine', mine });
  for (const kite of G.kites) add(kite.z, { kind: 'kite', kite });
  for (const squall of G.squalls || []) add(squall.z, { kind: 'squall', squall });

  for (let i = drawn.length - 1; i >= 0; i--) {
    const seg = drawn[i];
    for (const sprite of seg.sprites) drawSprite(ctx, G, seg, sprite, theme);
    if (seg.gantry) drawGantry(ctx, G, seg, theme);
    if (seg.arch) drawArch(ctx, G, seg, theme);
    if (seg.bunting) drawBunting(ctx, G, seg, theme);
    if (seg.itemRow) drawItemRow(ctx, G, seg);
    const items = bySegment.get(seg.index) || [];
    items.sort((a, b) => entityZ(b) - entityZ(a));
    for (const item of items) {
      if (item.kind === 'kart') drawRivalKart(ctx, G, item.kart, project);
      else if (item.kind === 'mine') drawMine(ctx, G, item.mine, project);
      else if (item.kind === 'squall') drawSquall(ctx, G, item.squall, project);
      else drawKite(ctx, G, item.kite, project);
    }
  }

  // Anchor telegraphs paint over the road and rivals but under the player
  // kart, so the shadow sits on the asphalt where it belongs.
  drawAnchorTelegraphs(ctx, G, project, W, H);

  // --- the player ------------------------------------------------------------
  if (G.camera === 'cockpit') drawCockpit(ctx, G, W, H);
  else drawPlayerKart(ctx, G, W, H);
  drawParticles(ctx, G, W, H);
  if (player.boostFor > 0 && G.state === 'race') drawSpeedLines(ctx, G, W, H);
  if (G.flashRed > 0) {
    ctx.fillStyle = `rgba(230,40,60,${Math.min(0.35, G.flashRed)})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function entityZ(item) {
  return item.kart ? item.kart.z : item.mine ? item.mine.z : item.squall ? item.squall.z : item.kite.z;
}

function projectSeg(seg, end, camX, camY, camZ, depth, W, H) {
  const worldY = end === '1' ? seg.y1 : seg.y2;
  const worldZ = end === '1' ? seg.z1 : seg.z2;
  const dz = worldZ - camZ;
  const scale = depth / Math.max(1, dz);
  seg['scale' + end] = scale;
  seg['sx' + end] = W / 2 + scale * (0 - camX) * (W / 2);
  seg['sy' + end] = H / 2 - scale * (worldY - camY) * (H / 2);
  seg['sw' + end] = scale * ROAD_W * (W / 2);
}

function drawSegment(ctx, G, seg, theme, W) {
  const c = seg.colour;
  // Ground strip, full width. No +1 overlap: segments paint near-to-far, so
  // an overlapped ground row lands on top of the nearer segment's asphalt as
  // a grass-coloured hairline across the whole road. Instead the kerb/road
  // polygons reach 1px past their far edge (sy2e) and the next segment's own
  // ground+road repaint that row in the right colours.
  const sy2e = seg.sy2 - 1;
  ctx.fillStyle = theme.ground[c];
  ctx.fillRect(0, seg.sy2, W, seg.sy1 - seg.sy2);
  const r1 = seg.sw1 * 0.21, r2 = seg.sw2 * 0.21; // kerb width
  // Shortcut lines beside the road, one surface per kind so the unlock
  // reads before the sign does: Wake Gate dirt with a cyan glow edge, Gust
  // Cut pale sand, Rail Ledge dark planks with yellow rails. Big chevrons
  // painted along every line — the branch must read at thumbnail size.
  if (seg.cut) {
    const { kind, side } = seg.cut;
    // Wide enough that the branch reads as a second road peeling off, not a
    // verge strip — the Rail Ledge stays the narrowest of the three.
    const outer = kind === 'rail' ? 1.98 : 2.38;
    const a1 = seg.sx1 + side * seg.sw1 * 1.02, b1 = seg.sx1 + side * seg.sw1 * outer;
    const a2 = seg.sx2 + side * seg.sw2 * 1.02, b2 = seg.sx2 + side * seg.sw2 * outer;
    const surface = kind === 'rail'
      ? (c ? '#7a5230' : '#6b4626')            // planks, alternating tone
      : kind === 'gust'
        ? (c ? '#f2d892' : '#e8c87e')          // bright sand against the grass
        : (c ? '#c9a06a' : '#bd955c');         // Wake Gate dirt
    polygon(ctx, a1, seg.sy1, b1, seg.sy1, b2, sy2e, a2, sy2e, surface);
    // Edge lines in the kind's colour, both sides of the line.
    const edge = kind === 'rail' ? '#ffd23f' : kind === 'gust' ? '#1e7a3c' : '#40e0ff';
    for (const f of [1.04, outer - 0.04]) {
      const e1 = seg.sx1 + side * seg.sw1 * f, e2 = seg.sx2 + side * seg.sw2 * f;
      const w1 = seg.sw1 * 0.06, w2 = seg.sw2 * 0.06;
      polygon(ctx, e1 - w1, seg.sy1, e1 + w1, seg.sy1, e2 + w2, sy2e, e2 - w2, sy2e, edge);
    }
    if (kind === 'rail' && seg.index % 2 === 0) {
      // Plank seams across the ledge.
      ctx.strokeStyle = 'rgba(40,24,10,0.55)';
      ctx.lineWidth = Math.max(1, seg.sw1 * 0.02);
      ctx.beginPath(); ctx.moveTo(a1, seg.sy1); ctx.lineTo(b1, seg.sy1); ctx.stroke();
    }
    if (seg.index % 2 === 0 && seg.sw1 > 18) {
      const mx = (a1 + b1) / 2, my = seg.sy1, s = seg.sw1 * 0.32;
      ctx.fillStyle = kind === 'rail' ? '#ffd23f' : '#ffffff';
      ctx.strokeStyle = 'rgba(20,22,44,0.65)';
      ctx.lineWidth = Math.max(1, s * 0.09);
      ctx.beginPath();
      ctx.moveTo(mx - s, my); ctx.lineTo(mx, my - s * 1.5); ctx.lineTo(mx + s, my);
      ctx.lineTo(mx + s * 0.42, my); ctx.lineTo(mx, my - s * 0.74); ctx.lineTo(mx - s * 0.42, my);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
  polygon(ctx, seg.sx1 - seg.sw1 - r1, seg.sy1, seg.sx1 + seg.sw1 + r1, seg.sy1,
    seg.sx2 + seg.sw2 + r2, sy2e, seg.sx2 - seg.sw2 - r2, sy2e, theme.kerb[c]);
  polygon(ctx, seg.sx1 - seg.sw1, seg.sy1, seg.sx1 + seg.sw1, seg.sy1,
    seg.sx2 + seg.sw2, sy2e, seg.sx2 - seg.sw2, sy2e, theme.road[c]);
  // Edge lines and lane dashes.
  const e1 = seg.sw1 * 0.035, e2 = seg.sw2 * 0.035;
  polygon(ctx, seg.sx1 - seg.sw1, seg.sy1, seg.sx1 - seg.sw1 + e1, seg.sy1,
    seg.sx2 - seg.sw2 + e2, seg.sy2, seg.sx2 - seg.sw2, seg.sy2, 'rgba(255,255,255,0.85)');
  polygon(ctx, seg.sx1 + seg.sw1 - e1, seg.sy1, seg.sx1 + seg.sw1, seg.sy1,
    seg.sx2 + seg.sw2, seg.sy2, seg.sx2 + seg.sw2 - e2, seg.sy2, 'rgba(255,255,255,0.85)');
  // Subtle skid marks where the pack brakes and drifts, two dark ribbons.
  if (seg.index % 2 === 0) {
    for (const lane of [-0.48, 0.48]) {
      const l1 = seg.sw1 * 0.09, l2 = seg.sw2 * 0.09;
      polygon(ctx, seg.sx1 + lane * seg.sw1 - l1, seg.sy1, seg.sx1 + lane * seg.sw1 + l1, seg.sy1,
        seg.sx2 + lane * seg.sw2 + l2, seg.sy2, seg.sx2 + lane * seg.sw2 - l2, seg.sy2, 'rgba(12,13,24,0.13)');
    }
  }
  if (c === 0) {
    for (const lane of [-0.34, 0.34]) {
      const l1 = seg.sw1 * 0.042, l2 = seg.sw2 * 0.042;
      polygon(ctx, seg.sx1 + lane * seg.sw1 - l1, seg.sy1, seg.sx1 + lane * seg.sw1 + l1, seg.sy1,
        seg.sx2 + lane * seg.sw2 + l2, seg.sy2, seg.sx2 + lane * seg.sw2 - l2, seg.sy2, 'rgba(255,255,255,0.72)');
    }
  }
  // Painted direction arrows down the centre, worn white — the road itself
  // tells you which way the race goes, even mid-spin.
  if (seg.index % 14 === 7 && seg.sw1 > 34) {
    const mx = seg.sx1, my = seg.sy1, s = seg.sw1 * 0.17;
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.moveTo(mx - s, my); ctx.lineTo(mx, my - s * 1.5); ctx.lineTo(mx + s, my);
    ctx.lineTo(mx + s * 0.42, my); ctx.lineTo(mx, my - s * 0.72); ctx.lineTo(mx - s * 0.42, my);
    ctx.closePath(); ctx.fill();
  }
  if (seg.startLine) drawCheckers(ctx, seg);
  if (seg.boostPad) {
    const bx1 = seg.sx1 + seg.boostPad * seg.sw1, bx2 = seg.sx2 + seg.boostPad * seg.sw2;
    const bw1 = seg.sw1 * 0.3, bw2 = seg.sw2 * 0.3;
    ctx.fillStyle = 'rgba(64,224,255,0.75)';
    ctx.beginPath();
    ctx.moveTo(bx1 - bw1, seg.sy1); ctx.lineTo(bx1, seg.sy1 - (seg.sy1 - seg.sy2) * 0.7); ctx.lineTo(bx1 + bw1, seg.sy1);
    ctx.lineTo(bx2 + bw2 * 0.4, seg.sy2); ctx.lineTo(bx2, seg.sy2 - (seg.sy1 - seg.sy2) * 0.4); ctx.lineTo(bx2 - bw2 * 0.4, seg.sy2);
    ctx.closePath(); ctx.fill();
  }
  if (seg.fog > 0.02) {
    ctx.fillStyle = hexA(theme.fog, seg.fog * 0.75);
    ctx.fillRect(0, seg.sy2, W, seg.sy1 - seg.sy2);
  }
}

function drawCheckers(ctx, seg) {
  const cols = 12;
  for (let i = 0; i < cols; i++) {
    const f1 = -1 + (i / cols) * 2, f2 = -1 + ((i + 1) / cols) * 2;
    ctx.fillStyle = i % 2 ? '#14161f' : '#f8f9fa';
    polygon(ctx,
      seg.sx1 + f1 * seg.sw1, seg.sy1, seg.sx1 + f2 * seg.sw1, seg.sy1,
      seg.sx2 + f2 * seg.sw2, seg.sy2, seg.sx2 + f1 * seg.sw2, seg.sy2, ctx.fillStyle);
  }
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// --- sky, sun, mountains, clouds ---------------------------------------------
function drawSky(ctx, G, W, H, theme) {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  g.addColorStop(0, theme.sky[0]);
  g.addColorStop(1, theme.sky[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const horizonY = H * 0.5;
  if (theme.sun === 'night') {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 90; i++) {
      const sx = ((i * 173.3 + G.skyOffset * 0.2) % (W + 40)) - 20;
      const sy = (i * 97.7) % (H * 0.42);
      ctx.globalAlpha = 0.35 + ((i * 29) % 10) / 16;
      ctx.fillRect(sx, sy, 2.4, 2.4);
    }
    ctx.globalAlpha = 1;
    // Moon with a bite.
    const mx = W * 0.8 - (G.skyOffset * 0.12 % 60), my = H * 0.14;
    ctx.fillStyle = '#f4f6ff';
    ctx.beginPath(); ctx.arc(mx, my, 34, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = theme.sky[0];
    ctx.beginPath(); ctx.arc(mx + 16, my - 8, 30, 0, Math.PI * 2); ctx.fill();
  } else {
    const sx = W * 0.79 - (G.skyOffset * 0.12 % 80), sy = theme.sun === 'dusk' ? H * 0.34 : H * 0.15;
    const glow = ctx.createRadialGradient(sx, sy, 8, sx, sy, 150);
    glow.addColorStop(0, theme.sun === 'dusk' ? 'rgba(255,170,90,0.95)' : 'rgba(255,246,190,0.95)');
    glow.addColorStop(0.35, theme.sun === 'dusk' ? 'rgba(255,140,80,0.45)' : 'rgba(255,240,160,0.4)');
    glow.addColorStop(1, 'rgba(255,240,160,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 160, sy - 160, 320, 320);
    ctx.fillStyle = theme.sun === 'dusk' ? '#ffb37a' : '#fff3b0';
    ctx.beginPath(); ctx.arc(sx, sy, theme.sun === 'dusk' ? 44 : 36, 0, Math.PI * 2); ctx.fill();
  }
  // Clouds, two parallax layers of puffy ellipses.
  for (let layer = 0; layer < 2; layer++) {
    const speed = layer === 0 ? 0.06 : 0.14;
    ctx.fillStyle = theme.sun === 'night' ? 'rgba(90,80,160,0.5)' : 'rgba(255,255,255,0.88)';
    for (let i = 0; i < 7; i++) {
      const cx = (((i * 331 + layer * 170 - G.skyOffset * speed) % (W + 420)) + W + 420) % (W + 420) - 210;
      const cy = 46 + ((i * 67 + layer * 53) % 150);
      const s = (layer === 0 ? 0.7 : 1.05) * (0.8 + ((i * 37) % 10) / 22);
      cloud(ctx, cx, cy, 120 * s);
    }
  }
  drawBlimp(ctx, G, W, theme);
  // Mountain ranges, far pale then near solid.
  mountainRange(ctx, W, horizonY, G.skyOffset * 0.22, theme.hills, 0.45, 130, 7);
  mountainRange(ctx, W, horizonY + 6, G.skyOffset * 0.45, theme.hills, 0.85, 88, 11);
  drawLandmark(ctx, G, W, horizonY, theme);
  // Ground base below horizon (segments paint over it).
  ctx.fillStyle = theme.ground[0];
  ctx.fillRect(0, horizonY, W, H - horizonY);
}

// A place you can point at: lighthouse + ferris wheel on the coastal circuits,
// ferris wheel alone over the balloon fields. Slow parallax, own art.
function drawLandmark(ctx, G, W, horizonY, theme) {
  const coastal = theme.scenery === 'palms';
  if (!coastal && theme.scenery !== 'balloons') return;
  const shift = ((G.skyOffset * 0.3) % (W + 700) + W + 700) % (W + 700);
  const baseY = horizonY + 26;
  if (coastal) {
    // Lighthouse on a rocky point, left of centre.
    const lx = 235 - shift * 0.35;
    ctx.fillStyle = '#5c6474';
    ctx.beginPath();
    ctx.moveTo(lx - 74, baseY); ctx.lineTo(lx - 34, baseY - 26); ctx.lineTo(lx + 38, baseY - 22);
    ctx.lineTo(lx + 76, baseY); ctx.closePath(); ctx.fill();
    for (let i = 0; i < 5; i++) {
      const t0 = i / 5, t1 = (i + 1) / 5;
      const w0 = 30 - t0 * 11, w1 = 30 - t1 * 11;
      ctx.fillStyle = i % 2 ? '#e63946' : '#f8f9fa';
      ctx.beginPath();
      ctx.moveTo(lx - w0, baseY - 20 - t0 * 128);
      ctx.lineTo(lx + w0, baseY - 20 - t0 * 128);
      ctx.lineTo(lx + w1, baseY - 20 - t1 * 128);
      ctx.lineTo(lx - w1, baseY - 20 - t1 * 128);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#22263a';
    ctx.fillRect(lx - 17, baseY - 162, 34, 16);
    const lampGlow = ctx.createRadialGradient(lx, baseY - 154, 2, lx, baseY - 154, 44);
    lampGlow.addColorStop(0, 'rgba(255,240,170,0.95)');
    lampGlow.addColorStop(1, 'rgba(255,240,170,0)');
    ctx.fillStyle = lampGlow;
    ctx.fillRect(lx - 46, baseY - 198, 92, 88);
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath(); ctx.arc(lx, baseY - 154, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#b5523c';
    ctx.beginPath();
    ctx.moveTo(lx - 21, baseY - 162); ctx.lineTo(lx, baseY - 182); ctx.lineTo(lx + 21, baseY - 162);
    ctx.closePath(); ctx.fill();
  }
  // Ferris wheel, right of centre, cabins turning slowly.
  const fx = W - 300 - shift * 0.35, fy = baseY - 118, fr = 104;
  ctx.strokeStyle = theme.sun === 'night' ? '#8fd8ff' : '#3a4460';
  ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(fx - 52, baseY); ctx.lineTo(fx, fy);
  ctx.moveTo(fx + 52, baseY); ctx.lineTo(fx, fy);
  ctx.stroke();
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(fx, fy, fr, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(fx, fy, fr * 0.62, 0, Math.PI * 2); ctx.stroke();
  const cabinColours = ['#e63946', '#ffd23f', '#4cc9f0', '#80ed99', '#ff8fab', '#f77f00'];
  for (let i = 0; i < 10; i++) {
    const a = G.time * 0.12 + (i / 10) * Math.PI * 2;
    const px = fx + Math.cos(a) * fr, py = fy + Math.sin(a) * fr;
    ctx.strokeStyle = theme.sun === 'night' ? 'rgba(143,216,255,0.7)' : 'rgba(58,68,96,0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(px, py); ctx.stroke();
    ctx.fillStyle = cabinColours[i % cabinColours.length];
    roundRect(ctx, px - 13, py - 2, 26, 20, 6); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(px - 8, py + 3, 16, 7);
  }
  ctx.fillStyle = theme.accent;
  ctx.beginPath(); ctx.arc(fx, fy, 11, 0, Math.PI * 2); ctx.fill();
}

// The circuit blimp, name on its side, holding a slow station in the
// left-of-centre sky BELOW the HUD panels: the lap panel ends at x=274 and
// the WEAVE panel spans x=450..830, both ending by y=116, so a smaller
// envelope on a y~180 lane (top edge ~155) never touches either. Its
// bounded drift (centre 256, amplitude 77, half-width ~80) keeps most of
// the envelope left of the knockout strip (x=310..970, y=124..186) instead
// of hiding behind it, and clear of the item slot and minimap on the
// right. It fades out entirely behind the results overlay so YOU WIN!
// reads clean, and sits dimmer behind the countdown lights, which own the
// centre of that frame.
function drawBlimp(ctx, G, W, theme) {
  const alpha = G.state === 'race' ? 1 : G.state === 'countdown' ? 0.4 : 0;
  if (alpha <= 0) return;
  const bx = W * 0.2 + Math.sin(G.time * 0.05 - 0.6 + G.skyOffset * 0.0015) * W * 0.06;
  const by = 180 + Math.sin(G.time * 0.4) * 5;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(bx, by);
  ctx.scale(0.62, 0.62);
  // Tail fins.
  ctx.fillStyle = theme.accent;
  ctx.beginPath();
  ctx.moveTo(88, -6); ctx.lineTo(122, -34); ctx.lineTo(128, -4); ctx.lineTo(96, 8);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(88, 10); ctx.lineTo(120, 34); ctx.lineTo(126, 6); ctx.lineTo(96, -2);
  ctx.closePath(); ctx.fill();
  // Envelope with a lit top and shaded belly.
  const env = ctx.createLinearGradient(0, -42, 0, 42);
  env.addColorStop(0, '#ffffff'); env.addColorStop(0.45, '#eef4fb'); env.addColorStop(1, '#b9c9dd');
  ctx.fillStyle = env;
  ctx.beginPath(); ctx.ellipse(0, 0, 118, 40, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(30,45,80,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = theme.accent;
  ctx.beginPath(); ctx.ellipse(0, 16, 112, 22, 0, 0, Math.PI); ctx.fill();
  ctx.fillStyle = '#173a5e';
  ctx.font = '900 25px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('WAKEWEAVE', -6, -8);
  // Gondola.
  ctx.strokeStyle = 'rgba(40,50,80,0.7)'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-34, 34); ctx.lineTo(-24, 50);
  ctx.moveTo(30, 34); ctx.lineTo(22, 50);
  ctx.stroke();
  ctx.fillStyle = '#2c3049';
  roundRect(ctx, -30, 48, 58, 17, 7); ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  for (let i = 0; i < 4; i++) ctx.fillRect(-22 + i * 13, 53, 8, 7);
  ctx.restore();
}

function cloud(ctx, cx, cy, w) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, w * 0.5, w * 0.16, 0, 0, Math.PI * 2);
  ctx.ellipse(cx - w * 0.28, cy + w * 0.04, w * 0.3, w * 0.12, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + w * 0.3, cy + w * 0.03, w * 0.32, w * 0.13, 0, 0, Math.PI * 2);
  ctx.ellipse(cx - w * 0.05, cy - w * 0.1, w * 0.3, w * 0.15, 0, 0, Math.PI * 2);
  ctx.fill();
}

function mountainRange(ctx, W, baseY, offset, colour, alpha, height, peaks) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(0, baseY);
  const step = W / peaks;
  const shift = ((offset % (step * 2)) + step * 2) % (step * 2);
  for (let i = -2; i <= peaks + 2; i++) {
    const px = i * step - shift;
    const ph = height * (0.55 + 0.45 * Math.abs(Math.sin(i * 2.39)));
    ctx.lineTo(px + step / 2, baseY - ph);
    ctx.lineTo(px + step, baseY);
  }
  ctx.lineTo(W, baseY);
  ctx.closePath(); ctx.fill();
  // Snow / light caps.
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = -2; i <= peaks + 2; i++) {
    const px = i * step - shift + step / 2;
    const ph = height * (0.55 + 0.45 * Math.abs(Math.sin(i * 2.39)));
    if (ph > height * 0.78) {
      ctx.beginPath();
      ctx.moveTo(px - step * 0.09, baseY - ph + ph * 0.18);
      ctx.lineTo(px, baseY - ph);
      ctx.lineTo(px + step * 0.09, baseY - ph + ph * 0.18);
      ctx.lineTo(px + step * 0.03, baseY - ph + ph * 0.13);
      ctx.lineTo(px, baseY - ph + ph * 0.2);
      ctx.lineTo(px - step * 0.03, baseY - ph + ph * 0.13);
      ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}

// --- roadside sprites ----------------------------------------------------------
const SPRITE_WORLD_W = {
  tree: 900, pine: 900, palm: 980, cactus: 680, rock: 760, lamp: 380,
  house: 1650, bamboo: 620, sign: 950, banner: 680, balloon: 1050,
  grandstand: 2700, cornerboard: 1280, shortcutgate: 1400,
  billboard: 2150, tyrestack: 520, cone: 300, chevron: 820, fence: 980, flowers: 760,
};

function drawSprite(ctx, G, seg, sprite, theme) {
  const scale = seg.scale1;
  let destW = SPRITE_WORLD_W[sprite.kind] * sprite.scale * scale * 640;
  // A shortcut sign at the camera would crop into a billboard of its own;
  // clamp it instead of dropping it, so it shrinks past rather than popping.
  if (sprite.kind === 'shortcutgate') destW = Math.min(destW, 300);
  // Grandstands and billboards are allowed nearer/larger than trees: they sit
  // further from the road, so a big one frames the shot instead of eating it.
  // Fencing caps much smaller: a near fence panel is mostly horizontal rails,
  // and at tree size those rails streak across the whole foreground.
  const cap = sprite.kind === 'grandstand' || sprite.kind === 'billboard' ? 600
    : sprite.kind === 'fence' ? 250
    : sprite.kind === 'shortcutgate' ? 300 : 410;
  if (destW < 3 || destW > cap) return; // too far to read, or so near it would swallow the frame
  const destX = seg.sx1 + sprite.offset * seg.sw1;
  let destY = seg.sy1;
  if (sprite.high) destY -= destW * (1.15 + Math.sin(G.time * 0.7 + sprite.seed * 9) * 0.08);
  const clipH = seg.clip - (destY - destW * 1.6);
  if (clipH <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(destX - destW, 0, destW * 2, seg.clip);
  ctx.clip();
  if (sprite.kind === 'fence') {
    // Catch fencing lives on the grass: clip it outside the kerb line of its
    // own segment, so no rail or mesh line can cross the asphalt or a kart
    // silhouette, however near the panel is.
    const edge = seg.sx1 + Math.sign(sprite.offset) * seg.sw1 * 1.24;
    ctx.beginPath();
    if (sprite.offset > 0) ctx.rect(edge, 0, 1280 - edge, seg.clip);
    else ctx.rect(0, 0, edge, seg.clip);
    ctx.clip();
  }
  const draw = SPRITE_DRAW[sprite.kind];
  if (draw) draw(ctx, destX, destY, destW, sprite, theme, G.time);
  if (seg.fog > 0.05) {
    ctx.fillStyle = hexA(theme.fog, seg.fog * 0.7);
    ctx.fillRect(destX - destW, destY - destW * 1.7, destW * 2, destW * 1.7);
  }
  ctx.restore();
}

const SPRITE_DRAW = {
  tree(ctx, x, y, w, s) {
    // Tapered trunk with a branch fork and root flare.
    ctx.fillStyle = '#6e4a2f';
    ctx.beginPath();
    ctx.moveTo(x - w * 0.07, y);
    ctx.quadraticCurveTo(x - w * 0.035, y - w * 0.3, x - w * 0.16, y - w * 0.52);
    ctx.lineTo(x - w * 0.1, y - w * 0.56);
    ctx.quadraticCurveTo(x - w * 0.02, y - w * 0.42, x + w * 0.02, y - w * 0.58);
    ctx.quadraticCurveTo(x + w * 0.08, y - w * 0.44, x + w * 0.18, y - w * 0.54);
    ctx.lineTo(x + w * 0.2, y - w * 0.48);
    ctx.quadraticCurveTo(x + w * 0.05, y - w * 0.3, x + w * 0.07, y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(x, y, w * 0.16, w * 0.035, 0, 0, Math.PI * 2); ctx.fill();
    // Layered canopy: dark under-storey, mid tone, lit crown puffs.
    const puffs = [
      [-0.3, 0.58, 0.3, '#1e7a3c'], [0.3, 0.58, 0.3, '#1e7a3c'], [0, 0.66, 0.38, '#238544'],
      [-0.24, 0.74, 0.3, '#2b9348'], [0.24, 0.74, 0.3, '#2b9348'], [0, 0.86, 0.34, '#38b25c'],
      [-0.13, 0.92, 0.22, '#57cc7a'], [0.15, 0.9, 0.2, '#4cc465'],
    ];
    for (const [px, py, pr, c] of puffs) {
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(x + px * w, y - py * w, pr * w, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath(); ctx.arc(x - w * 0.16, y - w * 0.98, w * 0.13, 0, Math.PI * 2); ctx.fill();
    // A few fruit dots for scale.
    ctx.fillStyle = '#ffd23f';
    for (let i = 0; i < 5; i++) {
      const fx = x + Math.sin(s.seed * 40 + i * 2.4) * w * 0.3;
      const fy = y - w * (0.62 + ((i * 37) % 10) / 28);
      ctx.beginPath(); ctx.arc(fx, fy, Math.max(1.2, w * 0.02), 0, Math.PI * 2); ctx.fill();
    }
  },
  pine(ctx, x, y, w, s, theme) {
    const snow = theme.scenery === 'snowpines';
    ctx.fillStyle = '#5a3d28';
    ctx.fillRect(x - w * 0.04, y - w * 0.2, w * 0.08, w * 0.2);
    for (let i = 0; i < 3; i++) {
      const tw = w * (0.52 - i * 0.13), ty = y - w * (0.16 + i * 0.34);
      ctx.fillStyle = snow ? ['#2d6a4f', '#35855f', '#40916c'][i] : ['#1b4332', '#245c44', '#2d6a4f'][i];
      ctx.beginPath();
      ctx.moveTo(x - tw, ty); ctx.lineTo(x, ty - w * 0.52); ctx.lineTo(x + tw, ty);
      ctx.closePath(); ctx.fill();
      if (snow) {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.moveTo(x - tw * 0.42, ty - w * 0.3); ctx.lineTo(x, ty - w * 0.52); ctx.lineTo(x + tw * 0.42, ty - w * 0.3);
        ctx.lineTo(x, ty - w * 0.22); ctx.closePath(); ctx.fill();
      }
    }
  },
  palm(ctx, x, y, w, s, theme, time) {
    // Tapered, ringed trunk leaning over the road.
    ctx.fillStyle = '#8a6a45';
    ctx.beginPath();
    ctx.moveTo(x - w * 0.055, y);
    ctx.quadraticCurveTo(x + w * 0.06, y - w * 0.55, x + w * 0.26, y - w * 0.92);
    ctx.lineTo(x + w * 0.34, y - w * 0.92);
    ctx.quadraticCurveTo(x + w * 0.16, y - w * 0.55, x + w * 0.055, y);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,62,36,0.65)'; ctx.lineWidth = Math.max(1, w * 0.016);
    for (let i = 1; i < 6; i++) {
      const t = i / 6, rx = x + w * (0.02 + t * t * 0.24), ry = y - w * 0.92 * t;
      ctx.beginPath(); ctx.moveTo(rx - w * 0.045, ry); ctx.lineTo(rx + w * 0.045, ry - w * 0.02); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(x, y, w * 0.14, w * 0.03, 0, 0, Math.PI * 2); ctx.fill();
    const tx = x + w * 0.3, ty = y - w * 0.92;
    // Two-tone fronds: dark under-layer, lit top layer, drooping tips.
    for (const [tone, lw, lift] of [['#1e7a3c', 0.062, 0], ['#38b25c', 0.042, 0.035]]) {
      ctx.strokeStyle = tone; ctx.lineWidth = w * lw; ctx.lineCap = 'round';
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + Math.sin(time * 1.4 + s.seed * 8) * 0.05;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.quadraticCurveTo(tx + Math.cos(a) * w * 0.32, ty + Math.sin(a) * w * 0.16 - w * (0.16 + lift),
          tx + Math.cos(a) * w * 0.54, ty + Math.sin(a) * w * 0.3 + w * 0.1);
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#6e4a2f';
    ctx.beginPath(); ctx.arc(tx - w * 0.05, ty + w * 0.05, w * 0.06, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(tx + w * 0.06, ty + w * 0.06, w * 0.055, 0, Math.PI * 2); ctx.fill();
  },
  cactus(ctx, x, y, w) {
    ctx.fillStyle = '#2b9348';
    roundRect(ctx, x - w * 0.13, y - w * 0.95, w * 0.26, w * 0.95, w * 0.13); ctx.fill();
    roundRect(ctx, x - w * 0.42, y - w * 0.72, w * 0.17, w * 0.42, w * 0.08); ctx.fill();
    roundRect(ctx, x + w * 0.25, y - w * 0.6, w * 0.17, w * 0.34, w * 0.08); ctx.fill();
    ctx.fillStyle = '#57cc7a';
    ctx.fillRect(x - w * 0.05, y - w * 0.9, w * 0.06, w * 0.85);
    ctx.fillStyle = '#ff8fab';
    ctx.beginPath(); ctx.arc(x, y - w * 0.97, w * 0.07, 0, Math.PI * 2); ctx.fill();
  },
  rock(ctx, x, y, w, s) {
    const g = ctx.createLinearGradient(x, y - w * 0.6, x, y);
    g.addColorStop(0, '#9aa3b5'); g.addColorStop(1, '#5c6474');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - w * 0.5, y);
    ctx.lineTo(x - w * 0.34, y - w * (0.4 + s.seed * 0.25));
    ctx.lineTo(x + w * 0.05, y - w * 0.62);
    ctx.lineTo(x + w * 0.42, y - w * 0.34);
    ctx.lineTo(x + w * 0.5, y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.moveTo(x - w * 0.34, y - w * (0.4 + s.seed * 0.25));
    ctx.lineTo(x + w * 0.05, y - w * 0.62);
    ctx.lineTo(x + w * 0.1, y - w * 0.3);
    ctx.lineTo(x - w * 0.14, y - w * 0.26);
    ctx.closePath(); ctx.fill();
  },
  lamp(ctx, x, y, w, s, theme) {
    ctx.strokeStyle = '#2c3044'; ctx.lineWidth = Math.max(1.5, w * 0.07);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - w * 1.5); ctx.stroke();
    const glow = ctx.createRadialGradient(x, y - w * 1.55, 1, x, y - w * 1.55, w * 0.55);
    glow.addColorStop(0, 'rgba(255,230,160,0.95)');
    glow.addColorStop(1, 'rgba(255,230,160,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - w * 0.55, y - w * 2.1, w * 1.1, w * 1.1);
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath(); ctx.arc(x, y - w * 1.55, w * 0.13, 0, Math.PI * 2); ctx.fill();
  },
  house(ctx, x, y, w, s, theme) {
    const wall = ['#f4e3c8', '#e8b4b8', '#b8d8e8', '#f9e2ae'][Math.floor(s.seed * 4) % 4];
    const roof = ['#b5523c', '#5a4a7a', '#386641', '#8a3a4a'][Math.floor(s.seed * 7) % 4];
    ctx.fillStyle = wall;
    ctx.fillRect(x - w * 0.42, y - w * 0.52, w * 0.84, w * 0.52);
    ctx.fillStyle = roof;
    ctx.beginPath();
    ctx.moveTo(x - w * 0.5, y - w * 0.52); ctx.lineTo(x, y - w * 0.86); ctx.lineTo(x + w * 0.5, y - w * 0.52);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = theme.sun === 'day' ? '#7ab8d8' : '#ffd98a';
    ctx.fillRect(x - w * 0.3, y - w * 0.42, w * 0.18, w * 0.2);
    ctx.fillRect(x + w * 0.12, y - w * 0.42, w * 0.18, w * 0.2);
    ctx.fillStyle = '#6e4a2f';
    ctx.fillRect(x - w * 0.07, y - w * 0.3, w * 0.14, w * 0.3);
  },
  bamboo(ctx, x, y, w, s) {
    for (let i = -2; i <= 2; i++) {
      const bx = x + i * w * 0.16, bh = w * (1.15 + ((s.seed * 10 + i * 3) % 5) / 9);
      ctx.fillStyle = i % 2 ? '#57a85a' : '#6fbf6a';
      ctx.fillRect(bx - w * 0.035, y - bh, w * 0.07, bh);
      ctx.fillStyle = 'rgba(30,80,40,0.55)';
      for (let j = 1; j < 5; j++) ctx.fillRect(bx - w * 0.035, y - bh * j / 5, w * 0.07, Math.max(1, w * 0.02));
      ctx.strokeStyle = '#40916c'; ctx.lineWidth = Math.max(1, w * 0.03);
      ctx.beginPath();
      ctx.moveTo(bx, y - bh);
      ctx.quadraticCurveTo(bx + w * 0.2, y - bh - w * 0.12, bx + w * 0.3, y - bh + w * 0.04);
      ctx.stroke();
    }
  },
  sign(ctx, x, y, w, s, theme, time) {
    ctx.fillStyle = '#22263a';
    ctx.fillRect(x - w * 0.3, y - w * 0.95, w * 0.6, w * 0.95);
    const colours = ['#ff4fd8', '#4cc9f0', '#ffd23f', '#80ed99'];
    const c = colours[Math.floor(s.seed * 4) % 4];
    ctx.strokeStyle = c; ctx.lineWidth = Math.max(1.5, w * 0.035);
    ctx.strokeRect(x - w * 0.26, y - w * 0.9, w * 0.52, w * 0.8);
    ctx.fillStyle = c;
    ctx.font = `900 ${Math.round(w * 0.3)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const glyphs = ['麺', '酒', '宿', '遊'];
    ctx.fillText(glyphs[Math.floor(s.seed * 4) % 4], x, y - w * 0.62);
    ctx.font = `700 ${Math.round(w * 0.11)}px system-ui, sans-serif`;
    ctx.fillText('KART', x, y - w * 0.28);
  },
  banner(ctx, x, y, w, s, theme, time) {
    ctx.strokeStyle = '#3a3f52'; ctx.lineWidth = Math.max(1.5, w * 0.04); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - w * 1.55); ctx.stroke();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath(); ctx.arc(x, y - w * 1.58, w * 0.045, 0, Math.PI * 2); ctx.fill();
    const wave = Math.sin(time * 5 + s.seed * 12) * w * 0.06;
    const dir = s.offset < 0 ? 1 : -1;
    // Striped racing flag, accent over white.
    for (const [dy, c] of [[0, theme.accent], [0.17, '#f8f9fa'], [0.34, theme.accent]]) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.moveTo(x, y - w * (1.52 - dy));
      ctx.quadraticCurveTo(x + dir * w * 0.42, y - w * (1.44 - dy) + wave, x + dir * w * 0.82, y - w * (1.3 - dy) + wave);
      ctx.quadraticCurveTo(x + dir * w * 0.42, y - w * (1.3 - dy) + wave, x, y - w * (1.35 - dy));
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(20,22,44,0.85)';
    ctx.beginPath(); ctx.arc(x + dir * w * 0.3, y - w * 1.36 + wave * 0.6, w * 0.07, 0, Math.PI * 2); ctx.fill();
  },
  balloon(ctx, x, y, w, s, theme) {
    const colours = [['#e63946', '#f8f9fa'], ['#118ab2', '#ffd166'], ['#ff4fd8', '#4cc9f0'], ['#80b918', '#ffff3f']];
    const [c1, c2] = colours[Math.floor(s.seed * 4) % 4];
    const by = y - w * 0.55;
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 ? c2 : c1;
      ctx.beginPath();
      ctx.ellipse(x, by, w * 0.42 * Math.cos((i - 2) * 0.42), w * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(40,40,60,0.7)'; ctx.lineWidth = Math.max(1, w * 0.015);
    ctx.beginPath();
    ctx.moveTo(x - w * 0.2, by + w * 0.42); ctx.lineTo(x - w * 0.09, y - w * 0.16);
    ctx.moveTo(x + w * 0.2, by + w * 0.42); ctx.lineTo(x + w * 0.09, y - w * 0.16);
    ctx.stroke();
    ctx.fillStyle = '#8a6a45';
    ctx.fillRect(x - w * 0.11, y - w * 0.17, w * 0.22, w * 0.17);
  },
  grandstand(ctx, x, y, w, s, theme, time) {
    // Tiered stand with a dotted crowd and a roof, facing the road.
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#3a4460';
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, 0); ctx.lineTo(w * 0.5, 0); ctx.lineTo(w * 0.34, -w * 0.42); ctx.lineTo(-w * 0.34, -w * 0.42);
    ctx.closePath(); ctx.fill();
    const crowd = ['#e63946', '#ffd23f', '#4cc9f0', '#f8f9fa', '#80ed99', '#ff8fab'];
    for (let row = 0; row < 9; row++) {
      for (let i = 0; i < 34; i++) {
        const cxp = -w * 0.45 + (i / 33) * w * 0.9 + (row % 2) * w * 0.008;
        const cyp = -w * 0.04 - row * w * 0.042 + Math.sin(time * 6 + i * 1.3 + row) * w * 0.004;
        ctx.fillStyle = crowd[(i * 7 + row * 3) % crowd.length];
        ctx.beginPath(); ctx.arc(cxp, cyp, w * 0.0095, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.fillStyle = '#2c3a56';
    ctx.beginPath();
    ctx.moveTo(-w * 0.56, -w * 0.46); ctx.lineTo(w * 0.56, -w * 0.46);
    ctx.lineTo(w * 0.44, -w * 0.58); ctx.lineTo(-w * 0.44, -w * 0.58);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = theme.accent;
    ctx.fillRect(-w * 0.56, -w * 0.475, w * 1.12, w * 0.028);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = `900 ${Math.round(w * 0.07)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (w > 90) ctx.fillText('WAKEWEAVE', 0, -w * 0.52);
    // Pennant flags along the roofline, snapping in the wind.
    const flagColours = ['#e63946', '#ffd23f', '#4cc9f0', '#80ed99', '#ff8fab'];
    for (let i = 0; i < 7; i++) {
      const fx = -w * 0.42 + (i / 6) * w * 0.84;
      const wave = Math.sin(time * 6 + i * 1.7 + s.seed * 9) * w * 0.012;
      ctx.strokeStyle = '#2c3044'; ctx.lineWidth = Math.max(1, w * 0.008);
      ctx.beginPath(); ctx.moveTo(fx, -w * 0.58); ctx.lineTo(fx, -w * 0.72); ctx.stroke();
      ctx.fillStyle = flagColours[i % flagColours.length];
      ctx.beginPath();
      ctx.moveTo(fx, -w * 0.72);
      ctx.lineTo(fx + w * 0.075, -w * 0.685 + wave);
      ctx.lineTo(fx, -w * 0.645);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  },
  cornerboard(ctx, x, y, w, s, theme) {
    ctx.fillStyle = '#3a3f52';
    ctx.fillRect(x - w * 0.03, y - w * 0.42, w * 0.06, w * 0.42);
    ctx.fillStyle = '#173a5e';
    roundRect(ctx, x - w * 0.52, y - w * 0.78, w * 1.04, w * 0.4, w * 0.05); ctx.fill();
    ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = Math.max(1.5, w * 0.03); ctx.stroke();
    if (w > 55 && s.text) {
      ctx.fillStyle = '#ffffff';
      let size = w * 0.15;
      ctx.font = `800 ${Math.round(size)}px system-ui, sans-serif`;
      while (ctx.measureText(s.text).width > w * 0.94 && size > 7) {
        size *= 0.9;
        ctx.font = `800 ${Math.round(size)}px system-ui, sans-serif`;
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(s.text, x, y - w * 0.58);
    }
  },
  shortcutgate(ctx, x, y, w, s, theme, time) {
    // A glowing arch over the cut mouth with a board naming the line —
    // WAKE GATE cyan, GUST CUT green, RAIL LEDGE yellow — chevrons pointing
    // in, gate posts either side. The name is the point: it must read in a
    // screenshot, so the board is wide and the type is fitted to it.
    const colours = { wake: '#40e0ff', gust: '#57cc7a', rail: '#ffd23f' };
    const colour = colours[s.cutKind] || '#80ed99';
    const pulse = 0.78 + Math.sin(time * 4) * 0.22;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(2.5, w * 0.075);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - w * 0.44, y);
    ctx.lineTo(x - w * 0.44, y - w * 0.74);
    ctx.quadraticCurveTo(x, y - w * 1.06, x + w * 0.44, y - w * 0.74);
    ctx.lineTo(x + w * 0.44, y);
    ctx.stroke();
    ctx.restore();
    // Gate posts with striped caps.
    for (const px of [x - w * 0.44, x + w * 0.44]) {
      ctx.fillStyle = '#2c3049';
      ctx.fillRect(px - w * 0.045, y - w * 0.78, w * 0.09, w * 0.78);
      ctx.fillStyle = colour;
      ctx.fillRect(px - w * 0.06, y - w * 0.86, w * 0.12, w * 0.1);
    }
    ctx.fillStyle = '#101c33';
    roundRect(ctx, x - w * 0.58, y - w * 1.24, w * 1.16, w * 0.3, w * 0.06); ctx.fill();
    ctx.strokeStyle = colour; ctx.lineWidth = Math.max(2, w * 0.032); ctx.stroke();
    if (w > 46 && s.text) {
      ctx.fillStyle = '#ffffff';
      let size = w * 0.19;
      ctx.font = `900 ${Math.round(size)}px system-ui, sans-serif`;
      while (ctx.measureText(s.text).width > w * 1.06 && size > 8) {
        size *= 0.92;
        ctx.font = `900 ${Math.round(size)}px system-ui, sans-serif`;
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(s.text, x, y - w * 1.08);
    }
    ctx.fillStyle = colour;
    for (let i = 0; i < 2; i++) {
      const cy = y - w * (0.22 + i * 0.26);
      ctx.beginPath();
      ctx.moveTo(x - w * 0.17, cy); ctx.lineTo(x, cy - w * 0.14); ctx.lineTo(x + w * 0.17, cy);
      ctx.lineTo(x + w * 0.17, cy + w * 0.08); ctx.lineTo(x, cy - w * 0.06); ctx.lineTo(x - w * 0.17, cy + w * 0.08);
      ctx.closePath(); ctx.fill();
    }
  },
  billboard(ctx, x, y, w, s, theme) {
    // Trackside hoarding on two posts, angled to face the oncoming karts.
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(10,12,30,0.25)';
    ctx.beginPath(); ctx.ellipse(0, 0, w * 0.5, w * 0.045, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3a3f52';
    ctx.fillRect(-w * 0.36, -w * 0.34, w * 0.055, w * 0.34);
    ctx.fillRect(w * 0.3, -w * 0.34, w * 0.055, w * 0.34);
    const panel = ctx.createLinearGradient(0, -w * 0.78, 0, -w * 0.3);
    panel.addColorStop(0, '#173a5e'); panel.addColorStop(1, '#0e2440');
    ctx.fillStyle = panel;
    roundRect(ctx, -w * 0.52, -w * 0.8, w * 1.04, w * 0.52, w * 0.04); ctx.fill();
    ctx.strokeStyle = theme.accent; ctx.lineWidth = Math.max(2, w * 0.028); ctx.stroke();
    // Accent stripe + a little S-ribbon mark, the game's signature in miniature.
    ctx.fillStyle = theme.accent;
    ctx.fillRect(-w * 0.52, -w * 0.8, w * 1.04, w * 0.07);
    ctx.strokeStyle = '#7df9ff'; ctx.lineWidth = Math.max(2, w * 0.035); ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const px = -w * 0.42 + t * w * 0.84;
      const py = -w * 0.4 + Math.sin(t * Math.PI * 2) * w * 0.045;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    if (w > 70 && s.text) {
      ctx.fillStyle = '#ffffff';
      let size = w * 0.17;
      ctx.font = `900 ${Math.round(size)}px system-ui, sans-serif`;
      while (ctx.measureText(s.text).width > w * 0.94 && size > 8) {
        size *= 0.9;
        ctx.font = `900 ${Math.round(size)}px system-ui, sans-serif`;
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(s.text, 0, -w * 0.58);
    }
    ctx.restore();
  },
  tyrestack(ctx, x, y, w, s) {
    // Three stacked tyres, painted red/white, with a dark hollow on top.
    ctx.fillStyle = 'rgba(10,12,30,0.28)';
    ctx.beginPath(); ctx.ellipse(x, y, w * 0.46, w * 0.09, 0, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 3; i++) {
      const ty = y - w * (0.16 + i * 0.27);
      ctx.fillStyle = i % 2 ? '#f8f9fa' : '#e63946';
      roundRect(ctx, x - w * 0.42, ty - w * 0.14, w * 0.84, w * 0.28, w * 0.12); ctx.fill();
      ctx.fillStyle = 'rgba(10,12,30,0.22)';
      roundRect(ctx, x - w * 0.42, ty + w * 0.05, w * 0.84, w * 0.09, w * 0.04); ctx.fill();
    }
    ctx.fillStyle = '#22263a';
    ctx.beginPath(); ctx.ellipse(x, y - w * 0.84, w * 0.24, w * 0.075, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = Math.max(1, w * 0.03);
    ctx.beginPath(); ctx.ellipse(x, y - w * 0.84, w * 0.24, w * 0.075, 0, 0, Math.PI * 2); ctx.stroke();
  },
  cone(ctx, x, y, w) {
    ctx.fillStyle = 'rgba(10,12,30,0.28)';
    ctx.beginPath(); ctx.ellipse(x, y, w * 0.42, w * 0.09, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3a3f52';
    ctx.fillRect(x - w * 0.4, y - w * 0.09, w * 0.8, w * 0.09);
    ctx.fillStyle = '#ff7a3c';
    ctx.beginPath();
    ctx.moveTo(x - w * 0.3, y - w * 0.08); ctx.lineTo(x - w * 0.07, y - w * 0.92);
    ctx.lineTo(x + w * 0.07, y - w * 0.92); ctx.lineTo(x + w * 0.3, y - w * 0.08);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f8f9fa';
    ctx.beginPath();
    ctx.moveTo(x - w * 0.2, y - w * 0.42); ctx.lineTo(x - w * 0.13, y - w * 0.66);
    ctx.lineTo(x + w * 0.13, y - w * 0.66); ctx.lineTo(x + w * 0.2, y - w * 0.42);
    ctx.closePath(); ctx.fill();
  },
  chevron(ctx, x, y, w, s) {
    // Corner-entry chevron board: three bold arrows pointing through the turn.
    const dir = s.dir || 1;
    ctx.fillStyle = '#3a3f52';
    ctx.fillRect(x - w * 0.035, y - w * 0.4, w * 0.07, w * 0.4);
    ctx.fillStyle = '#173a5e';
    roundRect(ctx, x - w * 0.5, y - w * 0.82, w, w * 0.46, w * 0.05); ctx.fill();
    ctx.strokeStyle = '#f8f9fa'; ctx.lineWidth = Math.max(1.5, w * 0.03); ctx.stroke();
    ctx.fillStyle = '#ffd23f';
    for (let i = 0; i < 3; i++) {
      const cxp = x + dir * (i - 1) * w * 0.27;
      ctx.beginPath();
      ctx.moveTo(cxp - dir * w * 0.1, y - w * 0.74);
      ctx.lineTo(cxp + dir * w * 0.12, y - w * 0.59);
      ctx.lineTo(cxp - dir * w * 0.1, y - w * 0.44);
      ctx.lineTo(cxp - dir * w * 0.1, y - w * 0.56);
      ctx.lineTo(cxp - dir * w * 0.02, y - w * 0.59);
      ctx.lineTo(cxp - dir * w * 0.1, y - w * 0.62);
      ctx.closePath(); ctx.fill();
    }
  },
  fence(ctx, x, y, w, s, theme) {
    // Catch fencing: posts, two rails and a light mesh, kerb to scenery.
    // Alphas stay soft (softer still at night, where pale mesh on dark
    // ground turns to noise) — the posts carry the read, not the rails.
    const h = w * 0.52;
    const night = theme.sun === 'night';
    ctx.strokeStyle = `rgba(220,230,245,${night ? 0.1 : 0.16})`;
    ctx.lineWidth = Math.max(1, w * 0.012);
    for (let i = 0; i <= 6; i++) {
      const fx = x - w * 0.5 + (i / 6) * w;
      ctx.beginPath(); ctx.moveTo(fx, y); ctx.lineTo(fx + w * 0.06, y - h); ctx.stroke();
    }
    ctx.strokeStyle = `rgba(240,246,255,${night ? 0.18 : 0.28})`;
    ctx.lineWidth = Math.max(1.2, w * 0.02);
    ctx.beginPath(); ctx.moveTo(x - w * 0.5, y - h); ctx.lineTo(x + w * 0.56, y - h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - w * 0.5, y - h * 0.55); ctx.lineTo(x + w * 0.53, y - h * 0.55); ctx.stroke();
    ctx.strokeStyle = 'rgba(58,68,96,0.85)'; ctx.lineWidth = Math.max(1.5, w * 0.035);
    for (const fx of [x - w * 0.5, x, x + w * 0.5]) {
      ctx.beginPath(); ctx.moveTo(fx, y); ctx.lineTo(fx + w * 0.06, y - h * 1.04); ctx.stroke();
    }
    ctx.save();
    ctx.globalAlpha = night ? 0.28 : 0.38;
    ctx.fillStyle = theme.accent;
    ctx.fillRect(x - w * 0.5, y - h * 0.16, w * 1.03, Math.max(2, w * 0.03));
    ctx.restore();
  },
  flowers(ctx, x, y, w, s, theme) {
    // A flower bed strip along the kerb: green mound, bright heads.
    ctx.fillStyle = theme.sun === 'night' ? '#2d5a44' : '#2b7a3c';
    ctx.beginPath(); ctx.ellipse(x, y - w * 0.06, w * 0.52, w * 0.17, 0, 0, Math.PI * 2); ctx.fill();
    const heads = ['#ff8fab', '#ffd23f', '#f8f9fa', '#ff4fd8', '#ff7a3c'];
    for (let i = 0; i < 14; i++) {
      const fx = x + Math.sin(s.seed * 31 + i * 2.7) * w * 0.44;
      const fy = y - w * (0.1 + ((i * 37) % 10) / 55);
      ctx.fillStyle = heads[(i + Math.floor(s.seed * 5)) % heads.length];
      ctx.beginPath(); ctx.arc(fx, fy, Math.max(1.3, w * 0.033), 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath(); ctx.arc(fx, fy, Math.max(0.8, w * 0.018), 0, Math.PI * 2); ctx.fill();
    }
  },
};

function drawGantry(ctx, G, seg, theme) {
  const x1 = seg.sx1 - seg.sw1 * 1.18, x2 = seg.sx1 + seg.sw1 * 1.18;
  const baseY = seg.sy1, topY = seg.sy1 - seg.sw1 * 0.92;
  if (seg.sw1 < 24) return;
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, 1280, seg.clip); ctx.clip();
  for (const px of [x1, x2]) {
    const g = ctx.createLinearGradient(px - seg.sw1 * 0.05, 0, px + seg.sw1 * 0.05, 0);
    g.addColorStop(0, '#4a5068'); g.addColorStop(0.5, '#9aa3b5'); g.addColorStop(1, '#4a5068');
    ctx.fillStyle = g;
    ctx.fillRect(px - seg.sw1 * 0.045, topY, seg.sw1 * 0.09, baseY - topY);
  }
  // Checkered beam with the circuit name.
  const beamH = seg.sw1 * 0.3;
  const cols = 16;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < 2; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#14161f' : '#f8f9fa';
      ctx.fillRect(x1 + (i / cols) * (x2 - x1), topY + j * beamH / 2, (x2 - x1) / cols + 1, beamH / 2);
    }
  }
  ctx.fillStyle = 'rgba(13,18,44,0.88)';
  const labelW = (x2 - x1) * 0.62;
  roundRect(ctx, (x1 + x2) / 2 - labelW / 2, topY + beamH * 0.12, labelW, beamH * 0.76, beamH * 0.18);
  ctx.fill();
  ctx.fillStyle = '#ffd23f';
  let size = beamH * 0.5;
  ctx.font = `900 ${Math.round(size)}px system-ui, sans-serif`;
  const label = `${theme.name.toUpperCase()}${G.track.reversed ? ' · REVERSE' : ''}`;
  while (ctx.measureText(label).width > labelW * 0.92 && size > 8) {
    size *= 0.9;
    ctx.font = `900 ${Math.round(size)}px system-ui, sans-serif`;
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, (x1 + x2) / 2, topY + beamH * 0.52);
  ctx.restore();
}

// A banner bridge over the road mid-circuit: truss posts, a hanging banner
// with the circuit name, pennants along the top. The start gantry's festival
// cousin — the road passes under something built, again and again.
function drawArch(ctx, G, seg, theme) {
  if (seg.sw1 < 26) return;
  const x1 = seg.sx1 - seg.sw1 * 1.22, x2 = seg.sx1 + seg.sw1 * 1.22;
  const baseY = seg.sy1, topY = seg.sy1 - seg.sw1 * 0.98;
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, 1280, seg.clip); ctx.clip();
  for (const px of [x1, x2]) {
    ctx.fillStyle = '#3a4460';
    ctx.fillRect(px - seg.sw1 * 0.04, topY, seg.sw1 * 0.08, baseY - topY);
    ctx.fillStyle = theme.accent;
    ctx.fillRect(px - seg.sw1 * 0.04, topY, seg.sw1 * 0.08, seg.sw1 * 0.07);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(px - seg.sw1 * 0.012, topY, seg.sw1 * 0.024, baseY - topY);
  }
  // Truss beam.
  ctx.strokeStyle = '#4a5068'; ctx.lineWidth = Math.max(2, seg.sw1 * 0.028);
  ctx.beginPath();
  ctx.moveTo(x1, topY); ctx.lineTo(x2, topY);
  ctx.moveTo(x1, topY + seg.sw1 * 0.1); ctx.lineTo(x2, topY + seg.sw1 * 0.1);
  ctx.stroke();
  ctx.lineWidth = Math.max(1.2, seg.sw1 * 0.016);
  ctx.beginPath();
  const bays = 10;
  for (let i = 0; i < bays; i++) {
    const bx = x1 + (i / bays) * (x2 - x1), bx2 = x1 + ((i + 1) / bays) * (x2 - x1);
    ctx.moveTo(bx, topY + seg.sw1 * 0.1); ctx.lineTo(bx2, topY);
  }
  ctx.stroke();
  // Hanging banner with a scalloped hem.
  const bannerH = seg.sw1 * 0.3;
  const by = topY + seg.sw1 * 0.1;
  const grad = ctx.createLinearGradient(0, by, 0, by + bannerH);
  grad.addColorStop(0, theme.accent); grad.addColorStop(1, '#173a5e');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x1, by); ctx.lineTo(x2, by); ctx.lineTo(x2, by + bannerH);
  const scallops = 12;
  for (let i = scallops; i >= 0; i--) {
    const sx = x1 + (i / scallops) * (x2 - x1);
    ctx.quadraticCurveTo(sx - (x2 - x1) / scallops / 2, by + bannerH + seg.sw1 * 0.045, sx - (x2 - x1) / scallops, by + bannerH);
  }
  ctx.closePath(); ctx.fill();
  if (seg.sw1 > 60) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(10,20,50,0.55)'; ctx.lineWidth = Math.max(2, seg.sw1 * 0.02); ctx.lineJoin = 'round';
    let size = bannerH * 0.52;
    const label = `WAKEWEAVE · ${theme.name.toUpperCase()}`;
    ctx.font = `900 ${Math.round(size)}px system-ui, sans-serif`;
    while (ctx.measureText(label).width > (x2 - x1) * 0.9 && size > 8) {
      size *= 0.9;
      ctx.font = `900 ${Math.round(size)}px system-ui, sans-serif`;
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.strokeText(label, (x1 + x2) / 2, by + bannerH * 0.52);
    ctx.fillText(label, (x1 + x2) / 2, by + bannerH * 0.52);
  }
  // Pennants along the truss.
  const flagColours = ['#e63946', '#ffd23f', '#4cc9f0', '#80ed99', '#ff8fab'];
  for (let i = 0; i < 9; i++) {
    const fx = x1 + ((i + 0.5) / 9) * (x2 - x1);
    const wave = Math.sin(G.time * 6 + i * 1.9) * seg.sw1 * 0.012;
    ctx.fillStyle = flagColours[i % flagColours.length];
    ctx.beginPath();
    ctx.moveTo(fx, topY - seg.sw1 * 0.11);
    ctx.lineTo(fx + seg.sw1 * 0.09, topY - seg.sw1 * 0.065 + wave);
    ctx.lineTo(fx, topY - seg.sw1 * 0.02);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// Bunting strung across the road on two slim poles: a sagging line of
// triangle flags. Cheap, cheerful, and it makes the road feel inhabited.
function drawBunting(ctx, G, seg, theme) {
  if (seg.sw1 < 30 || seg.sw1 > 205) return;
  const x1 = seg.sx1 - seg.sw1 * 1.3, x2 = seg.sx1 + seg.sw1 * 1.3;
  const baseY = seg.sy1, topY = seg.sy1 - seg.sw1 * 0.82;
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, 1280, seg.clip); ctx.clip();
  ctx.strokeStyle = '#3a3f52'; ctx.lineWidth = Math.max(1.5, seg.sw1 * 0.022); ctx.lineCap = 'round';
  for (const px of [x1, x2]) {
    ctx.beginPath(); ctx.moveTo(px, baseY); ctx.lineTo(px, topY); ctx.stroke();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath(); ctx.arc(px, topY, Math.max(2, seg.sw1 * 0.03), 0, Math.PI * 2); ctx.fill();
  }
  const sag = seg.sw1 * 0.14;
  ctx.strokeStyle = 'rgba(40,44,70,0.8)'; ctx.lineWidth = Math.max(1, seg.sw1 * 0.012);
  ctx.beginPath();
  ctx.moveTo(x1, topY);
  ctx.quadraticCurveTo((x1 + x2) / 2, topY + sag * 2, x2, topY);
  ctx.stroke();
  const flagColours = ['#e63946', '#ffd23f', '#4cc9f0', '#80ed99', '#ff8fab', '#f8f9fa'];
  const flags = 13;
  for (let i = 0; i < flags; i++) {
    const t = (i + 0.5) / flags;
    // Point on the quadratic sag curve.
    const px = (1 - t) * (1 - t) * x1 + 2 * (1 - t) * t * (x1 + x2) / 2 + t * t * x2;
    const py = (1 - t) * (1 - t) * topY + 2 * (1 - t) * t * (topY + sag * 2) + t * t * topY;
    const fw = (x2 - x1) / flags * 0.34;
    const fh = seg.sw1 * 0.075;
    const wave = Math.sin(G.time * 7 + i * 2.3) * seg.sw1 * 0.008;
    ctx.fillStyle = flagColours[i % flagColours.length];
    ctx.beginPath();
    ctx.moveTo(px - fw, py); ctx.lineTo(px + fw, py + wave); ctx.lineTo(px, py + fh);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function drawItemRow(ctx, G, seg) {
  for (const lane of [-0.66, -0.22, 0.22, 0.66]) {
    const p = projectPoint(seg, 0.5, lane);
    const s = p.w * 0.3;
    if (s < 5) continue;
    const bob = Math.sin(G.time * 3.2 + lane * 5) * s * 0.13;
    const cy = p.y - s * 1.02 + bob;
    const squash = 0.78 + Math.abs(Math.sin(G.time * 2.4 + lane * 3)) * 0.22;
    // Halo glow + a bright ring on the road under the box.
    const glow = ctx.createRadialGradient(p.x, cy, 1, p.x, cy, s * 1.6);
    glow.addColorStop(0, 'rgba(120,220,255,0.55)');
    glow.addColorStop(1, 'rgba(120,220,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - s * 1.6, cy - s * 1.6, s * 3.2, s * 3.2);
    ctx.fillStyle = 'rgba(10,12,30,0.32)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, s * 0.58, s * 0.15, 0, 0, Math.PI * 2); ctx.fill();
    const ringPulse = 0.75 + Math.sin(G.time * 4 + lane * 6) * 0.25;
    ctx.strokeStyle = `rgba(125,249,255,${0.75 * ringPulse})`;
    ctx.lineWidth = Math.max(1.5, s * 0.055);
    ctx.beginPath(); ctx.ellipse(p.x, p.y, s * 0.72, s * 0.2, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.save();
    ctx.translate(p.x, cy); ctx.scale(squash, 1);
    // Cube: top face lighter, side face darker, front face bright.
    ctx.fillStyle = '#2b6cb8';
    ctx.beginPath();
    ctx.moveTo(s * 0.5, -s * 0.5); ctx.lineTo(s * 0.72, -s * 0.72);
    ctx.lineTo(s * 0.72, s * 0.28); ctx.lineTo(s * 0.5, s * 0.5);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c9f4ff';
    ctx.beginPath();
    ctx.moveTo(-s * 0.5, -s * 0.5); ctx.lineTo(-s * 0.28, -s * 0.72);
    ctx.lineTo(s * 0.72, -s * 0.72); ctx.lineTo(s * 0.5, -s * 0.5);
    ctx.closePath(); ctx.fill();
    const face = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
    face.addColorStop(0, '#aef1ff'); face.addColorStop(0.5, '#4cc9f0'); face.addColorStop(1, '#4361ee');
    ctx.fillStyle = face;
    roundRect(ctx, -s / 2, -s / 2, s, s, s * 0.14); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = Math.max(1.5, s * 0.055); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath(); ctx.ellipse(-s * 0.24, -s * 0.3, s * 0.2, s * 0.1, -0.6, 0, Math.PI * 2); ctx.fill();
    // Bold ? with a dark outline so it reads at thumbnail size.
    ctx.font = `900 ${Math.round(s * 0.78)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(2, s * 0.09);
    ctx.strokeStyle = 'rgba(10,30,80,0.85)'; ctx.lineJoin = 'round';
    ctx.strokeText('?', 0, s * 0.05);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('?', 0, s * 0.05);
    ctx.restore();
  }
}

// Exhaust puffs streaming from the twin pipes: small, fast, gone — they make
// a rival feel driven rather than slid. Bigger and slower on the grid, where
// sixteen engines are idling against the lights.
function drawExhaustPuffs(ctx, G, cx, cy, w, seed, strength = 1) {
  if (w < 34) return;
  for (const sx of [-0.15, 0.15]) {
    for (let i = 0; i < 3; i++) {
      const t = (G.time * 2.6 + seed * 0.37 + i / 3) % 1;
      const px = cx + sx * w + Math.sin(seed * 9 + i * 2.1) * w * 0.02 * t;
      const py = cy - w * 0.02 + t * w * 0.16;
      const r = w * (0.035 + t * 0.075) * strength;
      ctx.fillStyle = `rgba(235,240,250,${0.34 * (1 - t) * strength})`;
      ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// Red disc, white ✕: this kart was cut at a checkpoint and is coasting out.
function drawCutMarker(ctx, cx, cy, r) {
  ctx.save();
  ctx.fillStyle = '#e63946';
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = Math.max(2, r * 0.14);
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(2.5, r * 0.24);
  ctx.lineCap = 'round';
  const d = r * 0.48;
  ctx.beginPath();
  ctx.moveTo(cx - d, cy - d); ctx.lineTo(cx + d, cy + d);
  ctx.moveTo(cx + d, cy - d); ctx.lineTo(cx - d, cy + d);
  ctx.stroke();
  ctx.restore();
}

function drawRivalKart(ctx, G, kart, project) {
  const p = project(kart.z, kart.x);
  if (!p) return;
  const w = p.w * 0.46;
  if (w < 6) return;
  const seg = segmentAt(G.track, kart.z);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, 1280, seg.clip); ctx.clip();
  const onGrid = G.state === 'countdown';
  drawExhaustPuffs(ctx, G, p.x, p.y, w, kart.id, onGrid ? 1.5 : kart.boostFor > 0 ? 0.5 : 1);
  // Slipstream streaks while drafting in the ribbon ahead: the pack's
  // overtakes have a visible cause.
  if (kart.drafting && w > 40) drawDraftStreaks(ctx, G, p.x, p.y, w, kart.id);
  // Cut karts fade as they coast to the verge, ✕ over the helmet.
  const koAlpha = kart.eliminated
    ? Math.max(0.3, 1 - Math.max(0, kart.koFor - 2.5) / 4)
    : 1;
  drawKart(ctx, kart.driver, p.x, p.y, w, {
    alpha: koAlpha,
    steer: kart.steerVis, drift: kart.driftDir,
    boost: kart.boostFor > 0 ? 0.9 : 0,
    spin: kart.spinFor > 0 ? kart.spinAngle : 0,
    shield: kart.shield, comet: kart.cometFor > 0,
    time: G.time, number: kart.id + 1,
    // Body roll into the drift (harder than the player's, so a rival slide
    // reads across the pack), pitch lift under boost, grid vibration.
    roll: kart.driftDir * 0.085 + kart.steerVis * 0.03,
    pitch: kart.boostFor > 0 ? -0.7 : kart.driftDir !== 0 ? 0.25 : 0,
    shake: onGrid ? 1.6 : 0,
    tag: G.tagIds && G.tagIds.has(kart.id) ? kart.driver.name : null,
  });
  // Drift sparks at the rear wheels — blue, orange, pink by charge, same
  // language as the player's, so a rival about to boost is readable.
  if (kart.driftDir !== 0 && kart.driftCharge > 0.08) drawSparks(ctx, p.x, p.y, w, kart.driftCharge, G.time);
  if (kart.eliminated && w > 34) drawCutMarker(ctx, p.x, p.y - w * 0.98, Math.max(13, w * 0.17));
  if (kart.tripleFor > 0) drawOrbitMines(ctx, p.x, p.y - w * 0.4, w, G.time);
  // Item telegraph: a rival holding an item carries it in a bubble above the
  // helmet, so what is about to be fired at you reads before it fires.
  if (kart.item && w > 46 && !onGrid) drawItemTelegraph(ctx, G, kart, p.x, p.y, w);
  ctx.restore();
}

// The held-item bubble: white disc, dark rim, the item icon inside, a small
// tail down to the helmet. It rides high and to the side — clear above the
// name plate (plate top sits ~1.03w over the kart base) so the two labels
// never cover each other, tagged or not.
function drawItemTelegraph(ctx, G, kart, cx, cy, w) {
  const tagged = G.tagIds && G.tagIds.has(kart.id);
  const r = w * 0.21;
  const bx = cx + (tagged ? w * 0.5 : w * 0.36);
  const by = cy - w * (tagged ? 1.3 : 1.18) + Math.sin(G.time * 4 + kart.id * 1.7) * w * 0.015;
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.strokeStyle = 'rgba(13,18,44,0.75)';
  ctx.lineWidth = Math.max(1.5, w * 0.018);
  ctx.beginPath();
  ctx.moveTo(bx - r * 0.32, by + r * 0.82);
  ctx.lineTo(cx + w * 0.1, cy - w * 0.74);
  ctx.lineTo(bx + r * 0.3, by + r * 0.86);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  drawItemIcon(ctx, kart.item, bx, by, r * 1.5, G.time);
  ctx.restore();
}

// Cyan slipstream lines streaming past a drafting rival.
function drawDraftStreaks(ctx, G, cx, cy, w, seed) {
  ctx.save();
  ctx.strokeStyle = 'rgba(160,240,255,0.75)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const side = i % 2 ? 1 : -1;
    const t = (G.time * 3.2 + seed * 0.31 + i * 0.23) % 1;
    const sx = cx + side * w * (0.52 + (i % 3) * 0.09);
    const sy = cy - w * (0.55 - t * 0.5);
    ctx.lineWidth = Math.max(1.4, w * 0.016);
    ctx.globalAlpha = 0.25 + t * 0.55;
    ctx.beginPath();
    ctx.moveTo(sx, sy - w * 0.16);
    ctx.lineTo(sx + side * w * 0.03, sy + w * 0.1);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMine(ctx, G, mine, project) {
  const p = project(mine.z, mine.x);
  if (!p) return;
  const s = p.w * 0.17;
  if (s < 3) return;
  const blink = Math.sin(G.time * 9 + mine.seed * 9) > 0;
  // Pulsing danger ring on the asphalt: the blast footprint, readable
  // before you are in it.
  const pulse = 0.5 + 0.5 * Math.sin(G.time * 6 + mine.seed * 9);
  ctx.strokeStyle = `rgba(255,60,80,${0.55 + pulse * 0.4})`;
  ctx.lineWidth = Math.max(1.5, s * 0.11);
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, s * (1.25 + pulse * 0.55), s * (0.32 + pulse * 0.14), 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,210,63,0.8)';
  ctx.lineWidth = Math.max(1, s * 0.06);
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, s * 0.95, s * 0.24, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(10,12,30,0.35)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y, s * 0.8, s * 0.2, 0, 0, Math.PI * 2); ctx.fill();
  drawItemIcon(ctx, 'mine', p.x, p.y - s * 0.55, s * 2.1, G.time);
  if (blink) {
    ctx.fillStyle = 'rgba(255,80,90,0.95)';
    ctx.beginPath(); ctx.arc(p.x, p.y - s * 1.25, Math.max(2, s * 0.16), 0, Math.PI * 2); ctx.fill();
  }
}

// A dropped Squall Cloud: grey-blue puffs hanging over the road with rain
// streaks under it and a wet ring on the asphalt — drive through, get bogged.
function drawSquall(ctx, G, squall, project) {
  const p = project(squall.z, squall.x);
  if (!p) return;
  const s = p.w * 0.34;
  if (s < 5) return;
  const fade = Math.min(1, squall.age * 2, Math.max(0, (9 - squall.age) / 1.5));
  ctx.save();
  ctx.globalAlpha = 0.92 * fade;
  ctx.fillStyle = 'rgba(30,50,90,0.4)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y, s * 1.15, s * 0.26, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(122,168,216,0.85)';
  ctx.lineWidth = Math.max(1.5, s * 0.05);
  ctx.beginPath(); ctx.ellipse(p.x, p.y, s * 1.15, s * 0.26, 0, 0, Math.PI * 2); ctx.stroke();
  // Rain streaks, slanted, cycling downward.
  ctx.strokeStyle = 'rgba(160,220,255,0.85)';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.2, s * 0.045);
  for (let i = 0; i < 9; i++) {
    const rx = p.x + (i - 4) * s * 0.24;
    const fall = ((G.time * 2.4 + squall.seed + i * 0.37) % 1);
    const ry = p.y - s * 1.25 + fall * s * 1.15;
    ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - s * 0.09, ry + s * 0.3); ctx.stroke();
  }
  const cy = p.y - s * 1.45 + Math.sin(G.time * 3 + squall.seed * 8) * s * 0.05;
  for (const [ox, oy, r, c] of [[-0.62, 0.08, 0.52, '#5a7aa8'], [0.62, 0.08, 0.52, '#5a7aa8'], [0, -0.24, 0.68, '#7aa8d8'], [-0.34, -0.08, 0.5, '#a8c8e8'], [0.36, -0.1, 0.46, '#8fb8dd']]) {
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.arc(p.x + ox * s, cy + oy * s, r * s, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// The anchor's shadow growing on its victim while the ring shrinks onto the
// drop point and the anchor itself falls in — readable a full second before
// the slow lands.
function drawAnchorTelegraphs(ctx, G, project, W, H) {
  for (const anchor of G.anchors || []) {
    const target = G.karts[anchor.targetId];
    if (!target) continue;
    let cx, cy, w;
    if (target === G.player) {
      if (G.camera === 'cockpit') { cx = W / 2; cy = H - 120; w = 300; }
      else { cx = W / 2 + 74 + G.player.steerVis * 20; cy = H - 30; w = 208; }
    } else {
      const p = project(target.z, target.x);
      if (!p) continue;
      cx = p.x; cy = p.y; w = p.w * 0.46;
      if (w < 14) continue;
    }
    const t = anchorTelegraph(1 - anchor.for / (anchor.total || 1.2));
    // Growing shadow on the asphalt.
    ctx.fillStyle = 'rgba(10,12,30,0.5)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.62 * t.shadowScale, w * 0.17 * t.shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    // Shrinking ring closing on the drop point.
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = Math.max(2, w * 0.035);
    ctx.setLineDash([w * 0.09, w * 0.06]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * 0.62 * t.ringScale, w * 0.17 * t.ringScale, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // The anchor itself, falling in above the shadow.
    const ay = cy - w * (0.5 + t.dropHeight * 1.6);
    ctx.strokeStyle = 'rgba(255,210,63,0.55)';
    ctx.lineWidth = Math.max(1.5, w * 0.02);
    ctx.setLineDash([6, 7]);
    ctx.beginPath(); ctx.moveTo(cx, ay + w * 0.3); ctx.lineTo(cx, cy - w * 0.1); ctx.stroke();
    ctx.setLineDash([]);
    drawItemIcon(ctx, 'anchor', cx, ay, w * 0.62, G.time);
  }
}

function drawKite(ctx, G, kite, project) {
  const p = project(kite.z, kite.x);
  if (!p) return;
  const s = p.w * 0.25;
  if (s < 4) return;
  const cy = p.y - s * 1.5 + Math.sin(G.time * 7 + kite.seed * 8) * s * 0.15;
  // Shadow on the asphalt so its height and line read at a glance.
  ctx.fillStyle = 'rgba(10,12,30,0.3)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y, s * 0.42, s * 0.11, 0, 0, Math.PI * 2); ctx.fill();
  // Ribbon trail streaming behind, two-tone and waving.
  for (const [colour, lw, phase] of [['rgba(255,47,179,0.85)', 0.1, 0], ['rgba(255,138,30,0.8)', 0.045, 1.6]]) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(1.5, s * lw);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, cy + s * 0.42);
    for (let i = 1; i <= 4; i++) {
      const t = i / 4;
      ctx.lineTo(
        p.x + Math.sin(G.time * 9 + kite.seed * 8 + phase + t * 5) * s * 0.34 * t,
        cy + s * (0.42 + t * 1.7));
    }
    ctx.stroke();
  }
  drawItemIcon(ctx, 'kite', p.x, cy, s * 1.85, G.time);
  drawKiteLock(ctx, G, kite, project);
}

// Target lock bracket on the kite's victim: four corner ticks and a diamond,
// pulsing magenta — who it is coming for reads before it arrives.
function drawKiteLock(ctx, G, kite, project) {
  const target = G.karts[kite.targetId];
  if (!target) return;
  let cx, cy, w;
  if (target === G.player) {
    if (G.camera === 'cockpit') { cx = 640; cy = 640; w = 300; }
    else { cx = 640 + 74 + G.player.steerVis * 20; cy = 770; w = 208; }
  } else {
    const p = project(target.z, target.x);
    if (!p) return;
    cx = p.x; cy = p.y; w = p.w * 0.46;
    if (w < 22) return;
  }
  const pulse = 1 + Math.sin(G.time * 8 + kite.seed * 9) * 0.07;
  const hw = w * 0.62 * pulse, top = cy - w * 1.08 * pulse, bot = cy + w * 0.1;
  const tick = w * 0.24;
  ctx.save();
  ctx.strokeStyle = '#ff2fb3';
  ctx.lineWidth = Math.max(2.5, w * 0.045);
  ctx.lineCap = 'round';
  for (const [sx, sy, dx, dy] of [[-1, top, 1, 1], [1, top, -1, 1], [-1, bot, 1, -1], [1, bot, -1, -1]]) {
    const px = cx + sx * hw;
    ctx.beginPath();
    ctx.moveTo(px + dx * tick, sy);
    ctx.lineTo(px, sy);
    ctx.lineTo(px, sy + dy * tick);
    ctx.stroke();
  }
  // Lock diamond over the helmet.
  const dy2 = top - w * 0.16;
  ctx.fillStyle = '#ff2fb3';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.5, w * 0.025);
  ctx.beginPath();
  ctx.moveTo(cx, dy2 - w * 0.13); ctx.lineTo(cx + w * 0.1, dy2);
  ctx.lineTo(cx, dy2 + w * 0.13); ctx.lineTo(cx - w * 0.1, dy2);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawOrbitMines(ctx, cx, cy, w, time) {
  for (let i = 0; i < 3; i++) {
    const a = time * 2.6 + (i / 3) * Math.PI * 2;
    const ox = Math.cos(a) * w * 0.62, oy = Math.sin(a) * w * 0.18;
    drawItemIcon(ctx, 'mine', cx + ox, cy + oy, w * 0.34, time);
  }
}

export function drawSparks(ctx, cx, cy, w, charge, time) {
  const colour = charge >= 0.85 ? '#ff4fd8' : charge >= 0.5 ? '#ff9e3c' : '#4cc9f0';
  // Pink is the max tier and the one a rival must read across the pack at
  // thumbnail size, so it sprays longer, thicker and denser than blue/orange.
  const pink = charge >= 0.85;
  const spray = pink ? 1.5 : 1;
  ctx.save();
  ctx.lineCap = 'round';
  for (const sx of [-0.4, 0.4]) {
    const ox = cx + sx * w, oy = cy - w * 0.045;
    // Tight glow at the contact patch, then short streaks spraying back-out.
    const glowR = w * (pink ? 0.2 : 0.13);
    const glow = ctx.createRadialGradient(ox, oy, 1, ox, oy, glowR);
    glow.addColorStop(0, colour);
    glow.addColorStop(1, 'rgba(255,79,216,0)');
    ctx.globalAlpha = pink ? 0.75 : 0.55;
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(ox, oy, glowR, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colour;
    const count = pink ? 14 : 9;
    for (let i = 0; i < count; i++) {
      const jitter = ((i * 37 + Math.floor(time * 30) * 13) % 10) / 10;
      const a = 0.25 + jitter * 0.75; // spray angle, mostly backward
      const len = w * (0.09 + ((i * 53) % 10) / 75) * (0.7 + charge * 0.75) * spray;
      ctx.lineWidth = Math.max(1.4, w * (pink ? 0.024 : 0.014));
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + Math.sign(sx) * Math.sin(a) * len, oy + Math.cos(a) * len * 0.62);
      ctx.stroke();
      // Spark head dot.
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ox + Math.sign(sx) * Math.sin(a) * len, oy + Math.cos(a) * len * 0.62,
        Math.max(1.1, w * (pink ? 0.02 : 0.011)), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawPlayerKart(ctx, G, W, H) {
  const p = G.player;
  // Chase camera pulled back and up: the kart sits low and a touch right of
  // centre so the rival, the ribbon and the road own the middle of the frame.
  const w = 208;
  const cx = W / 2 + 74 + p.steerVis * 20;
  const cy = H - 30;
  const onGrid = G.state === 'countdown';
  drawExhaustPuffs(ctx, G, cx, cy, w, 0, onGrid ? 1.7 : p.boostFor > 0 ? 0.45 : 0.9);
  drawKart(ctx, p.driver, cx, cy, w, {
    steer: p.steerVis, drift: p.driftDir,
    boost: p.boostFor > 0 ? 1 : 0,
    spin: p.spinFor > 0 ? p.spinAngle : 0,
    shield: p.shield, comet: p.cometFor > 0,
    time: G.time, number: 1,
    // Roll into the drift, lift under boost, dive when the slide bites,
    // and buzz against the lights while the countdown runs.
    roll: p.driftDir * 0.06 + p.steerVis * 0.03,
    pitch: p.boostFor > 0 ? -0.8 : p.driftDir !== 0 ? 0.3 : 0,
    shake: onGrid ? 1.4 + G.rocketCharge * 2.2 : 0,
    alpha: p.mercyFor > 0 && Math.sin(G.time * 26) > 0.4 ? 0.55 : 1,
  });
  if (p.driftDir !== 0 && p.driftCharge > 0.05) {
    drawSparks(ctx, cx, cy, w, p.driftCharge, G.time);
  }
  if (p.tripleFor > 0) drawOrbitMines(ctx, cx, cy - w * 0.4, w, G.time);
  if (p.gustFor > 0) {
    // Gust sail unfurled above the kart.
    ctx.save();
    ctx.translate(cx, cy - w * 0.72);
    const sway = Math.sin(G.time * 6) * 5;
    ctx.strokeStyle = '#2b9348'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 40); ctx.lineTo(sway * 0.3, -84); ctx.stroke();
    const g = ctx.createLinearGradient(0, -84, 92, 22);
    g.addColorStop(0, '#eaffea'); g.addColorStop(1, '#80ed99');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(sway * 0.3, -84);
    ctx.quadraticCurveTo(106 + sway, -34, 4, 30);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(43,147,72,0.65)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(sway * 0.3, -48); ctx.quadraticCurveTo(68 + sway, -18, 4, 4); ctx.stroke();
    ctx.restore();
  }
}

// First-person cockpit: nose cone, dash, turning wheel, mirrors, item slot.
function drawCockpit(ctx, G, W, H) {
  const p = G.player;
  const body = p.driver.body;
  // Nose cone either side of the road centre.
  for (const sx of [-1, 1]) {
    const g = ctx.createLinearGradient(W / 2 + sx * 180, H, W / 2 + sx * 330, H - 210);
    g.addColorStop(0, body); g.addColorStop(1, 'rgba(20,22,40,0.9)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(W / 2 + sx * 120, H);
    ctx.lineTo(W / 2 + sx * 300, H - 196);
    ctx.lineTo(W / 2 + sx * 430, H - 150);
    ctx.lineTo(W / 2 + sx * 520, H);
    ctx.closePath(); ctx.fill();
    // Front wheel.
    ctx.fillStyle = '#15161f';
    roundRect(ctx, W / 2 + sx * 395 - 34, H - 218, 68, 118, 26); ctx.fill();
    ctx.fillStyle = '#262836';
    roundRect(ctx, W / 2 + sx * 395 - 34, H - 218, 30, 118, 14); ctx.fill();
  }
  // Dash.
  const dash = ctx.createLinearGradient(0, H - 190, 0, H);
  dash.addColorStop(0, '#2c3049'); dash.addColorStop(1, '#14172a');
  ctx.fillStyle = dash;
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, H - 96);
  ctx.quadraticCurveTo(W / 2, H - 218, W, H - 96);
  ctx.lineTo(W, H);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = body; ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, H - 96);
  ctx.quadraticCurveTo(W / 2, H - 218, W, H - 96);
  ctx.stroke();
  // Mirrors.
  for (const sx of [-1, 1]) {
    const mx = W / 2 + sx * 520;
    ctx.strokeStyle = '#1b1e30'; ctx.lineWidth = 12; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(mx - sx * 30, H - 268); ctx.lineTo(mx - sx * 96, H - 196); ctx.stroke();
    ctx.fillStyle = '#1b1e30';
    roundRect(ctx, mx - 64, H - 334, 128, 68, 14); ctx.fill();
    const mg = ctx.createLinearGradient(0, H - 334, 0, H - 266);
    mg.addColorStop(0, G.track.circuit.sky[1]); mg.addColorStop(0.55, G.track.circuit.ground[0]); mg.addColorStop(1, G.track.circuit.road[0]);
    ctx.fillStyle = mg;
    roundRect(ctx, mx - 55, H - 325, 110, 50, 10); ctx.fill();
    ctx.fillStyle = G.track.circuit.road[0];
    ctx.beginPath();
    ctx.moveTo(mx - 26, H - 275); ctx.lineTo(mx - 5, H - 306); ctx.lineTo(mx + 5, H - 306); ctx.lineTo(mx + 26, H - 275);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.ellipse(mx - 28, H - 314, 26, 8, -0.4, 0, Math.PI * 2); ctx.fill();
  }
  // Steering wheel with gloves.
  const wx = W / 2, wy = H - 62, wr = 168;
  ctx.save();
  ctx.translate(wx, wy); ctx.rotate(p.steerVis * 0.85 + p.driftDir * 0.3);
  ctx.strokeStyle = '#10121e'; ctx.lineWidth = 34;
  ctx.beginPath(); ctx.arc(0, 0, wr, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = body; ctx.lineWidth = 8;
  ctx.beginPath(); ctx.arc(0, 0, wr, -Math.PI * 0.62, -Math.PI * 0.38); ctx.stroke();
  ctx.fillStyle = '#1d2138';
  ctx.fillRect(-wr, -13, wr * 2, 26);
  ctx.beginPath(); ctx.arc(0, 0, 52, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 30px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('1', 0, 2);
  for (const sx of [-1, 1]) {
    ctx.fillStyle = p.driver.suit;
    ctx.beginPath(); ctx.ellipse(sx * wr * 0.88, -wr * 0.42, 34, 26, sx * 0.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.driver.trim;
    ctx.beginPath(); ctx.ellipse(sx * wr * 0.8, -wr * 0.3, 30, 12, sx * 0.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // Dash dials: speed arc + weave pips.
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 10;
  ctx.beginPath(); ctx.arc(W / 2 - 330, H - 92, 62, Math.PI * 0.85, Math.PI * 2.15); ctx.stroke();
  ctx.strokeStyle = '#ffd23f';
  ctx.beginPath();
  ctx.arc(W / 2 - 330, H - 92, 62, Math.PI * 0.85, Math.PI * (0.85 + 1.3 * clamp(p.speed / (200 * 58), 0, 1.15)));
  ctx.stroke();
}

function drawParticles(ctx, G, W, H) {
  for (const pt of G.particles) {
    ctx.save();
    ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.translate(pt.x, pt.y);
    ctx.rotate(pt.rot || 0);
    ctx.fillStyle = pt.colour;
    if (pt.confetti) ctx.fillRect(-pt.size / 2, -pt.size / 4, pt.size, pt.size / 2);
    else { ctx.beginPath(); ctx.arc(0, 0, pt.size, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
}

function drawSpeedLines(ctx, G, W, H) {
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + Math.sin(G.time * 3 + i) * 0.05;
    const r0 = 400 + ((i * 71 + Math.floor(G.time * 900)) % 170);
    const r1 = r0 + 70 + (i % 5) * 22;
    ctx.lineWidth = 2.5 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(W / 2 + Math.cos(a) * r0 * 1.25, H / 2 + Math.sin(a) * r0 * 0.78);
    ctx.lineTo(W / 2 + Math.cos(a) * r1 * 1.25, H / 2 + Math.sin(a) * r1 * 0.78);
    ctx.stroke();
  }
  ctx.restore();
}
