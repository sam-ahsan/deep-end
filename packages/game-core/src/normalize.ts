export const MAX_ANSWER_LENGTH = 40;

const LEADING_ARTICLE = /^(a|an|the) /;

/**
 * Normalisation pipeline from the design doc: NFKD, strip diacritics, lowercase, punctuation and
 * hyphens to spaces, collapse whitespace, trim, drop a leading "a ", "an " or "the ".
 */
export function normalize(input: string): string {
  let s = input.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
  // DECISION: apostrophes are deleted rather than spaced ("o'clock" → "oclock", "jack's" → "jacks"),
  // so possessives and contractions don't split into stray words. All other punctuation → space.
  s = s.replace(/['’ʼ`]/g, '');
  s = s.replace(/[^\p{L}\p{N}]+/gu, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  const stripped = s.replace(LEADING_ARTICLE, '');
  // Don't strip an article if it leaves nothing ("the" alone stays "the").
  return stripped.length > 0 ? stripped : s;
}

/** Naive singulars: trailing "es" and "s" stripped (both are returned when applicable). */
export function naiveSingulars(normalized: string): string[] {
  const out: string[] = [];
  if (normalized.length > 3 && normalized.endsWith('es')) out.push(normalized.slice(0, -2));
  if (normalized.length > 2 && normalized.endsWith('s') && !normalized.endsWith('ss')) {
    out.push(normalized.slice(0, -1));
  }
  return out;
}

/** "passion fruit" → "passionfruit". Returns null when there's nothing to compact. */
export function compact(normalized: string): string | null {
  return normalized.includes(' ') ? normalized.replace(/ /g, '') : null;
}

/** Restricted Damerau-Levenshtein (optimal string alignment) with an early-exit bound. */
export function damerauLevenshtein(a: string, b: string, maxDistance = Infinity): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDistance) return maxDistance + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prevPrev = new Array<number>(lb + 1).fill(0);
  let prev = new Array<number>(lb + 1);
  let cur = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;

  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cb = b.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb) {
        v = Math.min(v, prevPrev[j - 2]! + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > maxDistance) return maxDistance + 1;
    [prevPrev, prev, cur] = [prev, cur, prevPrev];
  }
  return prev[lb]!;
}

/** Allowed edit distance for a normalised length, per the design doc. */
export function fuzzyBudget(length: number): number {
  if (length <= 4) return 0;
  if (length <= 7) return 1;
  return 2;
}

/** "Passion fruit" → "passion-fruit". Used for answer ids. */
export function slugify(label: string): string {
  return normalize(label).replace(/[^a-z0-9 ]+/g, '').trim().replace(/ +/g, '-');
}
