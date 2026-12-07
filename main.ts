// Bola Kilat submission entrypoint (Node 22, standard library only).
// Copies the static browser game and rendered screenshots to the target output
// directory and emits a deterministic dossier.json via the vendored helper.

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DossierError,
  type DossierCaps,
} from './vendor/makefun-game.ts';

const REPO_ROOT = fileURLToPath(new URL('.', import.meta.url));
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const SUBMISSION_CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyDirectoryTree(sourceDir: string, targetDir: string): void {
  mkdirSync(targetDir, { recursive: true });
  if (!existsSync(sourceDir)) {
    return;
  }
  cpSync(sourceDir, targetDir, { recursive: true });
}

function summarizeDirectory(dirPath: string): { entries: number; totalBytes: number } {
  if (!existsSync(dirPath)) {
    return { entries: 0, totalBytes: 0 };
  }
  let entries = 0;
  let totalBytes = 0;
  const pending: string[] = [dirPath];
  while (pending.length > 0) {
    const current = pending.pop()!;
    const children = readdirSync(current, { withFileTypes: true });
    for (const child of children) {
      const fullPath = join(current, child.name);
      const stats = lstatSync(fullPath);
      entries += 1;
      if (stats.isDirectory()) {
        pending.push(fullPath);
      } else if (stats.isFile()) {
        totalBytes += stats.size;
      }
    }
  }
  return { entries, totalBytes };
}

function runSubmissionPackager(): void {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  copyDirectoryTree(join(REPO_ROOT, 'game'), join(OUTPUT_DIR, 'game'));
  copyDirectoryTree(join(REPO_ROOT, 'screenshots'), join(OUTPUT_DIR, 'screenshots'));

  try {
    const dossierBytes = buildDossier(OUTPUT_DIR, SUBMISSION_CAPS);
    writeFileSync(join(OUTPUT_DIR, 'dossier.json'), dossierBytes);
  } catch (error) {
    if (error instanceof DossierError) {
      const gameSummary = summarizeDirectory(join(OUTPUT_DIR, 'game'));
      const shotSummary = summarizeDirectory(join(OUTPUT_DIR, 'screenshots'));
      console.error(`Bola Kilat packaging failed: ${error.message}`);
      if (error.limit !== null) {
        console.error(`Exceeded cap: ${error.limit}`);
      }
      console.error(
        `Measured game/: ${gameSummary.entries} entries, ${gameSummary.totalBytes} bytes; ` +
        `screenshots/: ${shotSummary.entries} entries, ${shotSummary.totalBytes} bytes`,
      );
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}

runSubmissionPackager();
