// items.js — 8 items, position-weighted so the back of the pack gets comebacks
// and the leader gets defence. Every item reads before it hits: mines blink,
// kites trail ribbon, the anchor drops a shadow on the leader first.

export const ITEMS = [
  { id: 'mine',   name: 'Lantern Mine',  colour: '#ff5964', glyph: 'mine',   blurb: 'Dropped behind you. Blinks, then bites.' },
  { id: 'kite',   name: 'Seeker Kite',   colour: '#ff2fb3', glyph: 'kite',   blurb: 'Homes on the kart ahead, ribbon and all.' },
  { id: 'gust',   name: 'Gust Sail',     colour: '#80ed99', glyph: 'sail',   blurb: 'Boost that ignores off-road. Shortcut fuel.' },
  { id: 'bubble', name: 'Bubble Shield', colour: '#caf0f8', glyph: 'bubble', blurb: 'Trails behind you, blocks one hit.' },
  { id: 'anchor', name: 'Anchor Drop',   colour: '#ffd23f', glyph: 'anchor', blurb: 'Slows the leader. Back half only.' },
  { id: 'comet',  name: 'Comet',         colour: '#ff4fd8', glyph: 'comet',  blurb: 'Invincible charge from the last places.' },
  { id: 'triple', name: 'Triple Lanterns', colour: '#ff9e6e', glyph: 'triple', blurb: 'Three mines orbiting as a guard ring.' },
  { id: 'magnet', name: 'Wake Magnet',   colour: '#b388ff', glyph: 'magnet', blurb: 'Pulls you into the nearest wake and holds the line.' },
];
export const itemById = (id) => ITEMS.find((i) => i.id === id);

// Weights by race position (1..16). Leader: defence. Midfield: tools. Back:
// comebacks. Anchor only from 9th down, Comet only from 13th down.
const WEIGHTS = {
  mine:   [30, 26, 22, 18, 14, 12, 10, 8, 6, 5, 4, 4, 3, 3, 2, 2],
  kite:   [4, 8, 12, 16, 18, 18, 16, 14, 12, 10, 8, 8, 6, 6, 5, 5],
  gust:   [10, 14, 18, 20, 22, 22, 20, 18, 16, 16, 14, 14, 12, 12, 10, 10],
  bubble: [34, 30, 24, 18, 14, 12, 10, 8, 6, 6, 5, 5, 4, 4, 3, 3],
  anchor: [0, 0, 0, 0, 0, 0, 0, 0, 10, 12, 14, 16, 18, 20, 22, 24],
  comet:  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 16, 20, 24, 28],
  triple: [16, 14, 12, 10, 8, 8, 6, 6, 5, 5, 4, 4, 3, 3, 3, 3],
  magnet: [6, 8, 10, 12, 14, 14, 16, 16, 14, 12, 10, 8, 6, 5, 4, 4],
};
export function itemWeights(position, upgraded = false) {
  const p = Math.max(1, Math.min(16, position)) - 1;
  const out = {};
  for (const item of ITEMS) {
    let w = WEIGHTS[item.id][p];
    // A banked Wake Weave upgrades the roll: comebacks and tools get heavier,
    // plain defence gets lighter. This is the second half of the reward.
    if (upgraded && w > 0) {
      if (['kite', 'gust', 'anchor', 'comet', 'magnet'].includes(item.id)) w = Math.round(w * 1.9);
      if (['mine', 'bubble'].includes(item.id)) w = Math.max(1, Math.round(w * 0.4));
    }
    out[item.id] = w;
  }
  return out;
}
export function rollItem(position, rng, upgraded = false) {
  const weights = itemWeights(position, upgraded);
  let total = 0;
  for (const id in weights) total += weights[id];
  let r = rng() * total;
  for (const item of ITEMS) {
    r -= weights[item.id];
    if (r <= 0) return item.id;
  }
  return 'gust';
}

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
  } else if (id === 'gust') {
    ctx.strokeStyle = '#2b9348'; ctx.lineWidth = s * 0.08;
    ctx.beginPath(); ctx.moveTo(0, -s * 0.45); ctx.lineTo(0, s * 0.45); ctx.stroke();
    const g = ctx.createLinearGradient(0, -s * 0.4, s * 0.45, s * 0.3);
    g.addColorStop(0, '#eaffea'); g.addColorStop(1, item.colour);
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
