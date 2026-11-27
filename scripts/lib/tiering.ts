import type { PackAnswer, PackPrompt, TierKey } from '@deep-end/game-core';
import type { DraftPrompt } from './draft.ts';

/** DECISION: the doc's default cutoffs — top 10% Shallows, next 30% Reef, next 35% Twilight, last 25% Abyss. */
export const CUTOFFS = { shallows: 0.1, reef: 0.4, twilight: 0.75 } as const;

export interface ScoredAnswer {
  id: string;
  label: string;
  aliases: string[];
  score: number;
}

export interface TieringResult {
  prompt: PackPrompt;
  scores: Record<string, number>;
  problems: string[];
}

/** Sort by familiarity (most familiar first) and split by percentile. */
export function percentileTiers(scored: ScoredAnswer[]): { sorted: ScoredAnswer[]; tiers: Map<string, TierKey> } {
  const sorted = [...scored].sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  const n = sorted.length;
  const b1 = Math.max(1, Math.round(CUTOFFS.shallows * n));
  const b2 = Math.round(CUTOFFS.reef * n);
  const b3 = Math.round(CUTOFFS.twilight * n);
  const tiers = new Map<string, TierKey>();
  sorted.forEach((a, i) => {
    tiers.set(a.id, i < b1 ? 'shallows' : i < b2 ? 'reef' : i < b3 ? 'twilight' : 'abyss');
  });
  return { sorted, tiers };
}

/** Pure: percentile tiers, then the Red Herring and Pearl overrides from the draft. */
export function tierPrompt(draft: DraftPrompt, scored: ScoredAnswer[]): TieringResult {
  const problems: string[] = [];
  const { sorted, tiers } = percentileTiers(scored);

  for (const id of draft.redHerrings) {
    if (!tiers.has(id)) problems.push(`red herring "${id}" is not an answer`);
    else tiers.set(id, 'red_herring');
  }
  const pearlTier = tiers.get(draft.pearl.id);
  if (!pearlTier) problems.push(`pearl "${draft.pearl.id}" is not an answer`);
  else if (pearlTier !== 'abyss' && pearlTier !== 'twilight') {
    problems.push(`pearl "${draft.pearl.id}" landed in ${pearlTier}; it must come from Twilight or Abyss`);
  } else tiers.set(draft.pearl.id, 'pearl');

  const answers: PackAnswer[] = draft.answers.map((a) => ({
    id: a.id,
    label: a.label,
    aliases: a.aliases,
    tier: tiers.get(a.id)!,
  }));
  return {
    prompt: { id: draft.id, text: draft.text, rarityMethod: draft.rarityMethod, answers, pearlReason: draft.pearl.reason },
    scores: Object.fromEntries(sorted.map((a) => [a.id, a.score])),
    problems,
  };
}
