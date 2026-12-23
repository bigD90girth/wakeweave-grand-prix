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
  // Half a swing every ~1,200 units: behind a rival 1,750 ahead the centreline
  // has swung left, crossed to the player, and is falling back left in the
  // foreground — the whole S reads in one glance, and crossing it is steering.
  return kartX + Math.sin(behind * 0.0026 - time * 2.2) * 0.34 * Math.min(1, behind / 700);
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
    this.needed = WEAVE_NEEDED; // crossings to bank (2 in the final-lap surge)
    this.halfWidth = RIBBON_HALF; // ribbon tolerance (wider in the surge)
  }
  // offset: playerX - centrelineX, or null when not in any ribbon.
  // Returns 'cross' on a counted crossing, 'bank' when the third lands, else null.
  update(offset, rivalId, dt) {
    if (this.flash > 0) this.flash -= dt;
    if (offset === null || Math.abs(offset) > this.halfWidth) {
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
    if (this.count >= this.needed) {
      this.count = 0;
      this.banked += 1;
      return 'bank';
    }
    return 'cross';
  }
}

// Draw every rival ribbon that falls inside the visible road. `project(z, x)`
// returns {x, y, w} screen coords or null when off-frame; supplied by render.js.
// One ribbon owns the frame: the weave target gets a translucent band, a single
// bright S centreline and bold chevrons flowing toward its kart. Every other
// ribbon is a ghost — present, so the pack's wakes exist, but far too faint to
// compete. The band also thins out in the near foreground (behind the player),
// where a full-strength wash would swallow the bottom of the screen.
export function drawWakeRibbons(ctx, G, project) {
  const { karts, player, time } = G;
  // Ghost ribbons first, target last, so the bright S always paints on top.
  const ordered = [...karts].sort((a, b) =>
    (a.id === G.weave.targetId ? 1 : 0) - (b.id === G.weave.targetId ? 1 : 0));
  for (const kart of ordered) {
    if (kart === player || kart.finished || kart.eliminated) continue; // cut karts trail no wake
    const gap = kart.total - player.total; // >0 means ahead of the player
    if (gap < -800 || gap > RIBBON_LENGTH + 1600) continue;
    const isTarget = G.weave.targetId === kart.id && gap > 0 && gap < RIBBON_LENGTH;
    const steps = 48;
    // Sample the ribbon from the kart backwards; fade grows toward the kart.
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const behind = (i / steps) * RIBBON_LENGTH;
      const z = kart.z - behind;
      const centre = ribbonCentre(kart.x, behind, time);
      const fade = 1 - i / steps;
      // Narrower than the gameplay half-width: the swing must read against
      // the band, not drown inside it.
      const width = RIBBON_HALF * (G.surge ? 1.3 : 1) * (0.58 + 0.24 * fade); // surge ribbons run wide
      // Foreground taper: past the player the band lets go of the asphalt.
      const taper = behind > gap ? Math.max(0.3, 1 - (behind - gap) / 1500) : 1;
      pts.push({
        behind, centre, fade, taper,
        L: project(z, centre - width),
        R: project(z, centre + width),
        C: project(z, centre),
      });
    }
    // Band, far end first so the nearer ribbon paints over it.
    for (let i = steps; i >= 1; i--) {
      const a = pts[i], b = pts[i - 1];
      if (!a.L || !a.R || !b.L || !b.R) continue;
      ctx.fillStyle = isTarget
        ? `rgba(46, 205, 255, ${(0.05 + 0.19 * b.fade) * b.taper})`
        : `rgba(110, 195, 255, ${0.03 + 0.055 * b.fade})`;
      ctx.beginPath();
      ctx.moveTo(a.L.x, a.L.y); ctx.lineTo(a.R.x, a.R.y);
      ctx.lineTo(b.R.x, b.R.y); ctx.lineTo(b.L.x, b.L.y);
      ctx.closePath(); ctx.fill();
    }
    // Edges: a whisper on ghosts, a clean rim on the target.
    ctx.lineCap = 'round';
    for (const side of ['L', 'R']) {
      for (let i = steps; i >= 1; i--) {
        const a = pts[i][side], b = pts[i - 1][side];
        if (!a || !b) continue;
        ctx.strokeStyle = isTarget
          ? `rgba(140, 240, 255, ${(0.3 + 0.55 * pts[i - 1].fade) * pts[i - 1].taper})`
          : `rgba(150, 220, 255, ${0.09 + 0.13 * pts[i - 1].fade})`;
        ctx.lineWidth = Math.min(6, Math.max(1.2, b.w * (isTarget ? 0.04 : 0.02)));
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    // Centreline: on the target, one bright S — a soft glow under a white
    // core, tapering only slightly in the foreground so the swing still
    // completes under the player's kart. Ghosts get a hairline.
    const passes = isTarget ? [[0.13, 0.32], [0.055, 1]] : [[0.03, 0.5]];
    for (const [widthF, alphaF] of passes) {
      for (let i = steps; i >= 1; i--) {
        const a = pts[i].C, b = pts[i - 1].C;
        if (!a || !b) continue;
        const pt = pts[i - 1];
        const base = isTarget
          ? (0.6 + 0.4 * pt.fade) * (0.55 + 0.45 * pt.taper)
          : 0.13 + 0.17 * pt.fade;
        ctx.strokeStyle = `rgba(225, 253, 255, ${Math.min(1, base * alphaF)})`;
        ctx.lineWidth = Math.min(widthF > 0.1 ? 20 : 9, Math.max(1.2, b.w * widthF));
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    // Chevrons flowing forward along the target band toward the kart: wide,
    // outlined, unmistakable — three of them between rival and player.
    if (!isTarget) continue;
    const flow = (time * 1400) % 540;
    for (let behind = 360 + flow; behind < Math.min(RIBBON_LENGTH - 200, gap - 160); behind += 540) {
      const fade = 1 - behind / RIBBON_LENGTH;
      const taper = behind > gap ? Math.max(0.35, 1 - (behind - gap) / 1500) : 1;
      // Near-camera chevrons shrink toward the centreline instead of looming
      // in the foreground; the bright S itself keeps full strength.
      const near = 0.45 + 0.55 * Math.min(1, (gap - behind) / 1600);
      const centre = ribbonCentre(kart.x, behind, time);
      const apex = project(kart.z - (behind - 205 * near), ribbonCentre(kart.x, behind - 205 * near, time));
      const left = project(kart.z - behind, centre - RIBBON_HALF * 0.3 * near);
      const right = project(kart.z - behind, centre + RIBBON_HALF * 0.3 * near);
      const inner = project(kart.z - (behind + 135 * near), ribbonCentre(kart.x, behind + 135 * near, time));
      if (!apex || !left || !right || !inner) continue;
      ctx.fillStyle = `rgba(235, 254, 255, ${(0.26 + 0.34 * fade) * taper})`;
      ctx.strokeStyle = `rgba(0, 95, 150, ${0.55 * taper})`;
      ctx.lineWidth = Math.max(1.5, left.w * 0.02);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(left.x, left.y);
      ctx.lineTo(apex.x, apex.y);
      ctx.lineTo(right.x, right.y);
      ctx.lineTo(inner.x, inner.y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
}
