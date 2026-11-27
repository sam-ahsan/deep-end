import { describe, expect, it } from 'vitest';
import { resolveRound, type Submission, type TierRank } from '../src/index.ts';

const valid = (tier: TierRank, ghost = false): Submission => ({
  raw: 'x', matchedAnswerId: `t${tier}`, matchedLabel: 'X', tier, fuzzy: false, ghost, at: 0,
});
const invalid = (raw = 'chair'): Submission => ({
  raw, matchedAnswerId: null, matchedLabel: null, tier: null, fuzzy: false, ghost: false, at: 0,
});

// Tier ranks: 1 Shallows (doc: Plankton), 2 Red Herring (Too Clever), 3 Reef (Schooler),
// 4 Twilight (Rare), 5 Abyss (Deep Cut), 6 Pearl (One in a Krillion).
describe('worked examples from the design doc', () => {
  it('row 1: same tier, different answers both go', () => {
    const o = resolveRound(['A', 'B', 'C', 'D'], { A: valid(3), B: valid(1), C: valid(5), D: valid(1) });
    expect(o).toMatchObject({ void: false });
    expect(o.eliminated.sort()).toEqual(['B', 'D']);
    expect(o.reason).toEqual({ B: 'most_common', D: 'most_common' });
  });
  it('row 2: two Reef answers go, the Twilight one wins', () => {
    const o = resolveRound(['A', 'B', 'C'], { A: valid(3), B: valid(3), C: valid(4) });
    expect(o.eliminated.sort()).toEqual(['A', 'B']);
  });
  it('row 3: missing goes, Red Herring ranks more common than Reef', () => {
    const o = resolveRound(['A', 'B', 'C'], { B: valid(3), C: valid(2) });
    expect(o.eliminated.sort()).toEqual(['A', 'C']);
    expect(o.reason).toEqual({ A: 'missing', C: 'most_common' });
  });
  it('row 4: invalid goes; a single valid answer is not "most common"', () => {
    const o = resolveRound(['A', 'B'], { A: valid(1), B: invalid() });
    expect(o.eliminated).toEqual(['B']);
    expect(o.reason).toEqual({ B: 'invalid' });
  });
  it('row 5: everyone would fall → void round', () => {
    const o = resolveRound(['A', 'B'], { A: valid(1), B: valid(1) });
    expect(o).toMatchObject({ void: true, eliminated: [] });
    expect(o.reason).toEqual({ A: 'most_common', B: 'most_common' });
  });
});

describe('resolveRound', () => {
  it('treats an empty submission as invalid', () => {
    const o = resolveRound(['A', 'B', 'C'], { A: valid(1), B: valid(4), C: invalid('') });
    expect(o.reason.C).toBe('invalid');
    expect(o.eliminated.sort()).toEqual(['A', 'C']);
  });
  it('ignores ghost submissions entirely', () => {
    const o = resolveRound(['A', 'B'], { A: valid(4), B: valid(5), G: valid(1, true) });
    expect(o.eliminated).toEqual(['A']);
  });
  it('a ghost submission from a living player counts as missing', () => {
    const o = resolveRound(['A', 'B', 'C'], { A: valid(4, true), B: valid(5), C: valid(6) });
    expect(o.reason.A).toBe('missing');
  });
  it('voids when all answers are invalid or missing', () => {
    expect(resolveRound(['A', 'B'], { A: invalid() }).void).toBe(true);
  });
  it('three Shallows answers all go when someone else is rarer', () => {
    const o = resolveRound(['A', 'B', 'C', 'D'], { A: valid(1), B: valid(1), C: valid(1), D: valid(2) });
    expect(o.eliminated.sort()).toEqual(['A', 'B', 'C']);
  });
});
