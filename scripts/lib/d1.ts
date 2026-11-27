import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, WRANGLER_CONFIG } from './paths.ts';

/** Local D1 state is shared with `npm run dev` (vite plugin persistState points here too). */
export const PERSIST_DIR = path.join(ROOT, '.wrangler/state');
export const DB_NAME = 'deep-end-db';

export { sqlString } from './syncSql.ts';

export interface D1Options {
  remote: boolean;
}

function baseArgs(opts: D1Options) {
  return ['wrangler', 'd1', 'execute', DB_NAME, '--config', WRANGLER_CONFIG, ...(opts.remote ? ['--remote'] : ['--local', '--persist-to', PERSIST_DIR])];
}

export function executeSqlFile(sql: string, opts: D1Options) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'deep-end-sql-'));
  const file = path.join(dir, 'sync.sql');
  writeFileSync(file, sql);
  const r = spawnSync('npx', [...baseArgs(opts), '--file', file, '--yes'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`wrangler d1 execute failed:\n${r.stderr || r.stdout}`);
}

export function querySql<T = Record<string, unknown>>(sql: string, opts: D1Options): T[] {
  const r = spawnSync('npx', [...baseArgs(opts), '--command', sql, '--json'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`wrangler d1 execute failed: ${r.stderr || r.stdout}`);
  const parsed = JSON.parse(r.stdout) as { results: T[] }[];
  return parsed.flatMap((x) => x.results);
}

export function applyMigrations(opts: D1Options) {
  const r = spawnSync(
    'npx',
    ['wrangler', 'd1', 'migrations', 'apply', DB_NAME, '--config', WRANGLER_CONFIG, ...(opts.remote ? ['--remote'] : ['--local', '--persist-to', PERSIST_DIR])],
    { cwd: ROOT, encoding: 'utf8', env: { ...process.env, CI: '1' } },
  );
  if (r.status !== 0) throw new Error(`migrations failed:\n${r.stderr || r.stdout}`);
}
