// Node tests for the pure rules: weave counting, item weighting by position,
// lap/position ordering, drift tiers, and the honest counts.
// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { WeaveTracker, WEAVE_NEEDED, ribbonCentre } from '../game/src/wake.js';
import { itemWeights, rollItem, ITEMS } from '../game/src/items.js';
import { driftTier, rankKarts, ordinal } from '../game/src/kart.js';
import { CUPS, CIRCUITS, DRIVERS, CORNERS, COUNTS } from '../game/src/cups.js';
import { buildTrack, seededRng, SEG_LEN } from '../game/src/track.js';
import {
  makeKart, racingLineTarget, rivalWeaveLine, tacticalItemDecision,
  rubberBandFactor, packMedian, packRubberBand, packBattleTarget, packDensity, updateAI,
} from '../game/src/ai.js';

test('weave: three centreline crossings bank a boost', () => {
  const w = new WeaveTracker();
  assert.equal(w.update(0.4, 1, 0.016), null);   // establish side
  assert.equal(w.update(-0.4, 1, 0.016), 'cross');
  assert.equal(w.update(0.4, 1, 0.016), 'cross');
  assert.equal(w.update(-0.4, 1, 0.016), 'bank');
  assert.equal(w.banked, 1);
  assert.equal(w.count, 0);
});

test('weave: staying one side never counts, small wiggles do not cross', () => {
  const w = new WeaveTracker();
  w.update(0.4, 1, 0.016);
  for (const o of [0.3, 0.45, 0.1, -0.05, 0.2, 0.5]) assert.equal(w.update(o, 1, 0.016), null);
  assert.equal(w.count, 0);
});

test('weave: leaving the ribbon fades the count', () => {
  const w = new WeaveTracker();
  w.update(0.4, 1, 0.016);
  w.update(-0.4, 1, 0.016);
  assert.equal(w.count, 1);
  for (let i = 0; i < 200; i++) w.update(null, -1, 0.016);
  assert.equal(w.count, 0);
});

test('weave: switching rivals keeps the count but not a free crossing', () => {
  const w = new WeaveTracker();
  w.update(0.4, 1, 0.016);
  w.update(-0.4, 1, 0.016);
  assert.equal(w.update(0.4, 2, 0.016), null); // new rival: side resets
  assert.equal(w.count, 1);
  assert.equal(w.update(-0.4, 2, 0.016), 'cross');
});

test('ribbon centreline snakes and settles near the kart', () => {
  const near = ribbonCentre(0.2, 100, 0);
  const far = ribbonCentre(0.2, 4000, 0);
  assert.ok(Math.abs(near - 0.2) < 0.1);
  assert.ok(Math.abs(far - 0.2) <= 0.34);
  assert.equal(WEAVE_NEEDED, 3);
});

test('items: leader gets defence, back of pack gets comebacks', () => {
  const first = itemWeights(1);
  const last = itemWeights(16);
  assert.equal(first.anchor, 0);
  assert.equal(first.comet, 0);
  assert.ok(last.anchor > 0 && last.comet > 0);
  assert.ok(first.bubble > last.bubble);
  assert.ok(first.mine > last.mine);
  assert.equal(itemWeights(8).anchor, 0);
  assert.ok(itemWeights(9).anchor > 0);
  assert.equal(itemWeights(12).comet, 0);
  assert.ok(itemWeights(13).comet > 0);
});

test('items: weave upgrade shifts the roll toward tools', () => {
  const plain = itemWeights(10, false);
  const upgraded = itemWeights(10, true);
  assert.ok(upgraded.kite > plain.kite);
  assert.ok(upgraded.anchor > plain.anchor);
  assert.ok(upgraded.bubble < plain.bubble);
});

test('items: rolls always land on a real item, gated items stay gated', () => {
  const rng = seededRng(42);
  const ids = new Set(ITEMS.map((i) => i.id));
  for (let i = 0; i < 4000; i++) {
    const id = rollItem(1, rng);
    assert.ok(ids.has(id));
    assert.notEqual(id, 'anchor');
    assert.notEqual(id, 'comet');
  }
  let sawComet = false;
  for (let i = 0; i < 4000; i++) if (rollItem(16, rng) === 'comet') sawComet = true;
  assert.ok(sawComet);
  assert.equal(ITEMS.length, 8);
});

