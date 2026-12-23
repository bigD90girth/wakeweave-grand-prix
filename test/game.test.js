// Node tests for the pure rules: weave counting, item weighting by position,
// lap/position ordering, drift tiers, and the honest counts.
// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { WeaveTracker, WEAVE_NEEDED, ribbonCentre } from '../game/src/wake.js';
import {
  itemWeights, rollItem, ITEMS, comebackTier, anchorTelegraph, ANCHOR_DELAY,
  slingshotBoost, coinTopSpeedFactor, COIN_MAX,
} from '../game/src/items.js';
import { driftTier, rankKarts, ordinal } from '../game/src/kart.js';
import { CUPS, CIRCUITS, DRIVERS, CORNERS, COUNTS } from '../game/src/cups.js';
import { buildTrack, seededRng, SEG_LEN, cutOpenFor, SHORTCUT_KINDS } from '../game/src/track.js';
import {
  makeKart, racingLineTarget, rivalWeaveLine, tacticalItemDecision,
  rubberBandFactor, packMedian, packRubberBand, packBattleTarget, packDensity, updateAI,
  shortcutTarget,
} from '../game/src/ai.js';
import {
  knockoutSchedule, checkpointDistance, nextCheckpoint, checkpointProgress,
  computeCut, cutLineState, surgeParams, isFinalLap,
} from '../game/src/knockout.js';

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
  assert.equal(ITEMS.length, 12);
  // Every one of the 12 actually rolls somewhere in the field.
  const rolled = new Set();
  for (let pos = 1; pos <= 16; pos++) {
    for (let i = 0; i < 3000; i++) rolled.add(rollItem(pos, rng, false, 9000));
  }
  assert.deepEqual([...rolled].sort(), ITEMS.map((i) => i.id).sort());
});

test('items: comeback table is tuned by gap as well as position', () => {
  assert.equal(comebackTier(1, 99999), 0, 'leader never gets a comeback tier');
  assert.equal(comebackTier(16, 800), 0, 'close pack gets tools, not miracles');
  assert.equal(comebackTier(16, 4000), 1);
  assert.equal(comebackTier(16, 8000), 2);
  assert.equal(comebackTier(16, 16000), 3);
  // Monotonic: the further adrift, the heavier the comeback items and the
  // lighter plain defence, at a fixed position.
  let prevAnchor = -1, prevComet = -1, prevSling = -1, prevBubble = Infinity;
  for (const gap of [0, 3000, 7000, 14000]) {
    const w = itemWeights(14, false, gap);
    assert.ok(w.anchor > prevAnchor, `anchor heavier at gap ${gap}`);
    assert.ok(w.comet > prevComet, `comet heavier at gap ${gap}`);
    assert.ok(w.slingshot > prevSling, `slingshot heavier at gap ${gap}`);
    assert.ok(w.bubble < prevBubble, `defence lighter at gap ${gap}`);
    prevAnchor = w.anchor; prevComet = w.comet; prevSling = w.slingshot; prevBubble = w.bubble;
  }
  // Gated items stay gated however big the gap: leader defence only.
  const leader = itemWeights(1, true, 99999);
  assert.equal(leader.anchor, 0);
  assert.equal(leader.comet, 0);
  assert.equal(leader.slingshot, 0);
  assert.ok(leader.bubble > 0 && leader.mine > 0);
  // Upgraded still stacks on top of the comeback tier.
  assert.ok(itemWeights(12, true, 9000).kite > itemWeights(12, false, 9000).kite);
});

test('items: slingshot scales with the gap, coins lift top speed to a cap', () => {
  assert.ok(slingshotBoost(12000).duration > slingshotBoost(2000).duration);
  assert.ok(slingshotBoost(12000).power > slingshotBoost(2000).power);
  assert.ok(slingshotBoost(0).duration >= 1);
  assert.equal(coinTopSpeedFactor(0), 1);
  assert.ok(coinTopSpeedFactor(10) > coinTopSpeedFactor(5));
  assert.equal(coinTopSpeedFactor(99), coinTopSpeedFactor(COIN_MAX));
});

test('items: anchor telegraph grows its shadow and shrinks its ring', () => {
  assert.equal(ANCHOR_DELAY, 1.2);
  const start = anchorTelegraph(0), mid = anchorTelegraph(0.5), landed = anchorTelegraph(1);
  assert.ok(start.shadowScale < mid.shadowScale && mid.shadowScale < landed.shadowScale);
  assert.ok(start.ringScale > mid.ringScale && mid.ringScale > landed.ringScale);
  assert.ok(start.dropHeight > mid.dropHeight && landed.dropHeight === 0);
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
  assert.equal(COUNTS.shortcuts, 36);
  assert.equal(COUNTS.items, ITEMS.length);
  assert.deepEqual(CUPS.map((c) => c.cc), [50, 100, 150, 200]);
  assert.equal(new Set(DRIVERS.map((d) => d.body)).size, 16);
  const cornerNames = CORNERS.flat();
  assert.equal(new Set(cornerNames).size, 96);
});

