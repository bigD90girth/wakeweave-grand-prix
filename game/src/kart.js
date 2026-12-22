// kart.js — how a kart looks and the small pure rules around one: drift charge
// tiers, race ranking, ordinals. Karts are drawn big and glossy with one strong
// colour and one silhouette per driver, so the pack tells apart in a screenshot.

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// Drift charge 0..1 -> tier. Sparks go blue, orange, pink; release boost length
// follows the tier. Held inside a wake, charge builds faster (main.js).
export function driftTier(charge) {
  if (charge >= 0.85) return { tier: 3, colour: '#ff4fd8', boost: 1.5 };
  if (charge >= 0.5) return { tier: 2, colour: '#ff9e3c', boost: 1.0 };
  if (charge >= 0.22) return { tier: 1, colour: '#4cc9f0', boost: 0.55 };
  return { tier: 0, colour: '#cfd8dc', boost: 0 };
}

// Rank by total distance covered; finished karts keep their finish order first.
export function rankKarts(karts) {
  return [...karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.total - a.total;
  });
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
  return `rgb(${r},${g},${b})`;
}

// Draw a kart from behind (the chase view). cx, cy = ground contact centre,
// w = kart width in px. opts: steer (-1..1), drift (-1/0/1), boost 0..1,
// spin (radians of spin-out), shield, comet, time, name tag for rivals.
export function drawKart(ctx, driver, cx, cy, w, opts = {}) {
  const { steer = 0, drift = 0, boost = 0, spin = 0, shield = false, comet = false, time = 0, tag = null, alpha = 1 } = opts;
  const h = w * 0.78;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  // Shadow first, squashed ellipse on the road.
  ctx.fillStyle = 'rgba(10,12,30,0.38)';
  ctx.beginPath(); ctx.ellipse(0, -h * 0.02, w * 0.56, h * 0.1, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(spin + drift * 0.16 + steer * 0.045);
  ctx.translate(0, -h * 0.5 + Math.sin(time * 22 + cx) * h * 0.006);

  const body = driver.body, trim = driver.trim;
  // Boost flame behind the exhausts, drawn before the body so it licks around it.
  if (boost > 0) {
    const fl = (0.55 + Math.sin(time * 47) * 0.16) * boost;
    for (const sx of [-0.17, 0.17]) {
      const g = ctx.createLinearGradient(0, h * 0.34, 0, h * (0.34 + fl));
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.25, comet ? '#ff4fd8' : '#ffd23f');
      g.addColorStop(0.6, comet ? '#b388ff' : '#ff7a3c');
      g.addColorStop(1, 'rgba(255,80,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(w * (sx - 0.07), h * 0.34);
      ctx.quadraticCurveTo(w * sx, h * (0.4 + fl), w * (sx + 0.07), h * 0.34);
      ctx.closePath(); ctx.fill();
    }
  }

  // Rear wheels — big, with hubcaps and a tread stripe.
  for (const sx of [-1, 1]) {
    const wx = sx * w * 0.43, wy = h * 0.28, ww = w * 0.2, wh = h * 0.48;
    ctx.fillStyle = '#15161f';
    roundRect(ctx, wx - ww / 2, wy - wh / 2, ww, wh, ww * 0.32); ctx.fill();
    ctx.fillStyle = '#262836';
    roundRect(ctx, wx - ww / 2, wy - wh / 2, ww * 0.42, wh, ww * 0.2); ctx.fill();
    ctx.fillStyle = shade(body, 1.15);
    ctx.beginPath(); ctx.ellipse(wx, wy + wh * 0.18, ww * 0.3, wh * 0.16, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8ecf4';
    ctx.beginPath(); ctx.ellipse(wx, wy + wh * 0.18, ww * 0.14, wh * 0.08, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Front wheels peeking out, turned with the steering.
  for (const sx of [-1, 1]) {
    const wx = sx * w * 0.41 + steer * w * 0.03, wy = -h * 0.02;
    ctx.save(); ctx.translate(wx, wy); ctx.rotate(steer * 0.4);
    ctx.fillStyle = '#191a26';
    roundRect(ctx, -w * 0.05, -h * 0.12, w * 0.1, h * 0.24, w * 0.04); ctx.fill();
    ctx.restore();
  }

  // Side pods.
  for (const sx of [-1, 1]) {
    const g = ctx.createLinearGradient(0, -h * 0.05, 0, h * 0.34);
    g.addColorStop(0, shade(body, 1.25)); g.addColorStop(1, shade(body, 0.62));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(sx * w * 0.18, -h * 0.08);
    ctx.lineTo(sx * w * 0.44, h * 0.02);
    ctx.lineTo(sx * w * 0.46, h * 0.34);
    ctx.lineTo(sx * w * 0.2, h * 0.38);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = trim;
    ctx.fillRect(Math.min(sx * w * 0.2, sx * w * 0.45), h * 0.2, w * 0.25, h * 0.055);
  }

  // Main body shell with a glossy top highlight.
  const shell = ctx.createLinearGradient(0, -h * 0.34, 0, h * 0.42);
  shell.addColorStop(0, shade(body, 1.35));
  shell.addColorStop(0.45, body);
  shell.addColorStop(1, shade(body, 0.55));
  ctx.fillStyle = shell;
  ctx.beginPath();
  ctx.moveTo(-w * 0.3, h * 0.4);
  ctx.quadraticCurveTo(-w * 0.36, -h * 0.05, -w * 0.2, -h * 0.3);
  ctx.quadraticCurveTo(0, -h * 0.42, w * 0.2, -h * 0.3);
  ctx.quadraticCurveTo(w * 0.36, -h * 0.05, w * 0.3, h * 0.4);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(-w * 0.1, -h * 0.22, w * 0.13, h * 0.07, -0.5, 0, Math.PI * 2); ctx.fill();
  // Racing stripe down the middle.
  ctx.fillStyle = trim;
  ctx.beginPath();
  ctx.moveTo(-w * 0.07, -h * 0.36); ctx.lineTo(w * 0.07, -h * 0.36);
  ctx.lineTo(w * 0.1, h * 0.4); ctx.lineTo(-w * 0.1, h * 0.4);
  ctx.closePath(); ctx.fill();

  // Exhaust pipes.
  for (const sx of [-0.17, 0.17]) {
    ctx.fillStyle = '#3a3f52';
    roundRect(ctx, w * sx - w * 0.055, h * 0.3, w * 0.11, h * 0.11, w * 0.03); ctx.fill();
    ctx.fillStyle = '#10121c';
    ctx.beginPath(); ctx.ellipse(w * sx, h * 0.395, w * 0.04, h * 0.028, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Rear number roundel.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(0, h * 0.24, w * 0.095, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = shade(body, 0.6); ctx.lineWidth = Math.max(1, w * 0.012); ctx.stroke();
  if (w > 46) {
    ctx.fillStyle = '#1b1e2e';
    ctx.font = `900 ${Math.round(w * 0.13)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(opts.number ?? ''), 0, h * 0.245);
  }

  // Silhouette furniture per driver shape.
  if (driver.shape === 'spoiler' || driver.shape === 'stacks') {
    ctx.fillStyle = shade(body, 0.7);
    ctx.fillRect(-w * 0.3, -h * 0.42, w * 0.05, h * 0.46);
    ctx.fillRect(w * 0.25, -h * 0.42, w * 0.05, h * 0.46);
    const wing = ctx.createLinearGradient(0, -h * 0.52, 0, -h * 0.4);
    wing.addColorStop(0, shade(body, 1.3)); wing.addColorStop(1, shade(body, 0.65));
    ctx.fillStyle = wing;
    roundRect(ctx, -w * 0.48, -h * 0.52, w * 0.96, h * 0.1, h * 0.04); ctx.fill();
    ctx.fillStyle = trim;
    ctx.fillRect(-w * 0.48, -h * 0.475, w * 0.96, h * 0.032);
    ctx.fillStyle = shade(body, 0.8);
    ctx.fillRect(-w * 0.48, -h * 0.56, w * 0.045, h * 0.17);
    ctx.fillRect(w * 0.435, -h * 0.56, w * 0.045, h * 0.17);
  }
  if (driver.shape === 'stacks') {
    for (const sx of [-0.3, 0.3]) {
      ctx.fillStyle = '#2c3044';
      roundRect(ctx, w * sx - w * 0.035, -h * 0.52, w * 0.07, h * 0.3, w * 0.02); ctx.fill();
      ctx.fillStyle = trim;
      ctx.fillRect(w * sx - w * 0.035, -h * 0.52, w * 0.07, h * 0.05);
    }
  }
  if (driver.shape === 'fin') {
    ctx.fillStyle = shade(trim, 1.05);
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.72); ctx.lineTo(w * 0.05, -h * 0.2); ctx.lineTo(-w * 0.05, -h * 0.2);
    ctx.closePath(); ctx.fill();
  }
  if (driver.shape === 'antenna') {
    ctx.strokeStyle = '#22263a'; ctx.lineWidth = Math.max(1.5, w * 0.014);
    ctx.beginPath();
    ctx.moveTo(w * 0.24, -h * 0.28);
    ctx.quadraticCurveTo(w * 0.34, -h * 0.62, w * 0.3 + Math.sin(time * 9 + cx) * w * 0.02, -h * 0.82);
    ctx.stroke();
    ctx.fillStyle = trim;
    ctx.beginPath(); ctx.arc(w * 0.3 + Math.sin(time * 9 + cx) * w * 0.02, -h * 0.84, w * 0.045, 0, Math.PI * 2); ctx.fill();
  }

  // Seat back, then the driver: torso, arms to the wheel, helmet.
  ctx.fillStyle = shade(body, 0.55);
  roundRect(ctx, -w * 0.17, -h * 0.34, w * 0.34, h * 0.36, w * 0.07); ctx.fill();
  const suit = ctx.createLinearGradient(0, -h * 0.52, 0, -h * 0.1);
  suit.addColorStop(0, shade(driver.suit, 1.3)); suit.addColorStop(1, shade(driver.suit, 0.7));
  ctx.fillStyle = suit;
  ctx.beginPath();
  ctx.moveTo(-w * 0.17, -h * 0.08);
  ctx.quadraticCurveTo(-w * 0.19, -h * 0.44, -w * 0.09, -h * 0.52);
  ctx.lineTo(w * 0.09, -h * 0.52);
  ctx.quadraticCurveTo(w * 0.19, -h * 0.44, w * 0.17, -h * 0.08);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = trim;
  ctx.fillRect(-w * 0.035, -h * 0.52, w * 0.07, h * 0.4);
  // Arms reaching forward to the wheel.
  ctx.strokeStyle = shade(driver.suit, 1.35);
  ctx.lineWidth = w * 0.08; ctx.lineCap = 'round';
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(sx * w * 0.14, -h * 0.46);
    ctx.quadraticCurveTo(sx * w * 0.23, -h * 0.36, sx * w * 0.12 + steer * w * 0.04, -h * 0.27);
    ctx.stroke();
    ctx.fillStyle = shade(driver.suit, 0.65);
    ctx.beginPath(); ctx.arc(sx * w * 0.12 + steer * w * 0.04, -h * 0.27, w * 0.045, 0, Math.PI * 2); ctx.fill();
  }
  // Steering wheel rim peeking above the dash.
  ctx.strokeStyle = '#15161f'; ctx.lineWidth = w * 0.045;
  ctx.beginPath();
  ctx.ellipse(steer * w * 0.04, -h * 0.26, w * 0.15, h * 0.09, steer * 0.35, Math.PI * 1.05, Math.PI * 1.95);
  ctx.stroke();
  // Helmet: glossy sphere, centre stripe, visor hint at the sides.
  const hx = steer * w * 0.03, hy = -h * 0.66, hr = w * 0.185;
  const helm = ctx.createRadialGradient(hx - hr * 0.4, hy - hr * 0.5, hr * 0.15, hx, hy, hr * 1.15);
  helm.addColorStop(0, shade(driver.helmet, 1.45));
  helm.addColorStop(0.55, driver.helmet);
  helm.addColorStop(1, shade(driver.helmet, 0.55));
  ctx.fillStyle = helm;
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = trim;
  ctx.fillRect(hx - hr * 0.22, hy - hr, hr * 0.44, hr * 2);
  ctx.fillStyle = 'rgba(20,24,44,0.85)';
  ctx.fillRect(hx - hr, hy - hr * 0.22, hr * 0.26, hr * 0.34);
  ctx.fillRect(hx + hr * 0.74, hy - hr * 0.22, hr * 0.26, hr * 0.34);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath(); ctx.ellipse(hx - hr * 0.42, hy - hr * 0.5, hr * 0.3, hr * 0.16, -0.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (driver.shape === 'canopy') {
    ctx.fillStyle = 'rgba(160,225,255,0.28)';
    ctx.beginPath(); ctx.ellipse(0, -h * 0.42, w * 0.27, h * 0.36, 0, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(220,245,255,0.7)'; ctx.lineWidth = Math.max(1, w * 0.012); ctx.stroke();
  }

  // Bubble shield wraps the whole kart.
  if (shield) {
    const g = ctx.createRadialGradient(-w * 0.2, -h * 0.75, w * 0.1, 0, -h * 0.35, w * 0.72);
    g.addColorStop(0, 'rgba(255,255,255,0.10)');
    g.addColorStop(0.75, 'rgba(140,220,255,0.10)');
    g.addColorStop(1, 'rgba(120,210,255,0.5)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, -h * 0.35, w * 0.66, h * 0.72, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(190,240,255,0.85)'; ctx.lineWidth = Math.max(1.5, w * 0.016); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.ellipse(-w * 0.34, -h * 0.78, w * 0.12, h * 0.07, -0.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  // Rival name tag, small and above the helmet.
  if (tag && w > 60) {
    ctx.save();
    ctx.font = `700 ${Math.max(11, Math.round(w * 0.11))}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    const tw = ctx.measureText(tag).width;
    ctx.fillStyle = 'rgba(10,14,34,0.55)';
    roundRect(ctx, cx - tw / 2 - 6, cy - h * 1.28 - Math.max(14, w * 0.13), tw + 12, Math.max(16, w * 0.15), 6);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(tag, cx, cy - h * 1.28);
    ctx.restore();
  }
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr); ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr); ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}
