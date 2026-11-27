import { BOT_NAMES, BOT_PREFIX, type TierRank } from './branding.ts';
import type { Answer, BotDifficulty, BotPlan } from './types.ts';
import { pick, type Rng } from './rng.ts';

/** Tier weights per difficulty, straight from the design doc. */
export const BOT_TIER_WEIGHTS: Record<BotDifficulty, Partial<Record<TierRank, number>>> = {
  // "25% Too Clever or Schooler" is split evenly between the two.
  easy: { 1: 0.6, 2: 0.125, 3: 0.125, 4: 0.15 },
  normal: { 1: 0.25, 2: 0.25, 3: 0.25, 4: 0.25 },
  hard: { 4: 0.45, 5: 0.5, 6: 0.05 },
};

export const BOT_MISS_CHANCE: Record<BotDifficulty, number> = { easy: 0.05, normal: 0.02, hard: 0 };

export const BOT_MIN_DELAY_MS = 3000;

function rollTier(weights: Partial<Record<TierRank, number>>, rng: Rng): TierRank {
  const entries = Object.entries(weights) as [string, number][];
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [k, w] of entries) {
    r -= w;
    if (r < 0) return Number(k) as TierRank;
  }
  return Number(entries[entries.length - 1]![0]) as TierRank;
}

/** Nearest non-empty tier; on equal distance prefer the more common tier. */
export function nearestNonEmptyTier(
  byTier: ReadonlyMap<TierRank, readonly Answer[]>,
  wanted: TierRank,
): TierRank | null {
  for (let d = 0; d <= 5; d++) {
    for (const t of [wanted - d, wanted + d]) {
      if (t >= 1 && t <= 6 && (byTier.get(t as TierRank)?.length ?? 0) > 0) return t as TierRank;
    }
  }
  return null;
}

/** Pure bot answer picker: choose a tier by difficulty, then a random answer in it. null = miss. */
export function pickBotAnswer(
  difficulty: BotDifficulty,
  byTier: ReadonlyMap<TierRank, readonly Answer[]>,
  rng: Rng,
): Answer | null {
  if (rng() < BOT_MISS_CHANCE[difficulty]) return null;
  const tier = nearestNonEmptyTier(byTier, rollTier(BOT_TIER_WEIGHTS[difficulty], rng));
  if (tier === null) return null;
  return pick(rng, byTier.get(tier)!);
}

/** Submit delay: uniform between 3 s and 70% of the answer timer. */
export function botDelayMs(answerMs: number, rng: Rng): number {
  const max = Math.max(BOT_MIN_DELAY_MS, Math.floor(answerMs * 0.7));
  return BOT_MIN_DELAY_MS + Math.floor(rng() * (max - BOT_MIN_DELAY_MS + 1));
}

export function planBots(
  bots: readonly { id: string; difficulty: BotDifficulty }[],
  byTier: ReadonlyMap<TierRank, readonly Answer[]>,
  answeringStartsAt: number,
  answerMs: number,
  rng: Rng,
): BotPlan[] {
  return bots.map((b) => {
    const ans = pickBotAnswer(b.difficulty, byTier, rng);
    return { playerId: b.id, at: answeringStartsAt + botDelayMs(answerMs, rng), text: ans ? ans.label : null };
  });
}

/** Next free bot name, always with the "Bot" prefix. */
export function nextBotName(taken: Iterable<string>, rng: Rng): string {
  const used = new Set(taken);
  const free = BOT_NAMES.map((n) => `${BOT_PREFIX} ${n}`).filter((n) => !used.has(n));
  if (free.length > 0) return pick(rng, free);
  for (let i = 2; ; i++) {
    const n = `${BOT_PREFIX} ${BOT_NAMES[i % BOT_NAMES.length]} ${i}`;
    if (!used.has(n)) return n;
  }
}