test('every circuit builds both ways with corners, item rows and three shortcut lines', () => {
  let totalCuts = 0;
  CIRCUITS.forEach((circuit, i) => {
    for (const reversed of [false, true]) {
      const track = buildTrack(circuit, i, reversed);
      assert.ok(track.N > 300, `${circuit.id} segments`);
      assert.equal(track.cornerSegs.length, 8);
      assert.equal(track.itemRows.length, 7);
      assert.ok(track.segments.some((s) => s.gantry));
      const named = track.segments.filter((s) => s.corner);
      assert.equal(named.length, 8);
      // Three lines, one of each kind, spaced around the lap, each with its
      // named sign at the mouth and cut segments flagged by kind and side.
      assert.equal(track.shortcuts.length, 3);
      assert.deepEqual(track.shortcuts.map((s) => s.kind).sort(), ['gust', 'rail', 'wake']);
      if (!reversed) totalCuts += track.shortcuts.length;
      const starts = track.shortcuts.map((s) => s.start).sort((a, b) => a - b);
      for (let k = 1; k < 3; k++) assert.ok(starts[k] - starts[k - 1] > track.N / 6, 'cuts spaced');
      for (const cut of track.shortcuts) {
        const mouth = track.segments[cut.start];
        assert.equal(mouth.cut.kind, cut.kind);
        assert.equal(mouth.cut.side, cut.side);
        const sign = mouth.sprites.find((sp) => sp.kind === 'shortcutgate');
        assert.ok(sign && sign.text.length > 3, `${cut.kind} signposted by name`);
        const flagged = track.segments.filter((s) => s.cut && s.cut.kind === cut.kind);
        assert.equal(flagged.length, cut.len);
      }
      // Backward compat: track.shortcut is the Wake Gate.
      const wake = track.shortcuts.find((s) => s.kind === 'wake');
      assert.equal(track.shortcut.start, wake.start);
      assert.equal(track.shortcut.side, wake.side);
    }
  });
  assert.equal(totalCuts, 36);
  assert.equal(SHORTCUT_KINDS.length, 3);
});

