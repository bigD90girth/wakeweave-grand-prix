// Node tests for the pure rules: weave counting, item weighting by position,
// lap/position ordering, drift tiers, and the honest counts.
// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { WeaveTracker, WEAVE_NEEDED, ribbonCentre } from '../game/src/wake.js';
import { itemWeights, rollItem, ITEMS } from '../game/src/items.js';
import { driftTier, rankKarts, ordinal } from '../game/src/kart.js';
import { CUPS, CIRCUITS, DRIVERS, CORNERS, COUNTS } from '../game/src/cups.js';
import { buildTrack, seededRng } from '../game/src/track.js';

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
