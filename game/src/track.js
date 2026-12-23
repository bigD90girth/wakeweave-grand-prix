// track.js — turns a circuit spec into road segments: curve, hill, scenery sprites,
// item rows, boost pads, corner name boards and three shortcut lines per
// circuit, each with its own unlock. A segment is the unit everything else
// measures in; z grows along the lap.

import { CORNERS } from './cups.js';

export const SEG_LEN = 200;          // world units per segment
export const ROAD_W = 1500;          // half-width of the road in world units
export const CAMERA_H = 1350;
export const CAMERA_DEPTH = 0.78;    // 1 / tan(fov/2)
export const PLAYER_Z = CAMERA_H * CAMERA_DEPTH;
export const DRAW_DIST = 96;         // segments drawn ahead
export const MAX_SPEED = SEG_LEN * 58;

// The three shortcut lines every circuit carries — 36 across the game, each
// found by trying and each opened a different way:
//   wake — the Wake Gate, a dirt cut that only a banked WEAVE ×3 opens
//   gust — the Gust Cut, a sand cut at full speed only under a Gust Sail
//          (or Twin Gust, or a Comet charge)
//   rail — the Rail Ledge, a narrow plank line you can only hold while
//          boosting; stray off the planks and you are in the rough
export const SHORTCUT_KINDS = [
  { kind: 'gust', name: 'GUST CUT', unlock: 'Gust Sail or Comet' },
  { kind: 'wake', name: 'WAKE GATE', unlock: 'banked WEAVE ×3 this lap' },
  { kind: 'rail', name: 'RAIL LEDGE', unlock: 'any boost, held on the planks' },
];
export const shortcutName = (kind) => (SHORTCUT_KINDS.find((k) => k.kind === kind) || {}).name || 'SHORTCUT';

// Is this cut open for this kart right now? `gateOpen` is the player's
// banked-weave gate for the lap; rivals carry their own timer (gateFor).
export function cutOpenFor(kind, kart, gateOpen = false, surgeOpen = false) {
  if (surgeOpen) return true; // final-lap Wake Surge: every gate stands open
  if (kind === 'wake') return Boolean(gateOpen || (kart && kart.gateFor > 0));
  if (kind === 'gust') return Boolean(kart && (kart.gustFor > 0 || kart.cometFor > 0));
  if (kind === 'rail') return Boolean(kart && kart.boostFor > 0);
  return false;
}

export function seededRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const easeIn = (a, b, t) => a + (b - a) * t * t;
const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export { clamp };

