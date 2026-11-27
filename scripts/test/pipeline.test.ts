import { describe, expect, it } from 'vitest';
import { validatePrompt } from '@deep-end/game-core';
import { DraftSchema, parseCompactAnswer, slugify } from '../lib/draft.ts';
import { syncSql } from '../lib/syncSql.ts';
import { percentileTiers, tierPrompt } from '../lib/tiering.ts';

const scored = Array.from({ length: 40 }, (_, i) => ({ id: `a${i}`, label: `A${i}`, aliases: [], score: (40 - i) / 6 }));

describe('draft parsing', () => {
  it('expands compact answers', () => {
    expect(parseCompactAnswer('Passion fruit|passionfruit|maracuja@3.2')).toEqual({
      id: 'passion-fruit', label: 'Passion fruit', aliases: ['passionfruit', 'maracuja'], familiarity: 3.2,
    });
    expect(parseCompactAnswer('Jalapeño')).toEqual({ id: 'jalapeno', label: 'Jalapeño', aliases: [] });
    expect(slugify("Buddha's hand")).toBe('buddhas-hand');
  });
  it('accepts mixed compact and object answers', () => {
    const d = DraftSchema.parse({
      id: 'x', name: 'X',
      prompts: [{ id: 'x-p', text: 'Name it', rarityMethod: 'llm', answers: ['A@1', { id: 'b', label: 'B', familiarity: 2 }], pearl: { id: 'a', reason: 'r' } }],
    });
    expect(d.prompts[0]!.answers.map((a) => a.id)).toEqual(['a', 'b']);
  });
});

describe('tiering', () => {
  it('splits 10/30/35/25 by familiarity', () => {
    const { tiers } = percentileTiers(scored);
    const count = (t: string) => [...tiers.values()].filter((x) => x === t).length;
    expect([count('shallows'), count('reef'), count('twilight'), count('abyss')]).toEqual([4, 12, 14, 10]);
    expect(tiers.get('a0')).toBe('shallows');
    expect(tiers.get('a39')).toBe('abyss');
  });
  it('applies red herrings and the pearl, producing a valid prompt', () => {
    const draft = DraftSchema.shape.prompts.element.parse({
      id: 'p', text: 'Name a thing', rarityMethod: 'llm',
      answers: scored.map((s) => ({ id: s.id, label: s.label, familiarity: s.score })),
      redHerrings: ['a5'], pearl: { id: 'a35', reason: 'fun' },
    });
    const r = tierPrompt(draft, scored);
    expect(r.problems).toEqual([]);
    expect(r.prompt.answers.find((a) => a.id === 'a5')!.tier).toBe('red_herring');
    expect(r.prompt.answers.find((a) => a.id === 'a35')!.tier).toBe('pearl');
    expect(validatePrompt(r.prompt)).toEqual([]);
  });
  it('rejects a pearl from a common tier', () => {
    const draft = DraftSchema.shape.prompts.element.parse({
      id: 'p', text: 'Name a thing', rarityMethod: 'llm', answers: scored.map((s) => s.label), pearl: { id: 'a0', reason: 'no' },
    });
    expect(tierPrompt(draft, scored).problems[0]).toMatch(/must come from Twilight or Abyss/);
  });
});

describe('validatePrompt', () => {
  it('catches alias collisions, missing pearl and small lists', () => {
    const issues = validatePrompt({
      id: 'p', text: 'Name it', rarityMethod: 'llm',
      answers: [
        { id: 'a', label: 'Apple', aliases: ['pomme'], tier: 'shallows' },
        { id: 'b', label: 'Pomme', aliases: [], tier: 'reef' },
      ],
    });
    const msgs = issues.map((i) => i.message).join('\n');
    expect(msgs).toMatch(/only 2 answers/);
    expect(msgs).toMatch(/alias collision/);
    expect(msgs).toMatch(/exactly one pearl/);
    expect(msgs).toMatch(/tier "abyss" is empty/);
  });
});

describe('syncSql', () => {
  it('upserts, escapes quotes and soft-deletes removed answers', () => {
    const sql = syncSql([{ id: 'food', name: "Food's", version: 2, prompts: [{ id: 'food-x', text: 'Name it', rarityMethod: 'llm', answers: [{ id: 'a', label: "O'Reilly", aliases: [], tier: 'pearl' }] }] }], 5);
    expect(sql).toContain("'Food''s'");
    expect(sql).toContain("'O''Reilly'");
    expect(sql).toContain(", 6, 0, 'pack', 5)");
    expect(sql).toContain("UPDATE answers SET deleted = 1, updated_at = 5 WHERE prompt_id = 'food-x' AND source = 'pack'");
  });
});
