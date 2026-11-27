import { describe, expect, it } from 'vitest';
import type { Pack } from '@deep-end/game-core';
import { mergeAdminAnswers } from '../lib/pull.ts';

const pack: Pack = {
  id: 'food',
  name: 'Food',
  version: 3,
  prompts: [{ id: 'food-fruit', text: 'Name a fruit', rarityMethod: 'frequency', answers: [{ id: 'banana', label: 'Banana', aliases: ['bananas'], tier: 'shallows' }] }],
};
const row = { pack_id: 'food', prompt_id: 'food-fruit' };

describe('mergeAdminAnswers', () => {
  it('adds new answers and bumps the version', () => {
    const { pack: next, changes } = mergeAdminAnswers(pack, [{ ...row, id: 'jabuticaba', label: 'Jabuticaba', aliases: '[]', tier: 5 }]);
    expect(next.version).toBe(4);
    expect(next.prompts[0]!.answers.at(-1)).toEqual({ id: 'jabuticaba', label: 'Jabuticaba', aliases: [], tier: 'abyss' });
    expect(changes[0]).toContain('Jabuticaba');
    expect(pack.prompts[0]!.answers).toHaveLength(1); // input untouched
  });

  it('merges accepted aliases into existing answers', () => {
    const { pack: next } = mergeAdminAnswers(pack, [{ ...row, id: 'banana', label: 'Banana', aliases: '["bananas","plantano"]', tier: 1 }]);
    expect(next.prompts[0]!.answers[0]!.aliases).toEqual(['bananas', 'plantano']);
    expect(next.version).toBe(4);
  });

  it('is idempotent when nothing changed', () => {
    const { pack: next, changes } = mergeAdminAnswers(pack, [{ ...row, id: 'banana', label: 'Banana', aliases: '["bananas"]', tier: 1 }]);
    expect(next.version).toBe(3);
    expect(changes).toEqual([]);
  });

  it('ignores rows for other packs and skips removed prompts', () => {
    const { pack: next, changes } = mergeAdminAnswers(pack, [
      { pack_id: 'animals', prompt_id: 'x', id: 'y', label: 'Y', aliases: '[]', tier: 3 },
      { ...row, prompt_id: 'food-gone', id: 'z', label: 'Z', aliases: '[]', tier: 3 },
    ]);
    expect(next.version).toBe(3);
    expect(changes).toEqual(['skipped food-gone/z: prompt no longer in pack']);
  });
});