test('ranking: distance orders the field, finishers keep finish order', () => {
  const karts = [
    { id: 0, total: 5000, finished: false, finishTime: 0 },
    { id: 1, total: 9000, finished: false, finishTime: 0 },
    { id: 2, total: 7000, finished: false, finishTime: 0 },
  ];
  assert.deepEqual(rankKarts(karts).map((k) => k.id), [1, 2, 0]);
  karts[0].finished = true; karts[0].finishTime = 90;
  karts[1].finished = true; karts[1].finishTime = 95;
  assert.deepEqual(rankKarts(karts).map((k) => k.id), [0, 1, 2]);
  assert.equal(ordinal(1), '1st');
  assert.equal(ordinal(2), '2nd');
  assert.equal(ordinal(3), '3rd');
  assert.equal(ordinal(11), '11th');
  assert.equal(ordinal(16), '16th');
});

test('drift tiers: blue, orange, pink with rising boost', () => {
  assert.equal(driftTier(0).tier, 0);
  assert.equal(driftTier(0.3).colour, '#4cc9f0');
  assert.equal(driftTier(0.6).colour, '#ff9e3c');
  assert.equal(driftTier(0.95).colour, '#ff4fd8');
  assert.ok(driftTier(0.95).boost > driftTier(0.6).boost);
  assert.ok(driftTier(0.6).boost > driftTier(0.3).boost);
});

test('counts are honest: 12 circuits, 24 layouts, 16 drivers, 96 corners, 4 cups', () => {
  assert.equal(COUNTS.circuits, 12);
  assert.equal(COUNTS.layouts, 24);
  assert.equal(COUNTS.drivers, 16);
  assert.equal(COUNTS.corners, 96);
  assert.equal(COUNTS.cups, 4);
  assert.deepEqual(CUPS.map((c) => c.cc), [50, 100, 150, 200]);
  assert.equal(new Set(DRIVERS.map((d) => d.body)).size, 16);
  const cornerNames = CORNERS.flat();
  assert.equal(new Set(cornerNames).size, 96);
});

test('every circuit builds both ways with corners, item rows and one shortcut', () => {
  CIRCUITS.forEach((circuit, i) => {
    for (const reversed of [false, true]) {
      const track = buildTrack(circuit, i, reversed);
      assert.ok(track.N > 300, `${circuit.id} segments`);
      assert.equal(track.cornerSegs.length, 8);
      assert.equal(track.itemRows.length, 7);
      assert.ok(track.segments.some((s) => s.shortcut));
      assert.ok(track.segments.some((s) => s.gantry));
      const named = track.segments.filter((s) => s.corner);
      assert.equal(named.length, 8);
    }
  });
});

// --- rival depth: racing line, wake weaving, tactical items ------------------
function fakeRace() {
  const track = buildTrack(CIRCUITS[0], 0, false);
  const karts = DRIVERS.map((d, i) => makeKart(i, d, i === 0));
  karts.forEach((k, i) => { k.total = 50000 - i * 2000; k.z = k.total % track.trackLength; });
  return { track, karts, player: karts[0], cup: CUPS[2], time: 3.2, kites: [] };
}

test('racing line: wide entry, apex at the named corner, unwind on exit', () => {
  const G = fakeRace();
  const kart = G.karts[1];
  const cornerSeg = G.track.cornerSegs[4]; // Harbourmaster Chicane, curve +5
  const apexSide = -Math.sign(G.track.segments[cornerSeg].curve);
  const at = (dist) => {
    kart.z = ((cornerSeg * SEG_LEN - dist) % G.track.trackLength + G.track.trackLength) % G.track.trackLength;
    return racingLineTarget(G, kart);
  };
  const entry = at(3400), apex = at(900), exit = at(150);
  assert.equal(entry.corner, 'Harbourmaster Chicane');
  assert.equal(entry.phase, 'entry');
  assert.ok(Math.sign(entry.x) === -apexSide, 'entry stays wide');
  assert.equal(apex.phase, 'apex');
  assert.ok(Math.sign(apex.x) === apexSide && Math.abs(apex.x) > 0.4, 'apex clips inside');
  assert.equal(exit.phase, 'exit');
  assert.ok(Math.sign(exit.x) === -apexSide, 'exit unwinds wide');
});

