import { tierByRank, isTierRank, type Pack } from '@deep-end/game-core';

export interface AdminAnswerRow {
  pack_id: string;
  prompt_id: string;
  id: string;
  label: string;
  aliases: string; // JSON array
  tier: number;
}

/**
 * Merge admin-accepted answers (source = 'admin' in D1) into a pack. Returns the new pack and
 * what changed; the version is bumped only when something actually changed, so pulls are idempotent.
 */
export function mergeAdminAnswers(pack: Pack, rows: AdminAnswerRow[]): { pack: Pack; changes: string[] } {
  const next: Pack = structuredClone(pack);
  const changes: string[] = [];
  for (const row of rows.filter((r) => r.pack_id === pack.id)) {
    const prompt = next.prompts.find((p) => p.id === row.prompt_id);
    if (!prompt) {
      changes.push(`skipped ${row.prompt_id}/${row.id}: prompt no longer in pack`);
      continue;
    }
    if (!isTierRank(row.tier)) continue;
    const aliases = (JSON.parse(row.aliases) as string[]).slice().sort();
    const answer = { id: row.id, label: row.label, aliases, tier: tierByRank(row.tier).key };
    const existing = prompt.answers.find((a) => a.id === row.id);
    if (!existing) {
      prompt.answers.push(answer);
      changes.push(`+ ${prompt.id}: ${row.label} (${tierByRank(row.tier).label})`);
    } else {
      const before = JSON.stringify({ ...existing, aliases: existing.aliases.slice().sort() });
      if (before !== JSON.stringify(answer)) {
        const added = aliases.filter((x) => !existing.aliases.includes(x));
        Object.assign(existing, answer);
        changes.push(`~ ${prompt.id}: ${row.label}${added.length ? ` (+alias ${added.join(', ')})` : ''}`);
      }
    }
  }
  const real = changes.filter((c) => !c.startsWith('skipped'));
  if (real.length) next.version = pack.version + 1;
  return { pack: next, changes };
}
