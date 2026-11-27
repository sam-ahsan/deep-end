import {
  isTierRank,
  type Answer,
  type LoadedPrompt,
  type MatchSummary,
  type PackSummary,
} from '@deep-end/game-core';

/** Enabled packs that have at least one enabled prompt. */
export async function listPacks(db: D1Database): Promise<PackSummary[]> {
  const { results } = await db
    .prepare(
      `SELECT k.id, k.name, COUNT(p.id) AS promptCount
       FROM packs k JOIN prompts p ON p.pack_id = k.id AND p.enabled = 1
       WHERE k.enabled = 1 GROUP BY k.id, k.name ORDER BY k.name`,
    )
    .all<{ id: string; name: string; promptCount: number }>();
  return results.map((r) => ({ id: r.id, name: r.name, promptCount: Number(r.promptCount) }));
}

interface AnswerRow {
  id: string;
  label: string;
  aliases: string;
  tier: number;
}

function parseAliases(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function loadPromptById(db: D1Database, promptId: string): Promise<LoadedPrompt | null> {
  const meta = await db
    .prepare(`SELECT p.id, p.text, p.pack_id, k.version FROM prompts p JOIN packs k ON k.id = p.pack_id WHERE p.id = ?`)
    .bind(promptId)
    .first<{ id: string; text: string; pack_id: string; version: number }>();
  if (!meta) return null;
  const { results } = await db
    .prepare(`SELECT id, label, aliases, tier FROM answers WHERE prompt_id = ? AND deleted = 0`)
    .bind(promptId)
    .all<AnswerRow>();
  const answers: Answer[] = results
    .filter((r) => isTierRank(r.tier))
    .map((r) => ({ id: r.id, label: r.label, aliases: parseAliases(r.aliases), tier: r.tier as Answer['tier'] }));
  return { promptId: meta.id, packId: meta.pack_id, packVersion: Number(meta.version), text: meta.text, answers };
}

/** Pick a random unused, enabled prompt from the given packs. null = none left. */
export async function pickPromptId(db: D1Database, packIds: string[], excludeIds: string[]): Promise<string | null> {
  if (packIds.length === 0) return null;
  const placeholders = packIds.map(() => '?').join(', ');
  // Fetch ids only (cheap: ~150 rows) and filter in JS, which avoids D1's bound-parameter limit.
  const { results } = await db
    .prepare(
      `SELECT p.id FROM prompts p JOIN packs k ON k.id = p.pack_id
       WHERE p.enabled = 1 AND k.enabled = 1 AND p.pack_id IN (${placeholders})`,
    )
    .bind(...packIds)
    .all<{ id: string }>();
  const used = new Set(excludeIds);
  const candidates = results.map((r) => r.id).filter((id) => !used.has(id));
  if (candidates.length === 0) return null;
  return candidates[Math.floor(Math.random() * candidates.length)]!;
}

export async function insertDispute(
  db: D1Database,
  d: { promptId: string; rawAnswer: string; normalized: string; note: string | null; roomCode: string },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO disputes (prompt_id, raw_answer, normalized, note, room_code, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(d.promptId, d.rawAnswer, d.normalized, d.note, d.roomCode, Date.now())
    .run();
}

export async function recordMatch(db: D1Database, m: MatchSummary): Promise<void> {
  await db
    .prepare(
      `INSERT OR REPLACE INTO matches (id, room_code, started_at, ended_at, player_count, bot_count, rounds, void_rounds)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(m.id, m.roomCode, m.startedAt, m.endedAt, m.playerCount, m.botCount, m.rounds, m.voidRounds)
    .run();
}

/**
 * DECISION: the doc's "count dedupe cron". Folds duplicate open disputes (same prompt + normalized
 * answer) into the oldest row, summing `count` and joining notes, so the admin list stays short.
 */
export async function dedupeDisputes(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare(
      `UPDATE disputes SET
         count = (SELECT SUM(d2.count) FROM disputes d2
                  WHERE d2.status = 'open' AND d2.prompt_id = disputes.prompt_id AND d2.normalized = disputes.normalized),
         note = (SELECT group_concat(d3.note, ' | ') FROM disputes d3
                 WHERE d3.status = 'open' AND d3.prompt_id = disputes.prompt_id AND d3.normalized = disputes.normalized AND d3.note IS NOT NULL)
       WHERE status = 'open' AND id IN (SELECT MIN(id) FROM disputes WHERE status = 'open' GROUP BY prompt_id, normalized)`,
    ),
    db.prepare(
      `DELETE FROM disputes WHERE status = 'open'
       AND id NOT IN (SELECT MIN(id) FROM disputes WHERE status = 'open' GROUP BY prompt_id, normalized)`,
    ),
  ]);
}