test('rivals weave the wake ahead and bank the same boost', () => {
  const G = fakeRace();
  const rival = G.karts[5];
  rival.weaveDrive = 0; // keen weaver
  const ahead = G.karts[4];
  ahead.total = rival.total + 1750; ahead.x = -0.18;
  G.karts.forEach((k) => { if (k !== rival && k !== ahead) k.total = rival.total - 9000 - k.id * 100; });
  // Steer the rival at the weave line for a few seconds of sim time.
  let bankedAt = -1;
  for (let t = 0; t < 600; t++) {
    G.time += 1 / 60;
    ahead.total += 9000 / 60; rival.total += 9000 / 60; // same speed, gap holds
    const line = rivalWeaveLine(G, rival, 1 / 60);
    assert.ok(line, 'weave line exists while a wake is ahead');
    rival.x += Math.max(-1.5 / 60, Math.min(1.5 / 60, line.x - rival.x));
    if (rival.weaveBanked > 0) { bankedAt = t; break; }
  }
  assert.ok(bankedAt > 0, 'three crossings banked a boost');
  assert.ok(rival.boostFor > 0 && rival.weaveUpgrade);
});

test('tactical items: shield waits for a threat, kite needs a target in range', () => {
  const G = fakeRace();
  const kart = G.karts[3];
  kart.item = 'bubble'; kart.itemHeldFor = 0;
  assert.equal(tacticalItemDecision(G, kart), false, 'no threat, shield held');
  G.kites.push({ targetId: kart.id });
  assert.equal(tacticalItemDecision(G, kart), true, 'kite incoming, shield up');
  G.kites = [];
  kart.item = 'kite';
  assert.equal(tacticalItemDecision(G, kart), true, 'target ahead in range');
  G.karts.forEach((k) => { if (k !== kart) k.total = kart.total - 3000 - k.id * 100; });
  assert.equal(tacticalItemDecision(G, kart), false, 'nobody ahead, kite held');
  kart.item = 'mine'; kart.itemHeldFor = 9;
  assert.equal(tacticalItemDecision(G, kart), true, 'held long enough, mine goes');
});

// --- pack behaviour: rubber band, battles, drafting ---------------------------
test('rubber band: continuous, monotonic, capped both ways', () => {
  assert.equal(rubberBandFactor(0), 1);
  // Behind the reference helps, ahead eases off, smoothly through zero.
  assert.ok(rubberBandFactor(-4000) > 1 && rubberBandFactor(-4000) < 1.03);
  assert.ok(rubberBandFactor(4000) < 1 && rubberBandFactor(4000) > 0.98);
  let prev = Infinity;
  for (let gap = -120000; gap <= 120000; gap += 4000) {
    const f = rubberBandFactor(gap);
    // Strictly decreasing through the racing range; flat only where the
    // curve has saturated at its caps.
    assert.ok(Math.abs(gap) < 60000 ? f < prev : f <= prev, `monotonic at ${gap}`);
    prev = f;
  }
  // Caps: the tail never gains more than 10%, the leader never loses over 7%.
  assert.ok(rubberBandFactor(-500000) <= 1.10 && rubberBandFactor(-500000) > 1.09);
  assert.ok(rubberBandFactor(500000) >= 0.929 && rubberBandFactor(500000) < 0.94);
});

test('pack median and blended band keep the tail attached', () => {
  const G = fakeRace();
  G.karts.forEach((k, i) => { k.total = 100000 - i * 3000; });
  assert.equal(packMedian(G.karts), 100000 - 7.5 * 3000);
  const leader = G.karts[1], tail = G.karts[15];
  const median = packMedian(G.karts);
  assert.ok(packRubberBand(tail, G.player.total, median) > 1.03, 'tail is helped');
  assert.ok(packRubberBand(leader, G.player.total, median) < 1, 'leader is eased');
  const mid = G.karts[8];
  assert.ok(Math.abs(packRubberBand(mid, mid.total, median) - 1) < 0.02, 'midfield left alone');
});

