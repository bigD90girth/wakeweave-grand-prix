// knockout.js — the two transformations that close a race out.
//
// Knockout checkpoints: the back of the field is cut three times, by live
// ranking at the moment the leader reaches the checkpoint distance — end of
// lap 1 keeps 12, end of lap 2 keeps 8, halfway through the final lap keeps
// 4, and those four race to the finish. No timer, no luck: where you are
// when the leader crosses is where you stand.
//
// Final-lap Wake Surge: on the last lap the wakes themselves surge — the
// ribbon tolerance widens, WEAVE ×2 banks instead of ×3, and every shortcut
// gate stands open for the whole lap. The race gets faster exactly when the
// field gets smallest.
//
// Pure logic only, no DOM: main.js runs it, hud.js reads it, tests pin it.

// Checkpoint schedule for a race of `laps` laps with `fieldSize` karts.
// atLap is measured in lap units from the gantry: 1 = end of lap 1,
// 2.5 = halfway through lap 3. survive is how many karts race on.
export function knockoutSchedule(laps = 3, fieldSize = 16) {
  const cuts = [
    { atLap: 1, survive: 12 },
    { atLap: 2, survive: 8 },
    { atLap: laps - 0.5, survive: 4 },
  ];
  // A shorter race still cuts, just without checkpoints past its finish.
  const usable = cuts.filter((c) => c.atLap < laps && c.survive < fieldSize);
  let alive = fieldSize;
  return usable.map((c, i) => {
    const checkpoint = { index: i, atLap: c.atLap, survive: c.survive, cut: alive - c.survive };
    alive = c.survive;
    return checkpoint;
  });
}

// Where a checkpoint sits in race distance: gantry + atLap track lengths.
export function checkpointDistance(checkpoint, startZ, trackLength) {
  return startZ + checkpoint.atLap * trackLength;
}

// The next checkpoint still to come, or null once the final four are set.
export function nextCheckpoint(schedule, done) {
  return schedule[done] || null;
}

// How far the leader has travelled toward the next checkpoint, 0..1, so the
// HUD strip can fill as the cut approaches.
export function checkpointProgress(schedule, done, leaderTotal, startZ, trackLength) {
  const next = nextCheckpoint(schedule, done);
  if (!next) return 1;
  const from = done === 0
    ? startZ
    : checkpointDistance(schedule[done - 1], startZ, trackLength);
  const to = checkpointDistance(next, startZ, trackLength);
  if (to <= from) return 1;
  return Math.max(0, Math.min(1, (leaderTotal - from) / (to - from)));
}

// Split a ranked field (best first, still-racing karts only) at the cut line.
// The eliminated keep their ranking order: first name out of the survivors
// is the best of the cut, and takes the first place below the line.
export function computeCut(rankedAlive, survive) {
  return {
    survivors: rankedAlive.slice(0, survive),
    eliminated: rankedAlive.slice(survive),
  };
}

// Where a position stands against the next cut line: safely above it,
// exactly on it (last kart through), or below it and going home.
export function cutLineState(position, survive) {
  if (position < survive) return 'safe';
  if (position === survive) return 'edge';
  return 'danger';
}

// Final-lap Wake Surge parameters. Off the final lap these are the ordinary
// weave rules; on it, two crossings bank and the ribbon forgives more.
export function surgeParams(isFinalLap) {
  return isFinalLap
    ? { active: true, weaveNeeded: 2, ribbonHalf: 0.72, gatesOpen: true }
    : { active: false, weaveNeeded: 3, ribbonHalf: 0.5, gatesOpen: false };
}

export function isFinalLap(lap, laps) {
  return lap >= laps;
}
