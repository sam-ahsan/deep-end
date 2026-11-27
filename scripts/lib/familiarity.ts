import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const PY = path.resolve(here, '../.venv/bin/python');
const SCRIPT = path.resolve(here, '../familiarity.py');

/** Zipf frequencies from wordfreq (via scripts/familiarity.py), same order as the input. */
export function zipfScores(items: string[]): number[] {
  if (items.length === 0) return [];
  if (!existsSync(PY)) {
    throw new Error('wordfreq venv missing. Run `npm run familiarity:setup` first.');
  }
  // -I: isolated mode, so nothing from the cwd is imported by accident.
  const r = spawnSync(PY, ['-I', SCRIPT], { input: JSON.stringify(items), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`familiarity.py failed: ${r.stderr}`);
  return JSON.parse(r.stdout) as number[];
}