test('pack battle: draft in the ribbon, then pull out to pass', () => {
  const G = fakeRace();
  const kart = G.karts[5];
  const ahead = G.karts[4];
  G.karts.forEach((k) => { if (k !== kart && k !== ahead) k.total = kart.total - 20000 - k.id * 100; });
  kart.x = 0; kart.speed = 10000;
  ahead.x = 0; ahead.speed = 10000;
  ahead.total = kart.total + 2400;
  // Centreline at that gap: sit on it to be drafting.
  kart.x = ribbonCentre(ahead.x, 2400, G.time);
  const draft = packBattleTarget(G, kart);
  assert.equal(draft.mode, 'draft');
  assert.equal(draft.draft, true);
  // Closed right up at equal speed: pull out to a side with room.
  ahead.total = kart.total + 900;
  kart.x = ahead.x + 0.1;
  const pass = packBattleTarget(G, kart);
  assert.equal(pass.mode, 'pass');
  assert.ok(Math.abs(pass.x - ahead.x) > 0.5, 'pulls out beside the kart ahead');
});

test('pack battle: defend the inside, hold room alongside', () => {
  const G = fakeRace();
  const kart = G.karts[5];
  const lunger = G.karts[6];
  G.karts.forEach((k) => { if (k !== kart && k !== lunger) k.total = kart.total + 30000 + k.id * 100; });
  kart.x = 0.1; kart.speed = 10000;
  lunger.x = -0.55; lunger.speed = 10300;
  lunger.total = kart.total - 1100;
  const defend = packBattleTarget(G, kart);
  assert.equal(defend.mode, 'defend');
  assert.ok(defend.x < -0.3, 'moves across to block the lunging side');
  // Wheel to wheel: keep half a kart of room, do not drive through them.
  lunger.total = kart.total - 200;
  lunger.x = -0.35;
  const alongside = packBattleTarget(G, kart);
  assert.equal(alongside.mode, 'alongside');
  assert.ok(Math.abs(alongside.x - lunger.x) >= 0.45);
  // Empty road: no battle, the racing line owns the kart.
  lunger.total = kart.total - 30000;
  assert.equal(packBattleTarget(G, kart), null);
});

test('updateAI: drafting state and drift charge build in a pack', () => {
  const G = fakeRace();
  G.packMedian = packMedian(G.karts);
  const kart = G.karts[5];
  const ahead = G.karts[4];
  ahead.total = kart.total + 2400; ahead.x = 0; ahead.speed = 10000;
  kart.x = ribbonCentre(0, 2400, G.time);
  kart.speed = 10000;
  assert.ok(packDensity(G, kart) >= 2);
  updateAI(G, kart, 1 / 60);
  assert.equal(kart.drafting, true);
  assert.equal(kart.battleMode, 'draft');
  // A held item stays on the kart for the telegraph bubble to draw.
  kart.item = 'kite';
  updateAI(G, kart, 1 / 60);
  assert.ok(kart.item === 'kite' || kart.item === null); // fired or still telegraphed
  assert.equal(makeKart(3, DRIVERS[3], false).drafting, false);
});

test('track dressing: arches, billboards, grandstands, corner furniture', () => {
  for (const [i, circuit] of CIRCUITS.entries()) {
    const track = buildTrack(circuit, i, false);
    const kinds = new Set(track.segments.flatMap((s) => s.sprites.map((sp) => sp.kind)));
    for (const kind of ['grandstand', 'billboard', 'tyrestack', 'chevron', 'fence', 'flowers', 'cone']) {
      assert.ok(kinds.has(kind), `${circuit.id} has ${kind}`);
    }
    assert.ok(track.segments.filter((s) => s.arch).length >= 7, `${circuit.id} banner arches`);
    assert.ok(track.segments.filter((s) => s.bunting).length >= 10, `${circuit.id} bunting`);
    const billboards = track.segments.flatMap((s) => s.sprites).filter((sp) => sp.kind === 'billboard');
    assert.ok(billboards.every((b) => typeof b.text === 'string' && b.text.length > 0));
  }
});
