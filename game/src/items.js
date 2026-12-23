// items.js — 12 items, weighted by position AND by the gap to the kart ahead,
// so a kart stranded off the back gets real comebacks while a close pack gets
// tools and the leader only ever gets defence. Every item reads before it
// hits: mines pulse a danger ring, kites paint a lock bracket on their
// victim, and the anchor's shadow grows on the leader before it lands.

export const ITEMS = [
  { id: 'mine',   name: 'Lantern Mine',  colour: '#ff5964', glyph: 'mine',   blurb: 'Dropped behind you. Blinks, then bites.' },
  { id: 'kite',   name: 'Seeker Kite',   colour: '#ff2fb3', glyph: 'kite',   blurb: 'Homes on the kart ahead, ribbon and all.' },
  { id: 'gust',   name: 'Gust Sail',     colour: '#80ed99', glyph: 'sail',   blurb: 'Boost that ignores off-road. Opens the Gust Cut.' },
  { id: 'bubble', name: 'Bubble Shield', colour: '#caf0f8', glyph: 'bubble', blurb: 'Trails behind you, blocks one hit.' },
  { id: 'anchor', name: 'Anchor Drop',   colour: '#ffd23f', glyph: 'anchor', blurb: 'Slows the leader. Back half only, shadow first.' },
  { id: 'comet',  name: 'Comet',         colour: '#ff4fd8', glyph: 'comet',  blurb: 'Invincible charge from the last places.' },
  { id: 'triple', name: 'Triple Lanterns', colour: '#ff9e6e', glyph: 'triple', blurb: 'Three mines orbiting as a guard ring.' },
  { id: 'magnet', name: 'Wake Magnet',   colour: '#b388ff', glyph: 'magnet', blurb: 'Pulls you into the nearest wake and holds the line.' },
  { id: 'slingshot', name: 'Slingshot Band', colour: '#ff7a3c', glyph: 'slingshot', blurb: 'Boost that grows with the gap ahead of you.' },
  { id: 'squall', name: 'Squall Cloud',  colour: '#7aa8d8', glyph: 'squall', blurb: 'A dropped rain cloud that bogs down whoever follows.' },
  { id: 'coins',  name: 'Coin Cache',    colour: '#ffd23f', glyph: 'coins',  blurb: 'Three coins. Each one lifts your top speed.' },
  { id: 'twingust', name: 'Twin Gust',   colour: '#2b9348', glyph: 'twingust', blurb: 'A double-length Gust Sail for the long cut.' },
];
export const itemById = (id) => ITEMS.find((i) => i.id === id);

// Weights by race position (1..16). Leader: defence. Midfield: tools. Back:
// comebacks. Anchor only from 9th down, Comet only from 13th down, Slingshot
// only from 4th down (the leader has no gap to sling across).
const WEIGHTS = {
  mine:   [30, 26, 22, 18, 14, 12, 10, 8, 6, 5, 4, 4, 3, 3, 2, 2],
  kite:   [4, 8, 12, 16, 18, 18, 16, 14, 12, 10, 8, 8, 6, 6, 5, 5],
  gust:   [10, 14, 18, 20, 22, 22, 20, 18, 16, 16, 14, 14, 12, 12, 10, 10],
  bubble: [34, 30, 24, 18, 14, 12, 10, 8, 6, 6, 5, 5, 4, 4, 3, 3],
  anchor: [0, 0, 0, 0, 0, 0, 0, 0, 10, 12, 14, 16, 18, 20, 22, 24],
  comet:  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 16, 20, 24, 28],
  triple: [16, 14, 12, 10, 8, 8, 6, 6, 5, 5, 4, 4, 3, 3, 3, 3],
  magnet: [6, 8, 10, 12, 14, 14, 16, 16, 14, 12, 10, 8, 6, 5, 4, 4],
  slingshot: [0, 0, 0, 6, 9, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32],
  squall: [14, 13, 12, 11, 10, 9, 8, 8, 7, 6, 6, 5, 5, 4, 4, 3],
  coins:  [12, 12, 11, 11, 10, 10, 9, 9, 8, 8, 8, 7, 7, 6, 6, 6],
  twingust: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
};

