import { describe, expect, it } from 'vitest';
import {
  botDelayMs, buildIndex, nearestNonEmptyTier, nextBotName, pickBotAnswer, seededRng, type Answer, type TierRank,
} from '../src/index.ts';
import { fruitPrompt } from './fixtures.ts';

const byTier = buildIndex(fruitPrompt).byTier;

function histogram(difficulty: 'easy' | 'normal' | 'hard', n = 20000) {
  const rng = seededRng(42);
  const h: Record<string, number> = { miss: 0 };
  for (let i = 0; i < n; i++) {
    const a = pickBotAnswer(difficulty, byTier, rng);
    const k = a ? String(a.tier) : 'miss';
    h[k] = (h[k] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(h).map(([k, v]) => [k, v / n]));
}

describe('pickBotAnswer', () => {
  it('is deterministic for a seed', () => {
    const r1 = seededRng(7);
    const r2 = seededRng(7);
    for (let i = 0; i < 50; i++) expect(pickBotAnswer('normal', byTier, r1)?.id).toBe(pickBotAnswer('normal', byTier, r2)?.id);
  });
  it('easy follows ~60/25/15 with ~5% misses', () => {
    const h = histogram('easy');
    expect(h.miss).toBeCloseTo(0.05, 1);
    expect(h['1']! / 0.95).toBeCloseTo(0.6, 1);
    expect(h['4']! / 0.95).toBeCloseTo(0.15, 1);
    expect(h['5'] ?? 0).toBe(0);
  });
  it('hard never misses and stays rare', () => {
    const h = histogram('hard');
    expect(h.miss).toBe(0);
    expect(h['1'] ?? 0).toBe(0);
    expect(h['6']!).toBeCloseTo(0.05, 1);
    expect(h['5']!).toBeCloseTo(0.5, 1);
  });
  it('falls back to the nearest non-empty tier, preferring more common', () => {
    const m = new Map<TierRank, Answer[]>([[1, [{ id: 'x', label: 'X', aliases: [], tier: 1 }]], [3, [{ id: 'y', label: 'Y', aliases: [], tier: 3 }]]]);
    expect(nearestNonEmptyTier(m, 2)).toBe(1);
    expect(nearestNonEmptyTier(m, 6)).toBe(3);
    expect(nearestNonEmptyTier(new Map(), 3)).toBeNull();
  });
});

describe('botDelayMs', () => {
  it('stays between 3 s and 70% of the timer', () => {
    const rng = seededRng(1);
    for (let i = 0; i < 1000; i++) {
      const d = botDelayMs(25000, rng);
      expect(d).toBeGreaterThanOrEqual(3000);
      expect(d).toBeLessThanOrEqual(17500);
    }
  });
  it('handles short timers', () => {
    expect(botDelayMs(4000, seededRng(1))).toBe(3000);
  });
});

describe('nextBotName', () => {
  it('always uses the Bot prefix and avoids taken names', () => {
    const rng = seededRng(3);
    const taken: string[] = [];
    for (let i = 0; i < 14; i++) {
      const n = nextBotName(taken, rng);
      expect(n.startsWith('Bot ')).toBe(true);
      expect(taken).not.toContain(n);
      taken.push(n);
    }
  });
});
