/**
 * Every user-facing name for the game and its tiers lives here, so a rename is a one-file change.
 * DECISION: original ocean-depth names replace the design doc's borrowed names
 * (doc tier → ours: Plankton → Shallows, Too Clever → Red Herring, Schooler → Reef,
 * Rare → Twilight, Deep Cut → Abyss, One in a Krillion → Pearl).
 */
export const GAME_NAME = 'Deep End';
export const GAME_TAGLINE = 'Say what nobody else will.';

export const TIER_KEYS = ['shallows', 'red_herring', 'reef', 'twilight', 'abyss', 'pearl'] as const;
export type TierKey = (typeof TIER_KEYS)[number];
/** 1 = most common … 6 = rarest. Elimination compares rank only. */
export type TierRank = 1 | 2 | 3 | 4 | 5 | 6;

export interface TierInfo {
  rank: TierRank;
  key: TierKey;
  label: string;
  blurb: string;
}

export const TIERS: readonly TierInfo[] = [
  { rank: 1, key: 'shallows', label: 'Shallows', blurb: 'The obvious answer. Everyone wades here.' },
  { rank: 2, key: 'red_herring', label: 'Red Herring', blurb: 'Looks clever. Lots of people thought so too.' },
  { rank: 3, key: 'reef', label: 'Reef', blurb: 'A solid answer past the obvious ones.' },
  { rank: 4, key: 'twilight', label: 'Twilight', blurb: 'Uncommon, but people know it.' },
  { rank: 5, key: 'abyss', label: 'Abyss', blurb: 'Specialised or obscure.' },
  { rank: 6, key: 'pearl', label: 'Pearl', blurb: 'One per prompt. You found it.' },
];

export function tierByKey(key: TierKey): TierInfo {
  const t = TIERS.find((x) => x.key === key);
  if (!t) throw new Error(`unknown tier ${key}`);
  return t;
}
export function tierByRank(rank: TierRank): TierInfo {
  return TIERS[rank - 1]!;
}
export function isTierRank(n: unknown): n is TierRank {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 6;
}

export const BOT_NAMES = [
  'Ada', 'Juno', 'Milo', 'Nova', 'Otis', 'Pip', 'Quill', 'Rue', 'Sable', 'Tove', 'Vega', 'Wren',
] as const;
export const BOT_PREFIX = 'Bot';