// Build one direction of one circuit. Reversed runs the same spec backwards with
// curves mirrored, so 12 circuits honestly make 24 layouts.
export function buildTrack(circuit, circuitIndex, reversed, seed = 7) {
  const rng = seededRng(seed * 131 + circuitIndex * 17 + (reversed ? 5 : 0));
  const sections = reversed
    ? [...circuit.layout].reverse().map(([n, c, h]) => [n, -c, -h])
    : circuit.layout;
  const segments = [];
  let y = 0;
  const lastY = () => (segments.length ? segments[segments.length - 1].y2 : 0);
  const addSegment = (curve, y1, y2) => {
    const n = segments.length;
    segments.push({
      index: n, curve, y1, y2,
      z1: n * SEG_LEN, z2: (n + 1) * SEG_LEN,
      colour: Math.floor(n / 3) % 2,
      sprites: [], itemRow: false, boostPad: 0, shortcut: false, cut: null,
      corner: null, gantry: false, startLine: false, arch: false, bunting: false,
      // projected screen coords, filled by render.js each frame
      sx1: 0, sy1: 0, sw1: 0, sx2: 0, sy2: 0, sw2: 0, scale1: 0, clip: 0, fog: 0, visible: false,
    });
  };
  const addRoad = (enter, hold, leave, curve, hill) => {
    const startY = lastY();
    const endY = startY + hill;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total), easeInOut(startY, endY, (n + 1) / total));
    for (let n = 0; n < hold; n++) addSegment(curve, easeInOut(startY, endY, (enter + n) / total), easeInOut(startY, endY, (enter + n + 1) / total));
    for (let n = 0; n < leave; n++) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total), easeInOut(startY, endY, (enter + hold + n + 1) / total));
    y = endY;
  };
  // A short flat apron so the grid and gantry sit on level road.
  addRoad(10, 10, 10, 0, 0);
  for (const [n, curve, hill] of sections) {
    const third = Math.max(4, Math.floor(n / 3));
    addRoad(third, n - third * 2, third, curve, hill);
  }
  // Close the loop vertically: ease the last stretch back to start height.
  const drift = lastY();
  if (Math.abs(drift) > 1) {
    const fix = 24;
    for (let n = 0; n < fix; n++) addSegment(0, easeInOut(drift, 0, n / fix), easeInOut(drift, 0, (n + 1) / fix));
  }
  const N = segments.length;
  const trackLength = N * SEG_LEN;

  // --- dressing -------------------------------------------------------------
  const scenery = circuit.scenery;
  const sideSprite = () => {
    const r = rng();
    if (scenery === 'palms') return r < 0.6 ? 'palm' : r < 0.85 ? 'tree' : 'rock';
    if (scenery === 'pines' || scenery === 'snowpines') return r < 0.8 ? 'pine' : 'rock';
    if (scenery === 'cactus') return r < 0.55 ? 'cactus' : r < 0.8 ? 'rock' : 'house';
    if (scenery === 'lamps') return r < 0.45 ? 'lamp' : r < 0.75 ? 'house' : 'tree';
    if (scenery === 'bamboo') return r < 0.75 ? 'bamboo' : 'rock';
    if (scenery === 'signs') return r < 0.5 ? 'sign' : r < 0.8 ? 'lamp' : 'house';
    if (scenery === 'balloons') return r < 0.4 ? 'tree' : r < 0.7 ? 'balloon' : 'rock';
    return r < 0.6 ? 'rock' : 'pine'; // rocks
  };
  for (let n = 0; n < N; n++) {
    const seg = segments[n];
    // Dense roadside: something on at least one side most segments.
    if (rng() < 0.66) seg.sprites.push({ kind: sideSprite(), offset: -(1.75 + rng() * 2.8), scale: 0.75 + rng() * 0.8, seed: rng() });
    if (rng() < 0.66) seg.sprites.push({ kind: sideSprite(), offset: 1.75 + rng() * 2.8, scale: 0.75 + rng() * 0.8, seed: rng() });
    if (n % 17 === 0) seg.sprites.push({ kind: 'banner', offset: (n / 17) % 2 ? -1.85 : 1.85, scale: 1, seed: rng() });
    // Festival density: a second banner half a stretch on, opposite side.
    // Deterministic seed — no rng draw, so no other sprite placement shifts.
    if (n % 17 === 8) seg.sprites.push({ kind: 'banner', offset: Math.floor(n / 17) % 2 ? -1.85 : 1.85, scale: 1, seed: (n * 0.37) % 1 });
    if (n % 41 === 20) seg.sprites.push({ kind: 'balloon', offset: (rng() < 0.5 ? -1 : 1) * (2.6 + rng() * 2.2), scale: 1.1, seed: rng(), high: true });
  }
  // Festival density, all deterministic in n (no rng draws, so the scenery
  // above keeps its exact placement): catch fencing both sides, flower beds
  // alternating, cones marking the kerb line, and bunting strung across the
  // road often enough that the circuit always feels dressed for a race.
  for (let n = 0; n < N; n++) {
    const seg = segments[n];
    if (n % 6 === 0) {
      seg.sprites.push({ kind: 'fence', offset: -1.58, scale: 1, seed: (n * 0.13) % 1 });
      seg.sprites.push({ kind: 'fence', offset: 1.58, scale: 1, seed: (n * 0.29) % 1 });
    }
    if (n % 11 === 5) seg.sprites.push({ kind: 'flowers', offset: (Math.floor(n / 11) % 2 ? -1.42 : 1.42), scale: 1, seed: (n * 0.41) % 1 });
    if (n % 23 === 9) seg.sprites.push({ kind: 'cone', offset: (Math.floor(n / 23) % 2 ? -1.24 : 1.24), scale: 1, seed: (n * 0.53) % 1 });
    if (n % 29 === 14) seg.bunting = true;
  }
  // Grandstands + gantry around the start/finish.
  for (let n = 0; n < 16; n++) {
    segments[(N - 8 + n) % N].sprites.push({ kind: 'grandstand', offset: n % 2 ? -3.85 : 3.85, scale: 0.95, seed: rng() });
  }
  segments[6].gantry = true;
  segments[6].startLine = true;
  segments[7].startLine = true;

  // Item rows: a row of boxes across the road every ~1/7 lap.
  const itemRows = [];
  for (let k = 0; k < 7; k++) {
    const idx = Math.floor(((k + 0.55) / 7) * N) % N;
    segments[idx].itemRow = true;
    itemRows.push(idx);
  }
  // The built-up stretches: grandstand clusters, billboards and banner
  // arches gather around the item rows, the way real circuits put the crowd
  // and the signage where the racing happens. Alternating sides, so a
  // screenshot anywhere near a row has crowd, signage and a bridge in frame.
  const billboardText = ['WAKEWEAVE', circuit.name.toUpperCase(), 'WEAVE x3 = BOOST', 'WAKEWEAVE GP'];
  itemRows.forEach((idx, k) => {
    if (k % 2 === 1) {
      for (let d = -3; d <= 6; d++) {
        segments[(idx + d + N) % N].sprites.push({
          kind: 'grandstand', offset: (d % 2 ? -3.65 : 3.65), scale: 0.88, seed: (idx * 0.07 + d * 0.11) % 1,
        });
      }
    }
    segments[(idx + 11) % N].sprites.push({
      kind: 'billboard', offset: k % 2 ? -1.98 : 1.98, scale: 0.95, seed: k * 0.23,
      text: billboardText[k % billboardText.length],
    });
    segments[(idx + 16) % N].arch = true;
    segments[(idx - 8 + N) % N].bunting = true;
  });
  // Sightlines: a hoarding or a crowd that a roadside tree swallows might as
  // well not be built. Tall scenery on the same side in the approach to a
  // billboard or grandstand is pushed out behind it, so the panel text and
  // the crowd read from the road. Low furniture (fence, flowers, cones,
  // tyre stacks, banners) stays — it dresses the verge without hiding them.
  const TALL = new Set(['tree', 'palm', 'pine', 'cactus', 'house', 'bamboo', 'sign']);
  const clearSightline = (segIdx, side, reach, clearTo) => {
    for (let d = -reach; d <= 0; d++) {
      for (const sp of segments[(segIdx + d + N) % N].sprites) {
        if (TALL.has(sp.kind) && Math.sign(sp.offset) === side && Math.abs(sp.offset) < clearTo) {
          sp.offset = side * (clearTo + sp.seed * 0.6); // stagger the treeline behind the stand
        }
      }
    }
  };
  segments.forEach((seg, i) => {
    for (const sp of seg.sprites) {
      if (sp.kind === 'grandstand') clearSightline(i, Math.sign(sp.offset), 5, 4.75);
    }
  });
  segments.forEach((seg, i) => {
    for (const sp of seg.sprites) {
      if (sp.kind === 'billboard') clearSightline(i, Math.sign(sp.offset), 7, 3.55);
    }
  });
  // Boost pads on corner exits.
  for (let n = 8; n < N; n++) {
    if (Math.abs(segments[n - 6].curve) > 3 && Math.abs(segments[n].curve) < 1 && rng() < 0.5) {
      segments[n].boostPad = rng() < 0.5 ? -0.45 : 0.45;
    }
  }
  // 8 named corners: the eight strongest curve peaks, signposted on the outside.
  const peaks = [];
  for (let n = 20; n < N - 10; n++) {
    if (Math.abs(segments[n].curve) >= Math.abs(segments[n - 1].curve) &&
        Math.abs(segments[n].curve) > Math.abs(segments[n + 4].curve) &&
        Math.abs(segments[n].curve) > 1.6) peaks.push(n);
  }
  peaks.sort((a, b) => Math.abs(segments[b].curve) - Math.abs(segments[a].curve));
  const chosen = [];
  for (const p of peaks) {
    if (chosen.every((c) => Math.abs(c - p) > N / 14)) chosen.push(p);
    if (chosen.length === 8) break;
  }
  while (chosen.length < 8) chosen.push(Math.floor(((chosen.length + 1) / 9) * N));
  chosen.sort((a, b) => a - b);
  const cornerNames = CORNERS[circuitIndex];
  chosen.forEach((segIdx, i) => {
    const seg = segments[segIdx];
    seg.corner = cornerNames[i];
    seg.sprites.push({ kind: 'cornerboard', offset: seg.curve > 0 ? -1.38 : 1.38, scale: 1, seed: 0, text: cornerNames[i] });
    // Corner furniture on the outside: a chevron board on entry pointing
    // through the turn, then tyre stacks lining the run-off — the corner
    // reads as a corner before you reach it, not just as a name board.
    const outside = seg.curve > 0 ? -1 : 1;
    segments[(segIdx - 9 + N) % N].sprites.push({
      kind: 'chevron', offset: outside * 1.34, scale: 1, seed: 0, dir: Math.sign(seg.curve) || 1,
    });
    for (const d of [-5, -2, 1, 4]) {
      segments[(segIdx + d + N) % N].sprites.push({
        kind: 'tyrestack', offset: outside * 1.36, scale: 1, seed: (segIdx * 0.17 + d * 0.31) % 1,
      });
    }
  });

  // Three shortcut lines per circuit, spaced around the lap — Gust Cut early,
  // Wake Gate mid-lap, Rail Ledge late — each on the inside of a strong
  // corner near its station, each signposted by name at its mouth. The cut
  // starts a few segments before the curve peak so the line branches off the
  // road where a driver can still choose it.
  const cutLen = 26;
  const shortcuts = [];
  const stations = [
    { kind: 'gust', at: 0.21 },
    { kind: 'wake', at: 0.53 },
    { kind: 'rail', at: 0.8 },
  ];
  for (const { kind, at } of stations) {
    const lo = Math.floor(N * (at - 0.07)), hi = Math.floor(N * (at + 0.07));
    let peak = Math.floor(N * at);
    for (let n = lo; n < hi; n++) {
      if (Math.abs(segments[n].curve) > Math.abs(segments[peak].curve)) peak = n;
    }
    const start = ((peak - 6) % N + N) % N;
    const side = segments[peak].curve > 0 ? 1 : -1; // inside of the turn
    for (let n = 0; n < cutLen; n++) {
      const seg = segments[(start + n) % N];
      seg.shortcut = true;
      seg.cut = { kind, side };
    }
    segments[start].sprites.push({
      kind: 'shortcutgate', offset: side * 1.52, scale: 1, seed: 0,
      cutKind: kind, text: shortcutName(kind),
    });
    shortcuts.push({ kind, start, len: cutLen, side });
    // Keep the cut itself clear: fencing, flowers, cones and banner poles on
    // the cut side come out, corner furniture steps back behind the line,
    // and tall scenery moves out so the branch reads from the road.
    for (let n = -4; n < cutLen + 2; n++) {
      const seg = segments[(start + n + N) % N];
      seg.sprites = seg.sprites.filter((sp) => !(
        Math.sign(sp.offset) === side && Math.abs(sp.offset) < 2.15
        && ['fence', 'flowers', 'cone', 'banner'].includes(sp.kind)
      ));
      for (const sp of seg.sprites) {
        if (Math.sign(sp.offset) !== side) continue;
        if (['cornerboard', 'chevron', 'tyrestack'].includes(sp.kind) && Math.abs(sp.offset) < 2.3) {
          sp.offset = side * 2.32;
        } else if (TALL.has(sp.kind) && Math.abs(sp.offset) < 2.5) {
          sp.offset = side * (2.55 + sp.seed * 0.6);
        }
      }
    }
  }
  const wakeCut = shortcuts.find((s) => s.kind === 'wake');

  // Minimap loop: integrate heading from curve so the shape resembles the lap.
  const map = [];
  let hx = 0, hy = 0, heading = 0;
  // Bias the heading so the loop turns a full circle and closes on the map.
  let curveSum = 0;
  for (let n = 0; n < N; n += 2) curveSum += segments[n].curve;
  const bias = (Math.PI * 2 - curveSum * 0.011) / Math.ceil(N / 2);
  for (let n = 0; n < N; n += 2) {
    heading += segments[n].curve * 0.011 + bias;
    hx += Math.sin(heading); hy -= Math.cos(heading);
    map.push([hx, hy]);
  }
  // Detrend so the loop closes instead of scribbling.
  const endX = hx, endY = hy;
  for (let i = 0; i < map.length; i++) {
    map[i][0] -= endX * (i / map.length);
    map[i][1] -= endY * (i / map.length);
  }
  const xs = map.map((p) => p[0]), ys = map.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const mapNorm = map.map(([px, py]) => [
    (px - minX) / Math.max(1, maxX - minX),
    (py - minY) / Math.max(1, maxY - minY),
  ]);

  return {
    circuit, circuitIndex, reversed, segments, N, trackLength,
    itemRows, cornerSegs: chosen,
    // `shortcut` stays the Wake Gate for the shots and older callers;
    // `shortcuts` is all three lines.
    shortcut: { start: wakeCut.start, len: wakeCut.len, side: wakeCut.side },
    shortcuts,
    mapNorm,
  };
}

export function segmentAt(track, z) {
  const idx = Math.floor(z / SEG_LEN) % track.N;
  return track.segments[(idx + track.N) % track.N];
}

// Signed distance from a to b along the lap, in (-L/2, L/2].
export function lapDelta(track, a, b) {
  let d = (b - a) % track.trackLength;
  if (d > track.trackLength / 2) d -= track.trackLength;
  if (d < -track.trackLength / 2) d += track.trackLength;
  return d;
}
