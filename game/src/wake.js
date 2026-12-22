// wake.js — the signature mechanic. Every kart trails a glowing wake ribbon: an
// S-curve laid on the road behind it. Sit in a rival's ribbon and cross its
// centreline three times (left, right, left) to bank a boost and upgrade your
// next item roll. Only the kart behind can weave — the leader cannot.

export const WEAVE_NEEDED = 3;
export const RIBBON_HALF = 0.5;     // lateral half-width of a ribbon, in road units
export const RIBBON_LENGTH = 5200;   // how far behind a kart its ribbon reaches
const CROSS_BAND = 0.16;             // must get this far past centre to count a cross
const LOSE_AFTER = 2.6;              // seconds outside the ribbon before the count fades

// The ribbon's centreline at a point `behind` units behind its kart. The S is
// fixed to the kart, so it streams backwards as you both move — crossing it is
// something you steer, not something that happens to you.
export function ribbonCentre(kartX, behind, time) {
  return kartX + Math.sin(behind * 0.0016 - time * 2.2) * 0.34 * Math.min(1, behind / 1400);
}

// Tracks one player's weaving against whichever rival is ahead. Pure logic:
// feed it the lateral offset from the centreline each tick, it counts crossings.
export class WeaveTracker {
  constructor() { this.reset(); }
  reset() {
    this.count = 0;          // crossings banked toward the next boost
    this.side = 0;           // -1 / +1: side of the centreline last confirmed
    this.outsideFor = 0;     // seconds spent outside any ribbon
    this.targetId = -1;      // rival currently being woven
    this.banked = 0;         // total boosts banked this race
    this.flash = 0;          // HUD celebration timer
  }
  // offset: playerX - centrelineX, or null when not in any ribbon.
  // Returns 'cross' on a counted crossing, 'bank' when the third lands, else null.
  update(offset, rivalId, dt) {
    if (this.flash > 0) this.flash -= dt;
    if (offset === null || Math.abs(offset) > RIBBON_HALF) {
      this.outsideFor += dt;
      if (this.outsideFor > LOSE_AFTER && this.count > 0) {
        this.count = 0; this.side = 0; this.targetId = -1;
      }
      return null;
    }
    this.outsideFor = 0;
    if (rivalId !== this.targetId) {
      // Switching rivals keeps your count — the weave is yours, not theirs —
      // but the side reference restarts so a lane change is not a free cross.
      this.targetId = rivalId;
      this.side = Math.abs(offset) > CROSS_BAND ? Math.sign(offset) : 0;
      return null;
    }
    if (Math.abs(offset) <= CROSS_BAND) return null;
    const side = Math.sign(offset);
    if (this.side === 0) { this.side = side; return null; }
    if (side === this.side) return null;
    this.side = side;
    this.count += 1;
    this.flash = 0.9;
    if (this.count >= WEAVE_NEEDED) {
      this.count = 0;
      this.banked += 1;
      return 'bank';
    }
    return 'cross';
  }
}

// Draw every rival ribbon that falls inside the visible road. `project(z, x)`
// returns {x, y, w} screen coords or null when off-frame; supplied by render.js.
// The ribbon is a wide translucent band on the asphalt — a real fraction of the
// road width — with glowing edges, a bright S centreline and chevrons flowing
// forward toward the kart that lays it, so the weave target reads at a glance.
export function drawWakeRibbons(ctx, G, project) {
  const { karts, player, time } = G;
  for (const kart of karts) {
    if (kart === player || kart.finished) continue;
    const gap = kart.total - player.total; // >0 means ahead of the player
    if (gap < -800 || gap > RIBBON_LENGTH + 1600) continue;
    const isTarget = G.weave.targetId === kart.id && gap > 0 && gap < RIBBON_LENGTH;
    const steps = 44;
    // Sample the ribbon from the kart backwards; fade grows toward the kart.
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const behind = (i / steps) * RIBBON_LENGTH;
      const z = kart.z - behind;
      const centre = ribbonCentre(kart.x, behind, time);
      const fade = 1 - i / steps;
      const width = RIBBON_HALF * (0.82 + 0.38 * fade);
      pts.push({
        behind, centre, fade,
        L: project(z, centre - width),
        R: project(z, centre + width),
        C: project(z, centre),
      });
    }
    // Band, far end first so the nearer, brighter ribbon paints over it.
    for (let i = steps; i >= 1; i--) {
      const a = pts[i], b = pts[i - 1];
      if (!a.L || !a.R || !b.L || !b.R) continue;
      ctx.fillStyle = isTarget
        ? `rgba(46, 205, 255, ${0.16 + 0.28 * b.fade})`
        : `rgba(110, 195, 255, ${0.035 + 0.075 * b.fade})`;
      ctx.beginPath();
      ctx.moveTo(a.L.x, a.L.y); ctx.lineTo(a.R.x, a.R.y);
      ctx.lineTo(b.R.x, b.R.y); ctx.lineTo(b.L.x, b.L.y);
      ctx.closePath(); ctx.fill();
    }
    // Glowing edges.
    ctx.lineCap = 'round';
    for (const side of ['L', 'R']) {
      for (let i = steps; i >= 1; i--) {
        const a = pts[i][side], b = pts[i - 1][side];
        if (!a || !b) continue;
        ctx.strokeStyle = isTarget
          ? `rgba(140, 240, 255, ${0.35 + 0.6 * pts[i - 1].fade})`
          : `rgba(150, 220, 255, ${0.07 + 0.16 * pts[i - 1].fade})`;
        ctx.lineWidth = Math.min(7, Math.max(1.5, b.w * (isTarget ? 0.045 : 0.03)));
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    // Centreline: wide soft glow under a bright core — the line you cross.
    for (const [widthF, alphaF] of [[0.16, 0.35], [0.07, 1]]) {
      for (let i = steps; i >= 1; i--) {
        const a = pts[i].C, b = pts[i - 1].C;
        if (!a || !b) continue;
        const base = isTarget ? 0.55 + 0.45 * pts[i - 1].fade : 0.1 + 0.22 * pts[i - 1].fade;
        ctx.strokeStyle = `rgba(215, 252, 255, ${Math.min(1, base * alphaF)})`;
        ctx.lineWidth = Math.min(widthF > 0.1 ? 24 : 11, Math.max(1.5, b.w * widthF * (isTarget ? 1 : 0.7)));
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    // Chevrons flowing forward along the target band toward the kart.
    if (!isTarget) continue;
    const flow = (time * 1400) % 780;
    for (let behind = 420 + flow; behind < Math.min(RIBBON_LENGTH - 200, gap + 320); behind += 780) {
      const fade = 1 - behind / RIBBON_LENGTH;
      const centre = ribbonCentre(kart.x, behind, time);
      const apex = project(kart.z - (behind - 190), ribbonCentre(kart.x, behind - 190, time));
      const left = project(kart.z - behind, centre - RIBBON_HALF * 0.36);
      const right = project(kart.z - behind, centre + RIBBON_HALF * 0.36);
      const inner = project(kart.z - (behind + 120), centre);
      if (!apex || !left || !right || !inner) continue;
      ctx.fillStyle = `rgba(225, 253, 255, ${0.2 + 0.38 * fade})`;
      ctx.beginPath();
      ctx.moveTo(left.x, left.y);
      ctx.lineTo(apex.x, apex.y);
      ctx.lineTo(right.x, right.y);
      ctx.lineTo(inner.x, inner.y);
      ctx.closePath(); ctx.fill();
    }
  }
}
