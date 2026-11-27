/**
 * Export answers accepted in /admin/disputes back into content/packs/*.json, so the pack files stay
 * the source of truth. Run content:sync afterwards to mark them as pack-owned in D1.
 *   npm run content:pull              # from local D1
 *   npm run content:pull -- --remote  # from production D1
 */
import { validatePack } from '@deep-end/game-core';
import { querySql } from './lib/d1.ts';
import { listPackIds, readPack, writePack } from './lib/packs.ts';
import { mergeAdminAnswers, type AdminAnswerRow } from './lib/pull.ts';

const remote = process.argv.includes('--remote');
const rows = querySql<AdminAnswerRow>(
  `SELECT p.pack_id, a.prompt_id, a.id, a.label, a.aliases, a.tier FROM answers a JOIN prompts p ON p.id = a.prompt_id ` +
    `WHERE a.source = 'admin' AND a.deleted = 0 ORDER BY a.prompt_id, a.id`,
  { remote },
);
if (rows.length === 0) {
  console.log('Nothing to pull: no admin-accepted answers.');
  process.exit(0);
}

let touched = 0;
for (const id of listPackIds()) {
  const pack = readPack(id)!;
  const { pack: next, changes } = mergeAdminAnswers(pack, rows);
  for (const c of changes) console.log(`  ${id}: ${c}`);
  if (next.version === pack.version) continue;
  const issues = validatePack(next);
  for (const i of issues) console.warn(`  ⚠ ${i.where}: ${i.message}`);
  writePack(next);
  touched++;
  console.log(`✓ ${id} → v${next.version}`);
}
console.log(touched ? `Updated ${touched} pack(s). Review the diff, then run npm run content:sync.` : 'Packs already up to date.');
