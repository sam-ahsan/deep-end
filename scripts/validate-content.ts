/** Content CI: validates every pack in content/packs (doc rules) plus cross-pack prompt-id uniqueness. */
import { readFileSync } from 'node:fs';
import { PackSchema, validatePack, type ContentIssue } from '@deep-end/game-core';
import { listPackIds, packPath } from './lib/packs.ts';

export function validateAll(): { issues: ContentIssue[]; packs: number; prompts: number } {
  const issues: ContentIssue[] = [];
  const seenPrompts = new Map<string, string>();
  let prompts = 0;
  const ids = listPackIds();
  for (const id of ids) {
    const parsed = PackSchema.safeParse(JSON.parse(readFileSync(packPath(id), 'utf8')));
    if (!parsed.success) {
      issues.push({ where: id, message: `schema: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}` });
      continue;
    }
    const pack = parsed.data;
    if (pack.id !== id) issues.push({ where: id, message: `file name and pack id "${pack.id}" differ` });
    for (const p of pack.prompts) {
      const other = seenPrompts.get(p.id);
      if (other && other !== id) issues.push({ where: `${id}/${p.id}`, message: `prompt id also used in pack "${other}"` });
      seenPrompts.set(p.id, id);
    }
    prompts += pack.prompts.length;
    issues.push(...validatePack(pack));
  }
  return { issues, packs: ids.length, prompts };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { issues, packs, prompts } = validateAll();
  if (issues.length) {
    for (const i of issues) console.error(`✗ ${i.where}: ${i.message}`);
    console.error(`\n${issues.length} issue(s) across ${packs} pack(s).`);
    process.exit(1);
  }
  console.log(`✓ ${packs} pack(s), ${prompts} prompt(s) valid.`);
}
