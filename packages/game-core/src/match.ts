import type { TierRank } from './branding.ts';
import {
  compact,
  damerauLevenshtein,
  fuzzyBudget,
  MAX_ANSWER_LENGTH,
  naiveSingulars,
  normalize,
} from './normalize.ts';
import type { Answer, LoadedPrompt, RareAnswer } from './types.ts';

interface IndexedAnswer {
  id: string;
  label: string;
  tier: TierRank;
}

export interface PromptIndex {
  prompt: LoadedPrompt;
  /** Exact normalised labels and aliases. */
  primary: Map<string, IndexedAnswer>;
  /** Derived forms (naive singulars, space-compacted forms). Never overrides primary. */
  derived: Map<string, IndexedAnswer>;
  /** Every distinct key, for the fuzzy pass. */
  fuzzyKeys: { key: string; answer: IndexedAnswer }[];
  byTier: Map<TierRank, Answer[]>;
}

export type MatchResult =
  | { ok: true; answerId: string; label: string; tier: TierRank; fuzzy: boolean }
  | { ok: false; reason: 'empty' | 'too_long' | 'no_match' };

/** When two answers claim the same key, keep the more common (lower-rank) one. */
function setPreferCommon(map: Map<string, IndexedAnswer>, key: string, a: IndexedAnswer) {
  const existing = map.get(key);
  if (!existing || a.tier < existing.tier) map.set(key, a);
}

/** Build the lookup index once per prompt load. */
export function buildIndex(prompt: LoadedPrompt): PromptIndex {
  const primary = new Map<string, IndexedAnswer>();
  const derived = new Map<string, IndexedAnswer>();
  const byTier = new Map<TierRank, Answer[]>();

  for (const ans of prompt.answers) {
    const ia: IndexedAnswer = { id: ans.id, label: ans.label, tier: ans.tier };
    const list = byTier.get(ans.tier) ?? [];
    list.push(ans);
    byTier.set(ans.tier, list);
    for (const form of [ans.label, ...ans.aliases]) {
      const n = normalize(form);
      if (!n) continue;
      setPreferCommon(primary, n, ia);
    }
  }
  for (const ans of prompt.answers) {
    const ia: IndexedAnswer = { id: ans.id, label: ans.label, tier: ans.tier };
    for (const form of [ans.label, ...ans.aliases]) {
      const n = normalize(form);
      if (!n) continue;
      const extra = [...naiveSingulars(n)];
      const c = compact(n);
      if (c) extra.push(c, ...naiveSingulars(c));
      for (const e of extra) {
        if (!primary.has(e)) setPreferCommon(derived, e, ia);
      }
    }
  }

  const fuzzyKeys: PromptIndex['fuzzyKeys'] = [];
  for (const [key, answer] of primary) fuzzyKeys.push({ key, answer });
  for (const [key, answer] of derived) fuzzyKeys.push({ key, answer });

  return { prompt, primary, derived, fuzzyKeys, byTier };
}

function lookupExact(index: PromptIndex, n: string): IndexedAnswer | undefined {
  const candidates = [n, ...naiveSingulars(n)];
  const c = compact(n);
  if (c) candidates.push(c, ...naiveSingulars(c));
  for (const k of candidates) {
    const hit = index.primary.get(k);
    if (hit) return hit;
  }
  for (const k of candidates) {
    const hit = index.derived.get(k);
    if (hit) return hit;
  }
  return undefined;
}

/** Match a raw submission against a prompt's answer list. Pure; runs on the server only. */
export function matchAnswer(index: PromptIndex, raw: string): MatchResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: false, reason: 'empty' };
  if (trimmed.length > MAX_ANSWER_LENGTH) return { ok: false, reason: 'too_long' };
  const n = normalize(trimmed);
  if (!n) return { ok: false, reason: 'empty' };

  const exact = lookupExact(index, n);
  if (exact) return { ok: true, answerId: exact.id, label: exact.label, tier: exact.tier, fuzzy: false };

  const inputBudget = fuzzyBudget(n.length);
  if (inputBudget === 0) return { ok: false, reason: 'no_match' };

  let best: { d: number; a: IndexedAnswer } | null = null;
  for (const { key, answer } of index.fuzzyKeys) {
    // DECISION: the budget uses the shorter of input and key, so a long typo can't land on a
    // short key ("pearl" must not fuzzy-match "pear"). The doc's thresholds are otherwise unchanged.
    const budget = Math.min(inputBudget, fuzzyBudget(key.length));
    if (budget === 0) continue;
    const d = damerauLevenshtein(n, key, budget);
    if (d > budget) continue;
    if (
      !best ||
      d < best.d ||
      // Ties at the lowest distance go to the more common tier: typo benefit-of-the-doubt
      // must never make an answer rarer.
      (d === best.d && answer.tier < best.a.tier) ||
      (d === best.d && answer.tier === best.a.tier && answer.label < best.a.label)
    ) {
      best = { d, a: answer };
    }
  }
  if (!best) return { ok: false, reason: 'no_match' };
  return { ok: true, answerId: best.a.id, label: best.a.label, tier: best.a.tier, fuzzy: true };
}

/** The N rarest answers, rarest first, for the Results screen. */
export function rarestAnswers(prompt: LoadedPrompt, n = 5): RareAnswer[] {
  return [...prompt.answers]
    .sort((a, b) => b.tier - a.tier || a.label.localeCompare(b.label))
    .slice(0, n)
    .map((a) => ({ label: a.label, tier: a.tier }));
}
