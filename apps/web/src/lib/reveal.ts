import { revealDurationMs, REVEAL_PER_CARD_MS, type PublicSubmission } from '@deep-end/game-core';

const verdictOrder = { valid: 0, invalid: 1, missing: 2 } as const;

/** Reveal order: rarest tier first → most common, then invalid, then missing. Ghosts go last. */
export function revealOrder(subs: PublicSubmission[]): { living: PublicSubmission[]; ghosts: PublicSubmission[] } {
  const sort = (xs: PublicSubmission[]) =>
    [...xs].sort((a, b) => verdictOrder[a.verdict] - verdictOrder[b.verdict] || (b.tier ?? 0) - (a.tier ?? 0) || a.raw.localeCompare(b.raw));
  return { living: sort(subs.filter((s) => !s.ghost)), ghosts: sort(subs.filter((s) => s.ghost)) };
}

/** Client choreography, aligned with the server's reveal duration so it ends on time. */
export const REVEAL_INTRO_MS = 900;

export function revealTimeline(phaseEndsAt: number, cardCount: number) {
  const start = phaseEndsAt - revealDurationMs(cardCount);
  const cardsAt = start + REVEAL_INTRO_MS;
  return {
    start,
    cardAt: (i: number) => cardsAt + i * REVEAL_PER_CARD_MS,
    eliminationsAt: cardsAt + cardCount * REVEAL_PER_CARD_MS + 250,
  };
}
