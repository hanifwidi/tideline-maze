// TIDELINE hand-in program. Copies the static game and its screenshots into
// the output directory, then asks the kit library to describe them as a
// dossier. Deterministic: sorted traversal, no timestamps, no randomness.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

function copyTreeSorted(sourceDir: string, targetDir: string): number {
  mkdirSync(targetDir, { recursive: true });
  let copied = 0;
  const entries = readdirSync(sourceDir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const from = join(sourceDir, entry.name);
    const to = join(targetDir, entry.name);
    if (entry.isDirectory()) {
      copied += copyTreeSorted(from, to);
    } else if (entry.isFile()) {
      copyFileSync(from, to);
      copied++;
    } else {
      throw new Error('refusing to hand in a non-regular entry: ' + from);
    }
  }
  return copied;
}

function requireDirectory(path: string, label: string): void {
  if (!existsSync(path) || !statSync(path).isDirectory()) {
    throw new Error('missing ' + label + ' directory at ' + path);
  }
}

function main(): void {
  const gameDir = join(repoRoot, 'game');
  const shotsDir = join(repoRoot, 'screenshots');
  requireDirectory(gameDir, 'game');
  requireDirectory(shotsDir, 'screenshots');
  mkdirSync(outputDir, { recursive: true });
  // Clear any earlier hand-in first: buildDossier describes whatever sits in
  // the output directory, so a stale file from a previous local run would
  // silently join this entry. The grader starts empty; local runs must too.
  for (const stale of ['game', 'screenshots', 'dossier.json']) {
    rmSync(join(outputDir, stale), { recursive: true, force: true });
  }

  const gameFiles = copyTreeSorted(gameDir, join(outputDir, 'game'));
  const shotFiles = copyTreeSorted(shotsDir, join(outputDir, 'screenshots'));

  const dossier = buildDossier(outputDir, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
  });
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log('tideline hand-in: ' + gameFiles + ' game files, ' + shotFiles +
    ' screenshots, dossier ' + dossier.length + ' bytes');
}

main();