// Comeback tier from the gap to the kart ahead, in world units (a kart
// length is ~800, a second at racing speed ~11,000). In a close pack the
// table stays a tools table; stranded off the back, the comeback items get
// much heavier and plain defence fades. The leader's gap is 0 by definition,
// so tier 0 — defence only, whatever anyone passes in.
export function comebackTier(position, gap = 0) {
  if (position <= 1 || !(gap > 0)) return 0;
  if (gap < 2400) return 0;   // nose to tail: tools, not miracles
  if (gap < 5600) return 1;
  if (gap < 10500) return 2;
  return 3;                    // a second or more adrift
}
const COMEBACK_IDS = ['kite', 'anchor', 'comet', 'gust', 'twingust', 'slingshot', 'magnet'];
const DEFENCE_IDS = ['mine', 'bubble', 'triple', 'squall'];

export function itemWeights(position, upgraded = false, gap = 0) {
  const p = Math.max(1, Math.min(16, position)) - 1;
  const tier = comebackTier(position, gap);
  const out = {};
  for (const item of ITEMS) {
    let w = WEIGHTS[item.id][p];
    if (w > 0 && tier > 0) {
      if (COMEBACK_IDS.includes(item.id)) w = Math.round(w * (1 + 0.85 * tier));
      else if (DEFENCE_IDS.includes(item.id)) w = Math.max(1, Math.round(w * Math.max(0.34, 1 - 0.22 * tier)));
      else if (item.id === 'coins') w = Math.round(w * (1 + 0.35 * tier));
    }
    // A banked Wake Weave upgrades the roll: comebacks and tools get heavier,
    // plain defence gets lighter. This is the second half of the reward.
    if (upgraded && w > 0) {
      if (COMEBACK_IDS.includes(item.id)) w = Math.round(w * 1.9);
      if (['mine', 'bubble'].includes(item.id)) w = Math.max(1, Math.round(w * 0.4));
    }
    out[item.id] = w;
  }
  return out;
}
export function rollItem(position, rng, upgraded = false, gap = 0) {
  const weights = itemWeights(position, upgraded, gap);
  let total = 0;
  for (const id in weights) total += weights[id];
  let r = rng() * total;
  for (const item of ITEMS) {
    r -= weights[item.id];
    if (r <= 0) return item.id;
  }
  return 'gust';
}

// The anchor does not land the instant it is fired. For ANCHOR_DELAY seconds
// its shadow grows on the leader while a ring shrinks onto the drop point —
// long enough to read, not long enough to dodge. progress runs 0 → 1.
export const ANCHOR_DELAY = 1.2;
export function anchorTelegraph(progress) {
  const t = Math.max(0, Math.min(1, progress));
  return {
    shadowScale: 0.35 + 0.65 * t,        // shadow grows as it falls
    ringScale: 2.1 - 1.1 * t,            // ring shrinks onto the target
    dropHeight: 1 - t,                   // 1 = high above, 0 = landed
  };
}

// Slingshot Band: the further the kart ahead, the longer and harder the
// boost — a pure comeback tool that is near-useless in a close pack.
export function slingshotBoost(gap) {
  const g = Math.max(0, gap || 0);
  return {
    duration: 1.1 + Math.min(2.3, g / 6500),
    power: 0.17 + Math.min(0.19, g / 55000),
  };
}

// Coin Cache: three coins a cache, ten held at most, each worth a slice of
// top speed. A spin-out spills three — contact is a decision again.
export const COIN_MAX = 10;
export const coinTopSpeedFactor = (coins) => 1 + Math.max(0, Math.min(COIN_MAX, coins || 0)) * 0.008;

