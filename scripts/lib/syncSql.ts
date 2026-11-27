import { tierByKey, type Pack } from '@deep-end/game-core';
export function sqlString(v: string | null): string {
  return v === null ? 'NULL' : `'${v.replace(/'/g, "''")}'`;
}
const q = sqlString;

/**
 * Upsert SQL for content:sync. Packs, prompts and answers are upserted by id with tiers from the
 * pack JSON. Answers removed from a pack are soft-deleted (deleted = 1), never dropped. Answers an
 * admin accepted from a dispute (source = 'admin') are left alone until content:pull exports them.
 */
export function syncSql(packs: Pack[], now = Date.now()): string {
  const out: string[] = [];
  for (const pack of packs) {
    out.push(
      `INSERT INTO packs (id, name, version, enabled) VALUES (${q(pack.id)}, ${q(pack.name)}, ${pack.version}, 1) ` +
        `ON CONFLICT(id) DO UPDATE SET name = excluded.name, version = excluded.version;`,
    );
    for (const p of pack.prompts) {
      out.push(
        `INSERT INTO prompts (id, pack_id, text, enabled) VALUES (${q(p.id)}, ${q(pack.id)}, ${q(p.text)}, 1) ` +
          `ON CONFLICT(id) DO UPDATE SET pack_id = excluded.pack_id, text = excluded.text;`,
      );
      // Chunk answer inserts to keep each statement well under D1's statement size limit.
      for (let i = 0; i < p.answers.length; i += 50) {
        const rows = p.answers
          .slice(i, i + 50)
          .map((a) => `(${q(p.id)}, ${q(a.id)}, ${q(a.label)}, ${q(JSON.stringify(a.aliases))}, ${tierByKey(a.tier).rank}, 0, 'pack', ${now})`);
        out.push(
          `INSERT INTO answers (prompt_id, id, label, aliases, tier, deleted, source, updated_at) VALUES ${rows.join(', ')} ` +
            `ON CONFLICT(prompt_id, id) DO UPDATE SET label = excluded.label, aliases = excluded.aliases, tier = excluded.tier, deleted = 0, source = 'pack', updated_at = excluded.updated_at;`,
        );
      }
      const ids = p.answers.map((a) => q(a.id)).join(', ');
      out.push(`UPDATE answers SET deleted = 1, updated_at = ${now} WHERE prompt_id = ${q(p.id)} AND source = 'pack' AND deleted = 0 AND id NOT IN (${ids});`);
    }
    const promptIds = pack.prompts.map((p) => q(p.id)).join(', ');
    out.push(`UPDATE prompts SET enabled = 0 WHERE pack_id = ${q(pack.id)} AND id NOT IN (${promptIds || "''"});`);
  }
  return out.join('\n') + '\n';
}