test('shortcut unlocks: each line opens its own way and no other', () => {
  const plain = { gustFor: 0, cometFor: 0, boostFor: 0, gateFor: 0 };
  assert.equal(cutOpenFor('wake', plain, false), false);
  assert.equal(cutOpenFor('wake', plain, true), true, 'banked weave opens the Wake Gate');
  assert.equal(cutOpenFor('wake', { ...plain, gustFor: 2 }, false), false, 'gust does not open the Wake Gate');
  assert.equal(cutOpenFor('gust', { ...plain, gustFor: 2 }), true);
  assert.equal(cutOpenFor('gust', { ...plain, cometFor: 2 }), true);
  assert.equal(cutOpenFor('gust', plain, true), false, 'banked weave does not open the Gust Cut');
  assert.equal(cutOpenFor('rail', { ...plain, boostFor: 1 }), true, 'any boost holds the Rail Ledge');
  assert.equal(cutOpenFor('rail', plain, true), false);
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

test('rivals take an open shortcut line and ignore a closed one', () => {
  const G = fakeRace();
  const kart = G.karts[5];
  kart.weaveDrive = 0; // keen
  const gust = G.track.shortcuts.find((s) => s.kind === 'gust');
  kart.z = ((gust.start * SEG_LEN - 3000) % G.track.trackLength + G.track.trackLength) % G.track.trackLength;
  kart.gustFor = 0; kart.cometFor = 0; kart.boostFor = 0; kart.gateFor = 0;
  assert.equal(shortcutTarget(G, kart), null, 'no unlock, no cut');
  kart.gustFor = 2;
  const line = shortcutTarget(G, kart);
  assert.ok(line && line.kind === 'gust');
  assert.equal(Math.sign(line.x), gust.side);
  assert.ok(Math.abs(line.x) > 1, 'peels off the road onto the cut');
  // Gust is saved for the Gust Cut mouth, slingshot needs a gap, coins bank.
  kart.item = 'gust'; kart.itemHeldFor = 0;
  assert.equal(tacticalItemDecision(G, kart), true, 'gust fires at the cut mouth');
  kart.z = ((gust.start * SEG_LEN - 40000) % G.track.trackLength + G.track.trackLength) % G.track.trackLength;
  assert.equal(tacticalItemDecision(G, kart), false, 'gust held on the open road');
  kart.item = 'coins'; kart.itemHeldFor = 2;
  assert.equal(tacticalItemDecision(G, kart), true);
  kart.item = 'squall'; kart.itemHeldFor = 0;
  G.karts.forEach((k) => { if (k !== kart) k.total = kart.total - 2000 - k.id * 100; });
  assert.equal(tacticalItemDecision(G, kart), true, 'squall dropped for a follower');
});

// --- knockout checkpoints + final-lap Wake Surge ------------------------------

test('knockout: checkpoints cut 16 → 12 → 8 → 4 across the race', () => {
  const schedule = knockoutSchedule(3, 16);
  assert.deepEqual(schedule.map((c) => c.survive), [12, 8, 4]);
  assert.deepEqual(schedule.map((c) => c.atLap), [1, 2, 2.5]);
  assert.deepEqual(schedule.map((c) => c.cut), [4, 4, 4]);
  // Distances run from the gantry: end of lap 1, end of lap 2, half of lap 3.
  assert.equal(checkpointDistance(schedule[0], 1200, 90000), 1200 + 90000);
  assert.equal(checkpointDistance(schedule[2], 1200, 90000), 1200 + 225000);
  assert.equal(nextCheckpoint(schedule, 0).survive, 12);
  assert.equal(nextCheckpoint(schedule, 3), null, 'final four set: no more cuts');
  // Progress fills as the leader runs toward the next checkpoint.
  assert.equal(checkpointProgress(schedule, 0, 1200, 1200, 90000), 0);
  assert.equal(checkpointProgress(schedule, 0, 1200 + 45000, 1200, 90000), 0.5);
  assert.equal(checkpointProgress(schedule, 0, 1200 + 999999, 1200, 90000), 1);
  assert.equal(checkpointProgress(schedule, 3, 0, 1200, 90000), 1);
});

test('knockout: the cut splits by live ranking, order kept below the line', () => {
  const alive = Array.from({ length: 12 }, (_, i) => ({ id: i }));
  const { survivors, eliminated } = computeCut(alive, 8);
  assert.deepEqual(survivors.map((k) => k.id), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(eliminated.map((k) => k.id), [8, 9, 10, 11],
    'best of the cut is first below the line');
  assert.equal(cutLineState(7, 8), 'safe');
  assert.equal(cutLineState(8, 8), 'edge', 'last kart through is on the line');
  assert.equal(cutLineState(9, 8), 'danger');
});

test('knockout: eliminated karts rank below survivors, later cut first', () => {
  const karts = [
    { id: 0, total: 300000, finished: true, finishTime: 118 },
    { id: 1, total: 290000, finished: false, finishTime: 0 },
    // Cut halfway through the final lap, best of that cut: 5th.
    { id: 2, total: 280000, finished: false, finishTime: 0, eliminated: true, koRound: 3, koPlace: 5 },
    { id: 3, total: 270000, finished: false, finishTime: 0, eliminated: true, koRound: 3, koPlace: 6 },
    // Cut after lap 1 but with more distance covered coasting: still below.
    { id: 4, total: 295000, finished: false, finishTime: 0, eliminated: true, koRound: 1, koPlace: 13 },
  ];
  assert.deepEqual(rankKarts(karts).map((k) => k.id), [0, 1, 2, 3, 4]);
});

test('wake surge: final lap banks at ×2 with a wider ribbon, gates open', () => {
  assert.deepEqual(surgeParams(false),
    { active: false, weaveNeeded: 3, ribbonHalf: 0.5, gatesOpen: false });
  const surge = surgeParams(true);
  assert.equal(surge.weaveNeeded, 2);
  assert.ok(surge.ribbonHalf > surgeParams(false).ribbonHalf);
  assert.equal(surge.gatesOpen, true);
  assert.equal(isFinalLap(3, 3), true);
  assert.equal(isFinalLap(2, 3), false);
  // The tracker itself honours the surge: two crossings bank, and an offset
  // that would leave an ordinary ribbon still counts inside a surging one.
  const w = new WeaveTracker();
  w.needed = surge.weaveNeeded;
  w.halfWidth = surge.ribbonHalf;
  assert.equal(w.update(0.65, 1, 0.016), null);   // establish side, wide but in
  assert.equal(w.update(-0.65, 1, 0.016), 'cross');
  assert.equal(w.update(0.65, 1, 0.016), 'bank', 'second crossing banks in the surge');
  assert.equal(w.banked, 1);
  // Every shortcut gate stands open in the surge, unlock or not.
  const plain = { gustFor: 0, cometFor: 0, boostFor: 0, gateFor: 0 };
  for (const kind of ['gust', 'wake', 'rail']) {
    assert.equal(cutOpenFor(kind, plain, false, true), true, `${kind} open in surge`);
    assert.equal(cutOpenFor(kind, plain, false, false), false, `${kind} shut without unlock`);
  }
});