// Item icons, drawn (not emoji) so the slot reads at screenshot size.
export function drawItemIcon(ctx, id, cx, cy, s, time = 0) {
  const item = itemById(id);
  if (!item) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineJoin = 'round';
  const bob = Math.sin(time * 4) * s * 0.04;
  ctx.translate(0, bob);
  if (id === 'mine' || id === 'triple') {
    const spots = id === 'mine' ? [[0, 0]] : [[-0.3, 0.18], [0.3, 0.18], [0, -0.28]];
    for (const [ox, oy] of spots) {
      ctx.save(); ctx.translate(ox * s, oy * s);
      const r = s * (id === 'mine' ? 0.34 : 0.24);
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.1, 0, 0, r);
      g.addColorStop(0, '#ffe3e6'); g.addColorStop(0.4, item.colour); g.addColorStop(1, '#8a1420');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#5c0d16'; ctx.lineWidth = s * 0.05;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85);
        ctx.lineTo(Math.cos(a) * r * 1.25, Math.sin(a) * r * 1.25);
        ctx.stroke();
      }
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  } else if (id === 'kite') {
    // Magenta/orange with a white sail — never the item boxes' blue, so the
    // kite reads as a threat in flight and in the HUD slot at thumbnail size.
    ctx.fillStyle = '#ff2fb3';
    ctx.beginPath(); ctx.moveTo(0, -s * 0.42); ctx.lineTo(0, s * 0.42); ctx.lineTo(-s * 0.34, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ff8a1e';
    ctx.beginPath(); ctx.moveTo(0, -s * 0.42); ctx.lineTo(s * 0.34, 0); ctx.lineTo(0, s * 0.42); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(0, -s * 0.42); ctx.lineTo(s * 0.34, 0); ctx.lineTo(-s * 0.34, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#40204a'; ctx.lineWidth = s * 0.055;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.42); ctx.lineTo(s * 0.34, 0); ctx.lineTo(0, s * 0.42); ctx.lineTo(-s * 0.34, 0);
    ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-s * 0.34, 0); ctx.lineTo(s * 0.34, 0); ctx.stroke();
    ctx.strokeStyle = '#ff8a1e'; ctx.lineWidth = s * 0.07;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.42);
    ctx.quadraticCurveTo(s * 0.3, s * 0.62, -s * 0.1, s * 0.8);
    ctx.stroke();
  } else if (id === 'gust' || id === 'twingust') {
    // Twin Gust flies a second, darker sail behind the first.
    if (id === 'twingust') {
      ctx.fillStyle = '#2b9348';
      ctx.beginPath();
      ctx.moveTo(-s * 0.06, -s * 0.38);
      ctx.quadraticCurveTo(-s * 0.58, -s * 0.02, -s * 0.06, s * 0.36);
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#2b9348'; ctx.lineWidth = s * 0.08;
    ctx.beginPath(); ctx.moveTo(0, -s * 0.45); ctx.lineTo(0, s * 0.45); ctx.stroke();
    const g = ctx.createLinearGradient(0, -s * 0.4, s * 0.45, s * 0.3);
    g.addColorStop(0, '#eaffea'); g.addColorStop(1, id === 'twingust' ? '#57cc7a' : item.colour);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.45);
    ctx.quadraticCurveTo(s * 0.55, -s * 0.05, 0, s * 0.4);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(43,147,72,0.6)'; ctx.lineWidth = s * 0.04;
    ctx.beginPath(); ctx.moveTo(s * 0.02, -s * 0.18); ctx.quadraticCurveTo(s * 0.34, 0, s * 0.02, s * 0.18); ctx.stroke();
  } else if (id === 'bubble') {
    const g = ctx.createRadialGradient(-s * 0.15, -s * 0.2, s * 0.05, 0, 0, s * 0.42);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.5, 'rgba(160,225,255,0.45)');
    g.addColorStop(1, 'rgba(76,201,240,0.75)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, s * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#4cc9f0'; ctx.lineWidth = s * 0.05; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.ellipse(-s * 0.16, -s * 0.2, s * 0.1, s * 0.06, -0.6, 0, Math.PI * 2); ctx.fill();
  } else if (id === 'anchor') {
    ctx.strokeStyle = '#5a4a12'; ctx.lineWidth = s * 0.13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -s * 0.28); ctx.lineTo(0, s * 0.34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-s * 0.26, -s * 0.12); ctx.lineTo(s * 0.26, -s * 0.12); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, s * 0.05, s * 0.34, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
    ctx.strokeStyle = item.colour; ctx.lineWidth = s * 0.09;
    ctx.beginPath(); ctx.moveTo(0, -s * 0.28); ctx.lineTo(0, s * 0.34); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, s * 0.05, s * 0.34, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -s * 0.38, s * 0.1, 0, Math.PI * 2); ctx.stroke();
  } else if (id === 'comet') {
    const g = ctx.createLinearGradient(-s * 0.5, s * 0.4, s * 0.3, -s * 0.3);
    g.addColorStop(0, 'rgba(255,79,216,0)'); g.addColorStop(1, item.colour);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(s * 0.32, -s * 0.34); ctx.lineTo(-s * 0.52, s * 0.18); ctx.lineTo(-s * 0.18, s * 0.52);
    ctx.closePath(); ctx.fill();
    const head = ctx.createRadialGradient(s * 0.18, -s * 0.2, 1, s * 0.2, -s * 0.18, s * 0.3);
    head.addColorStop(0, '#ffffff'); head.addColorStop(0.5, '#ffd6f5'); head.addColorStop(1, item.colour);
    ctx.fillStyle = head;
    ctx.beginPath(); ctx.arc(s * 0.2, -s * 0.18, s * 0.28, 0, Math.PI * 2); ctx.fill();
  } else if (id === 'slingshot') {
    // A forked band, pouch pulled back, stone ready — orange on dark so it
    // never reads as a mine or a kite at thumbnail size.
    ctx.strokeStyle = '#6e4a2f'; ctx.lineWidth = s * 0.11; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, s * 0.46); ctx.lineTo(0, s * 0.02); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, s * 0.08); ctx.lineTo(-s * 0.3, -s * 0.4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, s * 0.08); ctx.lineTo(s * 0.3, -s * 0.4); ctx.stroke();
    ctx.strokeStyle = '#ff7a3c'; ctx.lineWidth = s * 0.07;
    ctx.beginPath(); ctx.moveTo(-s * 0.3, -s * 0.4); ctx.lineTo(0, s * 0.14); ctx.lineTo(s * 0.3, -s * 0.4); ctx.stroke();
    const g = ctx.createRadialGradient(-s * 0.05, s * 0.05, 1, 0, s * 0.14, s * 0.17);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#ffd23f'); g.addColorStop(1, '#ff7a3c');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, s * 0.14, s * 0.16, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(122,52,10,0.8)'; ctx.lineWidth = s * 0.035; ctx.stroke();
  } else if (id === 'squall') {
    // A small angry rain cloud: grey-blue puffs, slanted rain, one bolt.
    for (const [ox, oy, r, c] of [[-0.24, 0.02, 0.24, '#5a7aa8'], [0.24, 0.02, 0.24, '#5a7aa8'], [0, -0.14, 0.3, '#7aa8d8'], [-0.12, -0.05, 0.22, '#a8c8e8']]) {
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(ox * s, oy * s, r * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = '#4cc9f0'; ctx.lineWidth = s * 0.055; ctx.lineCap = 'round';
    for (const ox of [-0.3, -0.1, 0.12, 0.32]) {
      ctx.beginPath();
      ctx.moveTo(ox * s, s * 0.2); ctx.lineTo((ox - 0.09) * s, s * 0.42);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.moveTo(s * 0.06, s * 0.12); ctx.lineTo(-s * 0.1, s * 0.4); ctx.lineTo(s * 0.0, s * 0.4);
    ctx.lineTo(-s * 0.08, s * 0.62); ctx.lineTo(s * 0.18, s * 0.32); ctx.lineTo(s * 0.07, s * 0.32);
    ctx.closePath(); ctx.fill();
  } else if (id === 'coins') {
    // Three gold coins fanned, star-stamped.
    for (const [ox, oy] of [[-0.26, 0.14], [0.26, 0.14], [0, -0.16]]) {
      const g = ctx.createRadialGradient((ox - 0.08) * s, (oy - 0.1) * s, 1, ox * s, oy * s, s * 0.27);
      g.addColorStop(0, '#fff3b0'); g.addColorStop(0.55, '#ffd23f'); g.addColorStop(1, '#d99a16');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(ox * s, oy * s, s * 0.26, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#9a6a08'; ctx.lineWidth = s * 0.04; ctx.stroke();
      ctx.strokeStyle = 'rgba(154,106,8,0.75)'; ctx.lineWidth = s * 0.03;
      ctx.beginPath(); ctx.arc(ox * s, oy * s, s * 0.17, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#9a6a08';
      ctx.font = `900 ${Math.round(s * 0.3)}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('★', ox * s, oy * s + s * 0.02);
    }
  } else if (id === 'magnet') {
    ctx.strokeStyle = '#5a189a'; ctx.lineWidth = s * 0.3; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.arc(0, -s * 0.05, s * 0.28, Math.PI, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-s * 0.28, -s * 0.05); ctx.lineTo(-s * 0.28, s * 0.32); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(s * 0.28, -s * 0.05); ctx.lineTo(s * 0.28, s * 0.32); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-s * 0.43, s * 0.18, s * 0.3, s * 0.2);
    ctx.fillRect(s * 0.13, s * 0.18, s * 0.3, s * 0.2);
    ctx.strokeStyle = item.colour; ctx.lineWidth = s * 0.1;
    ctx.beginPath(); ctx.arc(0, -s * 0.05, s * 0.28, Math.PI, 0); ctx.stroke();
  }
  ctx.restore();
}
