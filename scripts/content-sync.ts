/**
 * Upsert content/packs/*.json into D1.
 *   npm run content:sync              # local D1 (shared with `npm run dev`)
 *   npm run content:sync -- --remote  # production D1
 */
import { validateAll } from './validate-content.ts';
import { listPackIds, readPack } from './lib/packs.ts';
import { applyMigrations, executeSqlFile } from './lib/d1.ts';
import { syncSql } from './lib/syncSql.ts';

const remote = process.argv.includes('--remote');
const { issues } = validateAll();
if (issues.length) {
  for (const i of issues) console.error(`✗ ${i.where}: ${i.message}`);
  console.error('Refusing to sync invalid content.');
  process.exit(1);
}
const packs = listPackIds().map((id) => readPack(id)!);
if (!process.argv.includes('--skip-migrations')) applyMigrations({ remote });
executeSqlFile(syncSql(packs), { remote });
console.log(`✓ synced ${packs.length} pack(s) to ${remote ? 'remote' : 'local'} D1.`);
