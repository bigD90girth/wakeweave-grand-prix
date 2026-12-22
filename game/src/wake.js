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
export function drawWakeRibbons(ctx, G, project) {
  const { karts, player, time } = G;
  for (const kart of karts) {
    if (kart === player || kart.finished) continue;
    const gap = kart.total - player.total; // >0 means ahead of the player
    if (gap < -800 || gap > RIBBON_LENGTH + 9000) continue;
    const steps = 26;
    let prevL = null, prevR = null, prevC = null;
    // Far end first so nearer, brighter ribbon paints over it.
    for (let i = steps; i >= 0; i--) {
      const behind = (i / steps) * RIBBON_LENGTH;
      const z = kart.z - behind;
      const centre = ribbonCentre(kart.x, behind, time);
      const fade = 1 - i / steps;
      const width = RIBBON_HALF * (0.55 + 0.45 * fade);
      const L = project(z, centre - width);
      const R = project(z, centre + width);
      const C = project(z, centre);
      if (L && R && prevL && prevR) {
        const isTarget = G.weave.targetId === kart.id && gap > 0 && gap < RIBBON_LENGTH;
        ctx.fillStyle = isTarget
          ? `rgba(64, 224, 255, ${0.10 + 0.22 * fade})`
          : `rgba(120, 200, 255, ${0.05 + 0.13 * fade})`;
        ctx.beginPath();
        ctx.moveTo(prevL.x, prevL.y); ctx.lineTo(prevR.x, prevR.y);
        ctx.lineTo(R.x, R.y); ctx.lineTo(L.x, L.y);
        ctx.closePath(); ctx.fill();
        if (C && prevC) {
          ctx.strokeStyle = isTarget
            ? `rgba(190, 250, 255, ${0.35 + 0.55 * fade})`
            : `rgba(190, 230, 255, ${0.10 + 0.25 * fade})`;
          ctx.lineWidth = Math.max(1.5, C.w * 0.05);
          ctx.beginPath(); ctx.moveTo(prevC.x, prevC.y); ctx.lineTo(C.x, C.y); ctx.stroke();
        }
      }
      prevL = L; prevR = R; prevC = C;
    }
  }
}
