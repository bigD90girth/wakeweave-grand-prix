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

// Rank by total distance covered; finished karts keep their finish order
// first. Knockout-eliminated karts rank below everyone still racing: a kart
// cut at a later checkpoint outranks one cut earlier, and within one cut the
// order they held at the line is the order they keep (koPlace).
export function rankKarts(karts) {
  return [...karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    if (a.eliminated && b.eliminated) {
      return (b.koRound - a.koRound) || (a.koPlace - b.koPlace);
    }
    if (a.eliminated) return 1;
    if (b.eliminated) return -1;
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
// w = kart width in px (outer edge of the rear tires). The driver is drawn in
// proportion — helmet about a fifth of the kart's width — so the kart reads as
// a machine with a person in it, not a ball on a trapezoid. opts: steer
// (-1..1), drift (-1/0/1), boost 0..1, spin (radians of spin-out), shield,
// comet, time, name tag for rivals, roll (body lean under drift/steering),
// pitch (nose dive under braking, lift under boost), shake (countdown buzz).
export function drawKart(ctx, driver, cx, cy, w, opts = {}) {
  const { steer = 0, drift = 0, boost = 0, spin = 0, shield = false, comet = false, time = 0, tag = null, alpha = 1, roll = 0, pitch = 0, shake = 0 } = opts;
  const u = w / 100; // one design unit; the kart is 100 wide, ~80 tall
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  // Soft drop shadow: two squashed ellipses, wide faint + tight dark.
  ctx.fillStyle = 'rgba(10,12,30,0.22)';
  ctx.beginPath(); ctx.ellipse(0, -1 * u, 56 * u, 9 * u, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(10,12,30,0.38)';
  ctx.beginPath(); ctx.ellipse(0, -1 * u, 47 * u, 6.5 * u, 0, 0, Math.PI * 2); ctx.fill();
  // Body roll leans the shell into the slide; pitch squashes it nose-down
  // under braking or lifts it under boost. The shadow stays planted.
  ctx.rotate(spin + drift * 0.13 + steer * 0.04 + roll);
  ctx.translate(shake * Math.sin(time * 57 + cx) * u, Math.sin(time * 22 + cx) * 0.7 * u + pitch * 2.6 * u);
  ctx.scale(1, 1 - pitch * 0.045);

  const body = driver.body, trim = driver.trim;

  // Boost flames licking back from the twin exhausts, under everything else.
  if (boost > 0) {
    const fl = (16 + Math.sin(time * 47) * 5) * boost;
    for (const sx of [-15, 15]) {
      const g = ctx.createLinearGradient(0, -4 * u, 0, (-4 + fl + 14) * u);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.25, comet ? '#ff4fd8' : '#ffd23f');
      g.addColorStop(0.6, comet ? '#b388ff' : '#ff7a3c');
      g.addColorStop(1, 'rgba(255,80,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo((sx - 5.5) * u, -5 * u);
      ctx.quadraticCurveTo(sx * u, (fl + 12) * u, (sx + 5.5) * u, -5 * u);
      ctx.closePath(); ctx.fill();
    }
  }

  // Front wheels peeking out beyond the nose, turned with the steering.
  for (const sx of [-1, 1]) {
    ctx.save();
    ctx.translate((sx * 33 + steer * 3) * u, -30 * u);
    ctx.rotate(steer * 0.38);
    ctx.fillStyle = '#191a26';
    roundRect(ctx, -5.5 * u, -11 * u, 11 * u, 22 * u, 4 * u); ctx.fill();
    ctx.fillStyle = '#2c2f42';
    roundRect(ctx, -5.5 * u, -11 * u, 4 * u, 22 * u, 2 * u); ctx.fill();
    ctx.restore();
  }

  // Nose cone: the far, narrow end of the kart, tapering away from camera.
  const nose = ctx.createLinearGradient(0, -54 * u, 0, -30 * u);
  nose.addColorStop(0, shade(body, 1.3)); nose.addColorStop(1, shade(body, 0.85));
  ctx.fillStyle = nose;
  ctx.beginPath();
  ctx.moveTo(-17 * u, -30 * u);
  ctx.quadraticCurveTo(-15 * u, -50 * u, -6 * u, -54 * u);
  ctx.lineTo(6 * u, -54 * u);
  ctx.quadraticCurveTo(15 * u, -50 * u, 17 * u, -30 * u);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = trim;
  ctx.beginPath();
  ctx.moveTo(-3.4 * u, -54 * u); ctx.lineTo(3.4 * u, -54 * u);
  ctx.lineTo(4.6 * u, -32 * u); ctx.lineTo(-4.6 * u, -32 * u);
  ctx.closePath(); ctx.fill();

  // Rear wing (spoiler / twin-stack silhouettes): narrower than the body,
  // on two short struts, drawn before the driver so the centre is occluded
  // and the ends read as a wing behind the seat, not a bar on sticks.
  if (driver.shape === 'spoiler' || driver.shape === 'stacks') {
    ctx.fillStyle = shade(body, 0.62);
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(sx * 13 * u, -26 * u);
      ctx.lineTo(sx * 19 * u, -47 * u);
      ctx.lineTo(sx * 24 * u, -47 * u);
      ctx.lineTo(sx * 20 * u, -26 * u);
      ctx.closePath(); ctx.fill();
    }
    const wing = ctx.createLinearGradient(0, -55 * u, 0, -46 * u);
    wing.addColorStop(0, shade(body, 1.35)); wing.addColorStop(1, shade(body, 0.6));
    ctx.fillStyle = wing;
    roundRect(ctx, -34 * u, -55 * u, 68 * u, 8.5 * u, 3.5 * u); ctx.fill();
    ctx.fillStyle = trim;
    ctx.fillRect(-34 * u, -50.5 * u, 68 * u, 2.6 * u);
    // End plates.
    ctx.fillStyle = shade(body, 0.8);
    roundRect(ctx, -36 * u, -58 * u, 4 * u, 14 * u, 1.6 * u); ctx.fill();
    roundRect(ctx, 32 * u, -58 * u, 4 * u, 14 * u, 1.6 * u); ctx.fill();
  }
  if (driver.shape === 'stacks') {
    for (const sx of [-27, 27]) {
      ctx.fillStyle = '#2c3044';
      roundRect(ctx, (sx - 3) * u, -52 * u, 6 * u, 26 * u, 2 * u); ctx.fill();
      ctx.fillStyle = trim;
      ctx.fillRect((sx - 3) * u, -52 * u, 6 * u, 4.5 * u);
    }
  }
  if (driver.shape === 'fin') {
    const fin = ctx.createLinearGradient(0, -66 * u, 0, -34 * u);
    fin.addColorStop(0, shade(trim, 1.1)); fin.addColorStop(1, shade(trim, 0.7));
    ctx.fillStyle = fin;
    ctx.beginPath();
    ctx.moveTo(0, -68 * u);
    ctx.quadraticCurveTo(4.5 * u, -48 * u, 4 * u, -34 * u);
    ctx.lineTo(-4 * u, -34 * u);
    ctx.quadraticCurveTo(-4.5 * u, -48 * u, 0, -68 * u);
    ctx.closePath(); ctx.fill();
  }
  if (driver.shape === 'antenna') {
    const sway = Math.sin(time * 9 + cx) * 2 * u;
    ctx.strokeStyle = '#22263a'; ctx.lineWidth = Math.max(1.2, 1.4 * u); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(22 * u, -34 * u);
    ctx.quadraticCurveTo(31 * u, -56 * u, 27 * u + sway, -74 * u);
    ctx.stroke();
    ctx.fillStyle = trim;
    ctx.beginPath(); ctx.arc(27 * u + sway, -76 * u, 4 * u, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath(); ctx.arc(25.6 * u + sway, -77.4 * u, 1.4 * u, 0, Math.PI * 2); ctx.fill();
  }

  // Side pods: sculpted, widest at the rear, with a trim slash and intake.
  for (const sx of [-1, 1]) {
    const g = ctx.createLinearGradient(0, -38 * u, 0, -6 * u);
    g.addColorStop(0, shade(body, 1.28)); g.addColorStop(0.55, body); g.addColorStop(1, shade(body, 0.58));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(sx * 13 * u, -36 * u);
    ctx.quadraticCurveTo(sx * 34 * u, -34 * u, sx * 41 * u, -24 * u);
    ctx.quadraticCurveTo(sx * 44 * u, -14 * u, sx * 40 * u, -7 * u);
    ctx.lineTo(sx * 16 * u, -6 * u);
    ctx.quadraticCurveTo(sx * 12 * u, -20 * u, sx * 13 * u, -36 * u);
    ctx.closePath(); ctx.fill();
    // Intake scoop shadow + trim slash.
    ctx.fillStyle = 'rgba(10,12,30,0.4)';
    ctx.beginPath(); ctx.ellipse(sx * 30 * u, -27 * u, 7 * u, 3.4 * u, sx * 0.25, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.moveTo(sx * 16 * u, -15 * u); ctx.lineTo(sx * 41 * u, -17.5 * u);
    ctx.lineTo(sx * 40.5 * u, -12.5 * u); ctx.lineTo(sx * 16 * u, -10.5 * u);
    ctx.closePath(); ctx.fill();
    // Top highlight.
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    ctx.beginPath(); ctx.ellipse(sx * 26 * u, -33 * u, 10 * u, 2.6 * u, sx * 0.18, 0, Math.PI * 2); ctx.fill();
  }

  // Rear body panel between the pods, tapering up to the seat.
  const shell = ctx.createLinearGradient(0, -40 * u, 0, -4 * u);
  shell.addColorStop(0, shade(body, 1.22));
  shell.addColorStop(0.5, body);
  shell.addColorStop(1, shade(body, 0.52));
  ctx.fillStyle = shell;
  ctx.beginPath();
  ctx.moveTo(-31 * u, -6 * u);
  ctx.quadraticCurveTo(-32 * u, -26 * u, -20 * u, -38 * u);
  ctx.quadraticCurveTo(0, -44 * u, 20 * u, -38 * u);
  ctx.quadraticCurveTo(32 * u, -26 * u, 31 * u, -6 * u);
  ctx.quadraticCurveTo(0, -2 * u, -31 * u, -6 * u);
  ctx.closePath(); ctx.fill();
  // Centre stripe continuing from the nose.
  ctx.fillStyle = trim;
  ctx.beginPath();
  ctx.moveTo(-4.6 * u, -40 * u); ctx.lineTo(4.6 * u, -40 * u);
  ctx.lineTo(6.4 * u, -5 * u); ctx.lineTo(-6.4 * u, -5 * u);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.beginPath(); ctx.ellipse(-13 * u, -34 * u, 9 * u, 3.4 * u, -0.45, 0, Math.PI * 2); ctx.fill();

  // Rear tires: big, treaded, hubcapped — drawn over the pods' rear corners.
  // Sidewall gradient, a trim ring, deep chevron tread and a metallic hub
  // with lug nuts, so they never read as black slabs at screenshot size.
  for (const sx of [-1, 1]) {
    const wx = sx * 40 * u, wy = -15 * u, ww = 20 * u, wh = 32 * u;
    const tyre = ctx.createLinearGradient(wx - ww / 2, 0, wx + ww / 2, 0);
    tyre.addColorStop(0, '#23263a'); tyre.addColorStop(0.5, '#14151f'); tyre.addColorStop(1, '#2e3249');
    ctx.fillStyle = tyre;
    roundRect(ctx, wx - ww / 2, wy - wh / 2, ww, wh, 7 * u); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = Math.max(1, 1.1 * u);
    roundRect(ctx, wx - ww / 2 + 1.6 * u, wy - wh / 2 + 1.6 * u, ww - 3.2 * u, wh - 3.2 * u, 6 * u); ctx.stroke();
    // Tread chevrons, bold enough to survive a thumbnail.
    ctx.strokeStyle = 'rgba(220,228,245,0.42)';
    ctx.lineWidth = Math.max(1.4, 2.3 * u); ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const ty = wy - wh * 0.38 + i * wh * 0.25;
      ctx.beginPath();
      ctx.moveTo(wx - ww * 0.36, ty);
      ctx.lineTo(wx, ty + wh * 0.1);
      ctx.lineTo(wx + ww * 0.36, ty);
      ctx.stroke();
    }
    // Sidewall trim ring in the driver's trim colour.
    ctx.strokeStyle = trim; ctx.lineWidth = Math.max(1.4, 2 * u);
    ctx.beginPath(); ctx.ellipse(wx, wy + 3 * u, 7.4 * u, 8.6 * u, 0, 0, Math.PI * 2); ctx.stroke();
    // Metallic hub with five lug nuts and a coloured centre cap.
    const hub = ctx.createRadialGradient(wx - 2 * u, wy + 1 * u, 1 * u, wx, wy + 3 * u, 6.4 * u);
    hub.addColorStop(0, '#f4f7fc'); hub.addColorStop(0.6, '#aeb8cc'); hub.addColorStop(1, '#5c6478');
    ctx.fillStyle = hub;
    ctx.beginPath(); ctx.ellipse(wx, wy + 3 * u, 5.8 * u, 6.6 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2c3044';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.5;
      ctx.beginPath();
      ctx.arc(wx + Math.cos(a) * 3.6 * u, wy + 3 * u + Math.sin(a) * 4.1 * u, Math.max(0.9, 1.05 * u), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = shade(body, 1.15);
    ctx.beginPath(); ctx.ellipse(wx, wy + 3 * u, 2.1 * u, 2.4 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.ellipse(wx - 0.7 * u, wy + 2.2 * u, 0.8 * u, 0.9 * u, 0, 0, Math.PI * 2); ctx.fill();
  }

  // Twin exhausts with dark mouths.
  for (const sx of [-15, 15]) {
    ctx.fillStyle = '#454b63';
    roundRect(ctx, (sx - 5) * u, -11 * u, 10 * u, 8 * u, 2.6 * u); ctx.fill();
    ctx.fillStyle = '#0d0f18';
    ctx.beginPath(); ctx.ellipse(sx * u, -4.6 * u, 3.8 * u, 2.2 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect((sx - 4) * u, -10.4 * u, 8 * u, 1.4 * u);
  }
  // Rear number plate.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(0, -19 * u, 8.2 * u, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = shade(body, 0.55); ctx.lineWidth = Math.max(1, 1.4 * u); ctx.stroke();
  if (w > 42 && opts.number !== undefined) {
    ctx.fillStyle = '#1b1e2e';
    ctx.font = `900 ${Math.round(11.5 * u)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(opts.number), 0, -18.6 * u);
  }

  // Seat back wrapping the driver.
  const seat = ctx.createLinearGradient(0, -52 * u, 0, -24 * u);
  seat.addColorStop(0, shade(body, 0.72)); seat.addColorStop(1, shade(body, 0.42));
  ctx.fillStyle = seat;
  roundRect(ctx, -16.5 * u, -52 * u, 33 * u, 29 * u, 7 * u); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  roundRect(ctx, -16.5 * u, -52 * u, 33 * u, 4 * u, 2 * u); ctx.fill();

  // Driver torso: shoulders, tapered waist, suit stripe.
  const suit = ctx.createLinearGradient(0, -58 * u, 0, -26 * u);
  suit.addColorStop(0, shade(driver.suit, 1.32)); suit.addColorStop(1, shade(driver.suit, 0.68));
  ctx.fillStyle = suit;
  ctx.beginPath();
  ctx.moveTo(-10 * u, -27 * u);
  ctx.quadraticCurveTo(-14.5 * u, -40 * u, -13 * u, -52 * u);
  ctx.quadraticCurveTo(-12 * u, -58 * u, -5 * u, -58.5 * u);
  ctx.lineTo(5 * u, -58.5 * u);
  ctx.quadraticCurveTo(12 * u, -58 * u, 13 * u, -52 * u);
  ctx.quadraticCurveTo(14.5 * u, -40 * u, 10 * u, -27 * u);
  ctx.quadraticCurveTo(0, -24 * u, -10 * u, -27 * u);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = trim;
  ctx.fillRect(-2.6 * u, -58 * u, 5.2 * u, 31 * u);
  // Shoulder shading.
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath(); ctx.ellipse(-10.5 * u, -50 * u, 4 * u, 8 * u, 0.25, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(10.5 * u, -50 * u, 4 * u, 8 * u, -0.25, 0, Math.PI * 2); ctx.fill();

  // Arms angled down-forward to a visible steering wheel.
  const wheelX = steer * 3.5 * u, wheelY = -43 * u;
  ctx.strokeStyle = '#14161f'; ctx.lineWidth = Math.max(1.6, 3.4 * u); ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(wheelX, wheelY, 12.5 * u, 6.8 * u, steer * 0.32, Math.PI * 0.98, Math.PI * 2.02);
  ctx.stroke();
  ctx.strokeStyle = shade(driver.suit, 1.3);
  ctx.lineWidth = 6.4 * u;
  for (const sx of [-1, 1]) {
    const handX = wheelX + sx * 11.5 * u, handY = wheelY - 1.5 * u;
    ctx.beginPath();
    ctx.moveTo(sx * 11.5 * u, -53 * u);
    ctx.quadraticCurveTo(sx * 17.5 * u, -47 * u, handX, handY);
    ctx.stroke();
    // Glove.
    ctx.fillStyle = shade(driver.suit, 0.6);
    ctx.beginPath(); ctx.arc(handX, handY, 3.6 * u, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = trim;
    ctx.beginPath(); ctx.arc(handX, handY - 1 * u, 2 * u, 0, Math.PI * 2); ctx.fill();
  }
  // Wheel spokes + hub over the torso's lower edge.
  ctx.strokeStyle = '#14161f'; ctx.lineWidth = Math.max(1.4, 2.6 * u);
  ctx.beginPath();
  ctx.moveTo(wheelX - 11 * u, wheelY - 1 * u); ctx.lineTo(wheelX + 11 * u, wheelY - 1 * u);
  ctx.stroke();
  ctx.fillStyle = shade(body, 1.05);
  ctx.beginPath(); ctx.arc(wheelX, wheelY - 1 * u, 3.4 * u, 0, Math.PI * 2); ctx.fill();

  // Helmet: proportionate sphere, centre stripe, visor wraps at the sides,
  // chin bar shadow underneath. Diameter ~23% of kart width.
  const hx = steer * 2.4 * u, hy = -68 * u, hr = 11.5 * u;
  // Neck / collar.
  ctx.fillStyle = shade(driver.suit, 0.55);
  roundRect(ctx, hx - 5 * u, hy + hr * 0.72, 10 * u, 6 * u, 2.4 * u); ctx.fill();
  const helm = ctx.createRadialGradient(hx - hr * 0.42, hy - hr * 0.52, hr * 0.14, hx, hy, hr * 1.18);
  helm.addColorStop(0, shade(driver.helmet, 1.45));
  helm.addColorStop(0.55, driver.helmet);
  helm.addColorStop(1, shade(driver.helmet, 0.52));
  ctx.fillStyle = helm;
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.clip();
  // Centre stripe following the sphere.
  ctx.fillStyle = trim;
  ctx.beginPath();
  ctx.moveTo(hx - hr * 0.2, hy - hr);
  ctx.quadraticCurveTo(hx, hy - hr * 0.4, hx - hr * 0.24, hy + hr);
  ctx.lineTo(hx + hr * 0.24, hy + hr);
  ctx.quadraticCurveTo(hx, hy - hr * 0.4, hx + hr * 0.2, hy - hr);
  ctx.closePath(); ctx.fill();
  // Visor: dark band wrapping both sides (we see the back of the helmet).
  ctx.fillStyle = 'rgba(16,20,40,0.88)';
  ctx.fillRect(hx - hr, hy - hr * 0.3, hr * 0.34, hr * 0.4);
  ctx.fillRect(hx + hr * 0.66, hy - hr * 0.3, hr * 0.34, hr * 0.4);
  ctx.fillStyle = 'rgba(140,220,255,0.5)';
  ctx.fillRect(hx - hr, hy - hr * 0.3, hr * 0.34, hr * 0.1);
  ctx.fillRect(hx + hr * 0.66, hy - hr * 0.3, hr * 0.34, hr * 0.1);
  // Chin-bar shadow + gloss.
  ctx.fillStyle = 'rgba(10,12,30,0.28)';
  ctx.beginPath(); ctx.ellipse(hx, hy + hr * 0.88, hr * 0.72, hr * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath(); ctx.ellipse(hx - hr * 0.44, hy - hr * 0.54, hr * 0.3, hr * 0.15, -0.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(10,12,30,0.35)'; ctx.lineWidth = Math.max(1, 1.1 * u);
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.stroke();

  if (driver.shape === 'canopy') {
    ctx.fillStyle = 'rgba(160,225,255,0.22)';
    ctx.beginPath(); ctx.ellipse(0, -46 * u, 21 * u, 30 * u, 0, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(220,245,255,0.75)'; ctx.lineWidth = Math.max(1, 1.3 * u); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.ellipse(-10 * u, -66 * u, 6 * u, 3 * u, -0.6, 0, Math.PI * 2); ctx.fill();
  }

  // Bubble shield wraps the whole kart.
  if (shield) {
    const g = ctx.createRadialGradient(-18 * u, -68 * u, 8 * u, 0, -40 * u, 62 * u);
    g.addColorStop(0, 'rgba(255,255,255,0.10)');
    g.addColorStop(0.75, 'rgba(140,220,255,0.10)');
    g.addColorStop(1, 'rgba(120,210,255,0.5)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, -40 * u, 57 * u, 50 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(190,240,255,0.85)'; ctx.lineWidth = Math.max(1.5, 1.6 * u); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.ellipse(-30 * u, -74 * u, 10 * u, 5 * u, -0.6, 0, Math.PI * 2); ctx.fill();
  }

  // Spin-out stars circling the helmet — the kart turns exactly once
  // (main.js drives spinAngle 0→2π over the spin), stars sell the dizziness.
  if (spin !== 0) {
    for (let i = 0; i < 3; i++) {
      const a = time * 7 + (i / 3) * Math.PI * 2;
      const sxp = Math.cos(a) * 17 * u, syp = -84 * u + Math.sin(a) * 4.5 * u;
      const r = 4.6 * u;
      ctx.fillStyle = '#ffd23f';
      ctx.strokeStyle = 'rgba(120,80,0,0.7)'; ctx.lineWidth = Math.max(1, 0.9 * u);
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const ang = (k / 10) * Math.PI * 2 - Math.PI / 2;
        const rad = k % 2 ? r * 0.45 : r;
        const px = sxp + Math.cos(ang) * rad, py = syp + Math.sin(ang) * rad;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
  ctx.restore();

  // Rival name tag, small and above the helmet.
  if (tag && w > 58) {
    ctx.save();
    const size = Math.max(11, Math.round(w * 0.115));
    ctx.font = `700 ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    const tw = ctx.measureText(tag).width;
    const ty = cy - w * 0.86;
    ctx.fillStyle = 'rgba(10,14,34,0.6)';
    roundRect(ctx, cx - tw / 2 - 7, ty - size - 7, tw + 14, size + 9, 7);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(tag, cx, ty - 3);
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
