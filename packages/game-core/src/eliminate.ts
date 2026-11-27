import type { TierRank } from './branding.ts';
import type { EliminationReason, RoundOutcome, Submission } from './types.ts';

export const VOID_ROUND_CAP = 3;

/**
 * Apply the elimination rules, in order:
 * 1. invalid or missing answer → eliminated
 * 2. most common valid tier → eliminated (only when 2+ valid answers)
 * 3. void-round guard: if everyone would go, nobody goes
 * Ghost submissions never count.
 */
export function resolveRound(alive: readonly string[], submissions: Record<string, Submission>): RoundOutcome {
  const reason: Record<string, EliminationReason> = {};
  const valid: { id: string; tier: TierRank }[] = [];

  for (const id of alive) {
    const s = submissions[id];
    if (!s || s.ghost) {
      reason[id] = 'missing';
    } else if (s.tier === null || s.matchedAnswerId === null) {
      reason[id] = 'invalid';
    } else {
      valid.push({ id, tier: s.tier });
    }
  }

  if (valid.length >= 2) {
    const mostCommon = Math.min(...valid.map((v) => v.tier));
    for (const v of valid) if (v.tier === mostCommon) reason[v.id] = 'most_common';
  }

  const eliminated = alive.filter((id) => reason[id] !== undefined);
  if (alive.length > 0 && eliminated.length === alive.length) {
    return { eliminated: [], reason, void: true };
  }
  return { eliminated, reason, void: false };
}
