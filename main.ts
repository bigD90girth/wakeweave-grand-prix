// WAKEWEAVE GRAND PRIX — hand-in program.
//
// The game itself is the static site under game/ (index.html plus ES modules,
// no build step, no network). This file is only the courier: it copies game/
// and screenshots/ into the output directory and writes dossier.json there
// with the vendored make.fun library, so the judge reads exactly the bytes
// this run produced. Locally, MAKEFUN_OUTPUT_DIR stands in for /output:
//
//   MAKEFUN_OUTPUT_DIR=/tmp/kart-out node main.ts
//
// Why preflight before copying? buildDossier refuses on the first problem it
// meets, which makes fixing a bundle a one-error-at-a-time loop. Checking the
// cheap, common failures up front (missing page, too many screenshots, an
// oversized or non-image screenshot) reports all of them in one pass, in
// plain language, before anything is copied. The dossier itself is still
// built solely by buildDossier — preflight never writes or shapes it, so the
// scorer's byte-for-byte comparison is unaffected.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

// The scorer's caps for this bounty. Only text_max_bytes shapes the dossier
// bytes; the rest exist so this program fails locally on exactly the entries
// the scorer would refuse, instead of handing in a bundle that dies there.
// game_max_files is 993 rather than 1000 because /output itself is capped at
// 1000 entries and screenshots/, its files, and dossier.json share that budget.
const CAPS: DossierCaps = {
  text_max_bytes: 163_840,
  screenshots: { max: 4, max_bytes: 262_144 },
  game_max_files: 993,
  game_max_bytes: 50_331_648,
  game_path_max_bytes: 1_000,
};

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

interface Problem {
  where: string;
  detail: string;
}

/** Screenshot files that count: plain files whose names don't start with '.'. */
function screenshotNames(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();
}

/** True when the file opens with the PNG or JPEG magic bytes. */
function looksLikeImage(path: string): boolean {
  const head = readFileSync(path).subarray(0, 8);
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const isPng = png.every((byte, i) => head[i] === byte);
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  return isPng || isJpeg;
}

/**
 * Every cheap-to-check reason this bundle would be refused, gathered in one
 * pass. Deliberately narrower than buildDossier's own checks: anything subtle
 * (tree caps, path lengths, dossier size) is left to the library, whose error
 * is reported verbatim below.
 */
function preflight(): Problem[] {
  const problems: Problem[] = [];
  const gameDir = join(repoRoot, 'game');
  const shotsDir = join(repoRoot, 'screenshots');

  if (!existsSync(gameDir) || !statSync(gameDir).isDirectory()) {
    problems.push({ where: 'game/', detail: 'missing — the playable static site lives here' });
  } else if (!existsSync(join(gameDir, 'index.html'))) {
    problems.push({ where: 'game/index.html', detail: 'missing — the page a browser opens first' });
  }

  const shots = screenshotNames(shotsDir);
  const maxShots = CAPS.screenshots?.max ?? 4;
  const maxShotBytes = CAPS.screenshots?.max_bytes ?? 262_144;
  if (shots.length === 0) {
    problems.push({ where: 'screenshots/', detail: 'holds no image — the first by name is the cover' });
  }
  if (shots.length > maxShots) {
    problems.push({
      where: 'screenshots/',
      detail: `holds ${shots.length} images, over the ${maxShots} allowed: ${shots.join(', ')}`,
    });
  }
  for (const name of shots) {
    const path = join(shotsDir, name);
    const bytes = statSync(path).size;
    if (bytes > maxShotBytes) {
      problems.push({ where: `screenshots/${name}`, detail: `${bytes} bytes, over the ${maxShotBytes} allowed` });
    }
    if (!looksLikeImage(path)) {
      problems.push({ where: `screenshots/${name}`, detail: 'neither PNG nor JPEG by its opening bytes' });
    }
  }
  return problems;
}

/** Copy one bundle directory across, creating the destination first. */
function stage(name: 'game' | 'screenshots'): void {
  const from = join(repoRoot, name);
  const to = join(outputDir, name);
  mkdirSync(to, { recursive: true });
  if (existsSync(from)) cpSync(from, to, { recursive: true });
}

function main(): number {
  const problems = preflight();
  if (problems.length > 0) {
    console.error(`main.ts: bundle not handed in, ${problems.length} problem(s) to fix first:`);
    for (const problem of problems) console.error(`  ${problem.where}: ${problem.detail}`);
    return 1;
  }

  mkdirSync(outputDir, { recursive: true });
  stage('game');
  stage('screenshots');

  let dossier: Uint8Array;
  try {
    dossier = buildDossier(outputDir, CAPS);
  } catch (err) {
    if (err instanceof DossierError) {
      // The library refused something preflight doesn't check (a tree cap, a
      // long path, an oversized page). Its message names the exact cap, so
      // surface it as-is rather than paraphrasing it into something vaguer.
      console.error(`main.ts: no dossier.json written: ${err.message}`);
      return 1;
    }
    throw err;
  }

  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  const shots = screenshotNames(join(outputDir, 'screenshots'));
  console.log(
    `main.ts: handed in game/ + ${shots.length} screenshot(s) (${shots.join(', ')}) ` +
      `and dossier.json (${dossier.length} bytes) to ${outputDir}`,
  );
  return 0;
}

process.exitCode = main();
