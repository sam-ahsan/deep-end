import { describe, expect, it } from 'vitest';
import { buildIndex, damerauLevenshtein, matchAnswer, normalize, rarestAnswers, type LoadedPrompt } from '../src/index.ts';
import { fruitPrompt } from './fixtures.ts';

const idx = buildIndex(fruitPrompt);
const m = (raw: string) => matchAnswer(idx, raw);
const id = (raw: string) => {
  const r = m(raw);
  return r.ok ? r.answerId : null;
};

describe('normalize', () => {
  it('strips diacritics, punctuation, case and leading articles', () => {
    expect(normalize('  Jalapeño!! ')).toBe('jalapeno');
    expect(normalize('The   Passion-Fruit')).toBe('passion fruit');
    expect(normalize('an apple')).toBe('apple');
    expect(normalize('A')).toBe('a');
    expect(normalize("Jack's")).toBe('jacks');
  });
});

describe('damerauLevenshtein', () => {
  it('counts transpositions as one edit', () => {
    expect(damerauLevenshtein('banana', 'banaan')).toBe(1);
    expect(damerauLevenshtein('kitten', 'sitting')).toBe(3);
    expect(damerauLevenshtein('abc', 'abc')).toBe(0);
  });
  it('exits early past the bound', () => {
    expect(damerauLevenshtein('aaaaaaaa', 'bbbbbbbb', 2)).toBe(3);
  });
});

describe('matchAnswer', () => {
  it('matches diacritics both ways', () => {
    expect(id('jalapeno')).toBe('jalapeno');
    expect(id('JALAPEÑO')).toBe('jalapeno');
  });
  it('matches plurals via naive singulars', () => {
    expect(id('bananas')).toBe('banana');
    expect(id('peaches')).toBe('peach');
    expect(id('grapes')).toBe('grape');
    expect(id('tomatoes')).toBe('tomato');
    expect(id('mangoes')).toBe('mango');
  });
  it('drops leading articles', () => {
    expect(id('a mango')).toBe('mango');
    expect(id('the durian')).toBe('durian');
    expect(id('an orange')).toBe('orange');
  });
  it('handles multi-word answers with and without spaces', () => {
    expect(id('passion fruit')).toBe('passion-fruit');
    expect(id('passionfruit')).toBe('passion-fruit');
    expect(id('Passion-Fruit')).toBe('passion-fruit');
    expect(id('snake fruit')).toBe('salak');
    expect(id('snakefruit')).toBe('salak');
  });
  it('fuzzy-matches typos within the length budget and flags them', () => {
    expect(m('bananna')).toMatchObject({ ok: true, answerId: 'banana', fuzzy: true });
    expect(id('rambutna')).toBe('rambutan');
    expect(id('mangostien')).toBe('mangosteen');
  });
  it('does not fuzzy-match short words (pear vs bear)', () => {
    expect(id('bear')).toBeNull();
    expect(id('fog')).toBeNull();
    expect(id('pearl')).toBeNull();
  });
  it('rejects empty, whitespace-only and over-40-character answers', () => {
    expect(m('')).toEqual({ ok: false, reason: 'empty' });
    expect(m('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(m('!!!')).toEqual({ ok: false, reason: 'empty' });
    expect(m('a'.repeat(41))).toEqual({ ok: false, reason: 'too_long' });
  });
  it('accepts exactly 40 characters', () => {
    const p: LoadedPrompt = { ...fruitPrompt, answers: [...fruitPrompt.answers, { id: 'long', label: 'x'.repeat(40), aliases: [], tier: 5 }] };
    expect(matchAnswer(buildIndex(p), 'x'.repeat(40)).ok).toBe(true);
  });
  it('rejects non-answers', () => {
    expect(id('chair')).toBeNull();
    expect(id('potato')).toBeNull();
  });
  it('breaks fuzzy ties toward the more common tier', () => {
    const p: LoadedPrompt = {
      ...fruitPrompt,
      answers: [
        { id: 'rare', label: 'Abcdefx', aliases: [], tier: 5 },
        { id: 'common', label: 'Abcdefy', aliases: [], tier: 1 },
      ],
    };
    const r = matchAnswer(buildIndex(p), 'abcdefz');
    expect(r).toMatchObject({ ok: true, answerId: 'common' });
  });
  it('resolves alias collisions toward the more common answer', () => {
    const p: LoadedPrompt = {
      ...fruitPrompt,
      answers: [
        { id: 'rare', label: 'Shared', aliases: [], tier: 5 },
        { id: 'common', label: 'Other', aliases: ['shared'], tier: 1 },
      ],
    };
    expect(matchAnswer(buildIndex(p), 'shared')).toMatchObject({ ok: true, answerId: 'common' });
  });
});

describe('rarestAnswers', () => {
  it('returns the rarest first', () => {
    const r = rarestAnswers(fruitPrompt, 3);
    expect(r[0]).toEqual({ label: 'Salak', tier: 6 });
    expect(r).toHaveLength(3);
    expect(r.every((x) => x.tier >= 5)).toBe(true);
  });
});
